import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

/**
 * Unit tests for the pure math helpers in src/engine/playbackMath.ts.
 *
 * playbackMath.ts also exports DOM-dependent functions (probeVideoFile,
 * detectVideoFps, downloadBlob). Node's --experimental-strip-types cannot
 * handle TypeScript-only syntax like parameter properties here, so we
 * transpile the file with the already-installed `typescript` package into a
 * temp dir and import it. No runtime DOM globals are touched by the helpers
 * under test, so they run fine in plain Node.
 */

const require = createRequire(import.meta.url);
const ts = require('typescript');

const here = dirname(fileURLToPath(import.meta.url));
const srcPath = join(here, '..', 'src', 'engine', 'playbackMath.ts');
const tmpDir = mkdtempSync(join(tmpdir(), 'truenain-pm-'));
const outPath = join(tmpDir, 'playbackMath.mjs');

const compiled = ts.transpileModule(readFileSync(srcPath, 'utf8'), {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
writeFileSync(outPath, compiled, 'utf8');

const pm = await import(`file://${outPath.replace(/\\/g, '/')}`);
process.on('exit', () => {
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup of the temp transpile dir
  }
});

const {
  computeTotalFrames,
  classifyFrameDeltas,
  formatFpsLabel,
  parseFrameSelection,
  splitIntoBatches,
  getRecommendedZipBatchSize,
} = pm;

/** Deterministic frame-interval generator: `n` deltas at `fps` with ±`jitterPct` jitter. */
function cfrDeltas(fps, n, jitterPct = 0.4) {
  const base = 1 / fps;
  // Deterministic alternating pattern so every jittered sample stays within the band
  const amps = [0, 0.9, -0.9, 0.5, -0.5, 0.7, -0.7, 0.3, -0.3, 1, -1];
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push(base * (1 + (amps[i % amps.length] * jitterPct) / 100));
  }
  return out;
}

// ── computeTotalFrames ───────────────────────────────────────────────────────

test('computeTotalFrames: 30s @ 60fps === 1800', () => {
  assert.equal(computeTotalFrames(30, 60), 1800);
});

test('computeTotalFrames: 10s @ 24fps === 240', () => {
  assert.equal(computeTotalFrames(10, 24), 240);
});

test('computeTotalFrames: 229s @ 30fps === 6870', () => {
  assert.equal(computeTotalFrames(229, 30), 6870);
});

test('computeTotalFrames: invalid inputs return 1', () => {
  for (const [d, f] of [
    [0, 30],
    [30, 0],
    [-1, 30],
    [30, -1],
    [NaN, 30],
    [30, NaN],
    [Infinity, 30],
    [30, Infinity],
  ]) {
    assert.equal(computeTotalFrames(d, f), 1, `expected 1 for (${d}, ${f})`);
  }
});

// ── classifyFrameDeltas: integer CFR with ±0.4% jitter ──────────────────────

for (const fps of [24, 25, 30, 50, 60]) {
  test(`classifyFrameDeltas: detects ${fps} fps CFR with ±0.4% jitter`, () => {
    const r = classifyFrameDeltas(cfrDeltas(fps, 36));
    assert.equal(r.fps, fps);
    assert.equal(r.estimated, false);
    assert.equal(r.isVfr, false);
  });
}

// ── classifyFrameDeltas: exact NTSC rates ───────────────────────────────────

for (const fps of [23.976, 29.97, 59.94]) {
  test(`classifyFrameDeltas: detects exact ${fps} fps (NTSC)`, () => {
    const r = classifyFrameDeltas(cfrDeltas(fps, 36, 0));
    assert.equal(r.fps, fps);
    assert.equal(r.estimated, false);
    assert.equal(r.isVfr, false);
  });
}

// ── classifyFrameDeltas: VFR ────────────────────────────────────────────────

test('classifyFrameDeltas: variable intervals are flagged VFR and estimated', () => {
  // Alternating 24fps / 60fps style intervals: spread far exceeds the 12% IQR band
  const vfr = [];
  for (let i = 0; i < 20; i += 1) {
    vfr.push(i % 2 === 0 ? 1 / 60 : 1 / 24);
  }
  const r = classifyFrameDeltas(vfr);
  assert.equal(r.isVfr, true);
  assert.equal(r.estimated, true);
});

// ── classifyFrameDeltas: sample-count fallbacks ─────────────────────────────

test('classifyFrameDeltas: < 6 samples falls back to {30, estimated, not VFR}', () => {
  for (let n = 0; n < 6; n += 1) {
    const r = classifyFrameDeltas(cfrDeltas(24, n));
    assert.deepEqual(r, { fps: 30, estimated: true, isVfr: false }, `n=${n}`);
  }
});

test('classifyFrameDeltas: 6..9 samples are estimated but still snap to the right fps', () => {
  for (let n = 6; n <= 9; n += 1) {
    const r = classifyFrameDeltas(cfrDeltas(30, n));
    assert.equal(r.estimated, true, `n=${n}`);
    assert.equal(r.isVfr, false, `n=${n}`);
    assert.equal(r.fps, 30, `n=${n}`);
  }
});

test('classifyFrameDeltas: out-of-band deltas (<=0.004s or >=0.25s) are discarded', () => {
  const r = classifyFrameDeltas([0.001, 0.5, 0, -1, NaN, 0.004, 0.25, 1 / 30, 1 / 30]);
  assert.deepEqual(r, { fps: 30, estimated: true, isVfr: false });
});

