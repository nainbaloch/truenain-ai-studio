import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const modulePath = path.resolve('src/engine/playbackMath.ts');
const source = fs.readFileSync(modulePath, 'utf8');
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const mod = await import(
  `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`
);

const {
  computeTotalFrames,
  classifyFrameDeltas,
  formatFpsLabel,
  parseFrameSelection,
  splitIntoBatches,
  getRecommendedZipBatchSize,
} = mod;

test('computeTotalFrames calculates expected counts and guards invalid input', () => {
  assert.equal(computeTotalFrames(30, 60), 1800);
  assert.equal(computeTotalFrames(10, 24), 240);
  assert.equal(computeTotalFrames(229, 30), 6870);
  assert.equal(computeTotalFrames(0, 60), 1);
  assert.equal(computeTotalFrames(-5, 30), 1);
  assert.equal(computeTotalFrames(10, 0), 1);
  assert.equal(computeTotalFrames(Number.NaN, 30), 1);
  assert.equal(computeTotalFrames(10, Number.POSITIVE_INFINITY), 1);
});

test('classifyFrameDeltas detects integer CFR rates with slight jitter', () => {
  for (const fps of [24, 25, 30, 50, 60]) {
    const deltas = Array.from(
      { length: 20 },
      (_, i) => (1 / fps) * (1 + (i % 2 === 0 ? 0.004 : -0.004)),
    );
    const result = classifyFrameDeltas(deltas);
    assert.deepEqual(result, { fps, estimated: false, isVfr: false });
  }
});

test('classifyFrameDeltas detects exact NTSC rates', () => {
  for (const fps of [23.976, 29.97, 59.94]) {
    const deltas = Array.from({ length: 20 }, () => 1 / fps);
    const result = classifyFrameDeltas(deltas);
    assert.deepEqual(result, { fps, estimated: false, isVfr: false });
  }
});

test('classifyFrameDeltas flags VFR and low-confidence streams as estimated', () => {
  const vfrDeltas = [0.016, 0.033, 0.016, 0.05, 0.017, 0.034, 0.016, 0.048, 0.016, 0.033, 0.025, 0.04];
  const vfr = classifyFrameDeltas(vfrDeltas);
  assert.equal(vfr.isVfr, true);
  assert.equal(vfr.estimated, true);

  const tooFew = classifyFrameDeltas([0.033, 0.033, 0.033]);
  assert.deepEqual(tooFew, { fps: 30, estimated: true, isVfr: false });

  const borderline = classifyFrameDeltas(Array.from({ length: 8 }, () => 1 / 30));
  assert.equal(borderline.fps, 30);
  assert.equal(borderline.estimated, true);
  assert.equal(borderline.isVfr, false);
});

test('formatFpsLabel shows honest estimated and VFR labels', () => {
  assert.equal(formatFpsLabel(60, false, false), '60 fps');
  assert.equal(formatFpsLabel(29.97, false, false), '29.97 fps');
  assert.equal(formatFpsLabel(30, true, false), '30 fps (estimated)');
  assert.equal(formatFpsLabel(59.94, true, true), '59.94 fps (VFR estimated)');
});

test('parseFrameSelection deduplicates, sorts, reverses ranges, and clamps bounds', () => {
  assert.deepEqual(parseFrameSelection('10, 1-3, 2, 10, 5-4, 9999', 1800), [0, 1, 2, 3, 4, 9]);
  assert.deepEqual(parseFrameSelection('  1 , 3-3 , 5 ', 5), [0, 2, 4]);
  assert.deepEqual(parseFrameSelection('0, -3, abc, ', 100), []);
  assert.deepEqual(parseFrameSelection('', 100), []);
  assert.deepEqual(parseFrameSelection('1-10', 0), []);
  assert.deepEqual(parseFrameSelection('1-1800', 1800).length, 1800);
});

test('splitIntoBatches partitions 1800 frames with zero missing or duplicate indices', () => {
  const total = computeTotalFrames(30, 60);
  const all = Array.from({ length: total }, (_, i) => i);
  const batchSize = getRecommendedZipBatchSize(1920, 1080, 'jpeg');
  assert.equal(batchSize, 300);

  const batches = splitIntoBatches(all, batchSize);
  assert.equal(batches.length, 6);
  const flat = batches.flat();
  assert.equal(flat.length, 1800);
  assert.equal(new Set(flat).size, 1800);
  assert.equal(flat[0], 0);
  assert.equal(flat[1799], 1799);

  // Uneven tail and edge cases
  assert.deepEqual(splitIntoBatches([0, 1, 2, 3, 4], 2), [[0, 1], [2, 3], [4]]);
  assert.deepEqual(splitIntoBatches([], 100), []);
  assert.deepEqual(splitIntoBatches([1, 2], 0), [[1], [2]]);
});

test('getRecommendedZipBatchSize scales down for higher resolutions and PNG', () => {
  assert.equal(getRecommendedZipBatchSize(3840, 2160, 'png'), 80);
  assert.equal(getRecommendedZipBatchSize(1920, 1080, 'png'), 150);
  assert.equal(getRecommendedZipBatchSize(1280, 720, 'png'), 250);
  assert.equal(getRecommendedZipBatchSize(3840, 2160, 'jpeg'), 200);
  assert.equal(getRecommendedZipBatchSize(1920, 1080, 'jpeg'), 300);
  assert.equal(getRecommendedZipBatchSize(1280, 720, 'jpeg'), 400);
});

test('classifyFrameDeltas reads millisecond-rounded timestamps correctly', () => {
  for (const fps of [24, 30, 60]) {
    const stamps = Array.from({ length: 151 }, (_, i) => Math.round((i * 1000) / fps) / 1000);
    const deltas = stamps.slice(1).map((t, i) => t - stamps[i]);
    assert.equal(classifyFrameDeltas(deltas).fps, fps);
  }
});

test('classifyFrameDeltas keeps 59.94 apart from 60', () => {
  const stamps = Array.from({ length: 151 }, (_, i) => Math.round((i * 1001) / 60) / 1000);
  const deltas = stamps.slice(1).map((t, i) => t - stamps[i]);
  assert.equal(classifyFrameDeltas(deltas).fps, 59.94);
});

test('frameSeekTime aims inside the frame and frameIndexAt maps back to it', () => {
  for (const fps of [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]) {
    for (let i = 0; i < 1500; i += 1) {
      assert.equal(mod.frameIndexAt(mod.frameSeekTime(i, fps, 100), fps), i);
      assert.equal(mod.frameIndexAt(i / fps, fps), i);
    }
  }
});

test('classifyFrameDeltas still reads 59.94 when some frames are dropped', () => {
  const all = Array.from({ length: 171 }, (_, i) => Math.round((i * 1001) / 60) / 1000);
  const stamps = all.filter((_, i) => i % 9 !== 4);
  const deltas = stamps.slice(1).map((t, i) => t - stamps[i]);
  assert.equal(classifyFrameDeltas(deltas).fps, 59.94);
});