// ── formatFpsLabel ──────────────────────────────────────────────────────────

test('formatFpsLabel: exact', () => {
  assert.equal(formatFpsLabel(30), '30 fps');
  assert.equal(formatFpsLabel(30, false, false), '30 fps');
  assert.equal(formatFpsLabel(29.97, false, false), '29.97 fps');
});

test('formatFpsLabel: estimated', () => {
  assert.equal(formatFpsLabel(30, true), '30 fps (estimated)');
  assert.equal(formatFpsLabel(29.97, true, false), '29.97 fps (estimated)');
});

test('formatFpsLabel: VFR', () => {
  assert.equal(formatFpsLabel(30, true, true), '30 fps (VFR estimated)');
  assert.equal(formatFpsLabel(30, false, true), '30 fps (VFR estimated)');
});

// ── parseFrameSelection ─────────────────────────────────────────────────────

test('parseFrameSelection: mixed singles/ranges -> [0,1,2,3,4,9]', () => {
  assert.deepEqual(parseFrameSelection('10, 1-3, 2, 10, 5-4, 9999', 100), [0, 1, 2, 3, 4, 9]);
});

test('parseFrameSelection: tokens are trimmed', () => {
  assert.deepEqual(parseFrameSelection('  3  ,  1 , 2  ', 10), [0, 1, 2]);
  assert.deepEqual(parseFrameSelection(' 4 - 6 ', 10), [3, 4, 5]);
});

test('parseFrameSelection: empty and invalid tokens are ignored', () => {
  assert.deepEqual(parseFrameSelection('', 10), []);
  assert.deepEqual(parseFrameSelection('   ', 10), []);
  assert.deepEqual(parseFrameSelection(',,,', 10), []);
  assert.deepEqual(parseFrameSelection('abc, 2, , -5, 3-', 10), [1]);
  assert.deepEqual(parseFrameSelection('0, -3', 10), []);
});

test('parseFrameSelection: zero totalFrames returns empty', () => {
  assert.deepEqual(parseFrameSelection('1-100', 0), []);
  assert.deepEqual(parseFrameSelection('1,2,3', -5), []);
});

test('parseFrameSelection: out-of-range values are clamped/dropped', () => {
  assert.deepEqual(parseFrameSelection('99', 10), []);
  assert.deepEqual(parseFrameSelection('5-99', 10), [4, 5, 6, 7, 8, 9]);
});

test('parseFrameSelection: deduplicates and sorts ascending', () => {
  assert.deepEqual(parseFrameSelection('7,3,9,1,3,7,1', 20), [0, 2, 6, 8]);
  assert.deepEqual(parseFrameSelection('2-5,4-8', 20), [1, 2, 3, 4, 5, 6, 7]);
});

// ── splitIntoBatches ────────────────────────────────────────────────────────

test('splitIntoBatches: 1800 frames @ 1080p JPEG (300) -> 6 parts, 0..1799 covered exactly', () => {
  const batchSize = getRecommendedZipBatchSize(1920, 1080, 'jpeg');
  assert.equal(batchSize, 300);
  const frames = Array.from({ length: 1800 }, (_, i) => i);
  const batches = splitIntoBatches(frames, batchSize);
  assert.equal(batches.length, 6);
  for (const b of batches) assert.equal(b.length, 300);

  const flat = batches.flat();
  assert.equal(flat.length, 1800);
  assert.equal(new Set(flat).size, 1800, 'duplicate indices found');
  assert.equal(flat[0], 0);
  assert.equal(flat[1799], 1799);
  assert.deepEqual(flat, frames, 'order/coverage mismatch');
});

test('splitIntoBatches: uneven tail keeps the remainder', () => {
  const r = splitIntoBatches([0, 1, 2, 3, 4, 5, 6], 3);
  assert.deepEqual(r, [[0, 1, 2], [3, 4, 5], [6]]);
});

test('splitIntoBatches: empty array -> no batches', () => {
  assert.deepEqual(splitIntoBatches([], 300), []);
});

test('splitIntoBatches: batch size <= 0 still yields every item once', () => {
  const items = [1, 2, 3];
  for (const bad of [0, -5]) {
    const r = splitIntoBatches(items, bad);
    assert.deepEqual(r.flat(), items, `batchSize=${bad}`);
  }
});

// ── getRecommendedZipBatchSize ──────────────────────────────────────────────

test('getRecommendedZipBatchSize: PNG -> 4K 80 / 1080p 150 / other 250', () => {
  assert.equal(getRecommendedZipBatchSize(3840, 2160, 'png'), 80);
  assert.equal(getRecommendedZipBatchSize(1920, 1080, 'png'), 150);
  assert.equal(getRecommendedZipBatchSize(1280, 720, 'png'), 250);
});

test('getRecommendedZipBatchSize: JPEG -> 4K 200 / 1080p 300 / other 400', () => {
  assert.equal(getRecommendedZipBatchSize(3840, 2160, 'jpeg'), 200);
  assert.equal(getRecommendedZipBatchSize(1920, 1080, 'jpeg'), 300);
  assert.equal(getRecommendedZipBatchSize(1280, 720, 'jpeg'), 400);
});

test('getRecommendedZipBatchSize: portrait resolutions match by pixel count', () => {
  assert.equal(getRecommendedZipBatchSize(2160, 3840, 'jpeg'), 200);
  assert.equal(getRecommendedZipBatchSize(1080, 1920, 'png'), 150);
});
