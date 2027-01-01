/**
 * Direct ports of PlaybackMath.java, LibraryOrder.java, and formatting/parsing utilities.
 */

export function maxManualFps(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) return 60;
  return Math.max(1, Math.min(120, Math.ceil(fps)));
}

export function effectiveSpeed(base: number, holdBoost: boolean): number {
  return holdBoost ? 2.0 : base;
}

export function formatSpeed(s: number): string {
  if (s === 0.05) return '0.05x';
  if (s === 0.1) return '0.10x';
  if (s === 0.25) return '0.25x';
  if (s === 0.5) return '0.50x';
  if (s === 0.75) return '0.75x';
  if (s === 1.0) return '1.00x';
  if (s === 1.25) return '1.25x';
  if (s === 1.5) return '1.50x';
  if (s === 2.0) return '2.00x';
  return `${s.toFixed(2)}x`;
}

/**
 * Time to seek to for a given frame. Aims at the middle of the frame: seeking to the exact
 * boundary (idx / fps) often returns the previous frame.
 */
export function frameSeekTime(frameIdx: number, fps: number, durationSec: number): number {
  const target = (frameIdx + 0.5) / fps;
  return Math.max(0, Math.min(durationSec - 0.001, target));
}

/** Frame that is on screen at a given time. */
export function frameIndexAt(timeSec: number, fps: number): number {
  return Math.max(0, Math.floor(timeSec * fps + 0.001));
}

/**
 * Resolves once a seeked frame has had time to reach the screen. The timeout keeps long
 * exports moving when requestAnimationFrame is paused (app in background).
 */
export function waitForFramePaint(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function fmtPts(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(3).padStart(6, '0')}`;
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Port of LibraryOrder.step(): returns next/prev index without wrap-around.
 */
export function stepLibraryOrder<T extends { id: string }>(
  order: T[],
  currentId: string | null,
  dir: 1 | -1,
): number {
  if (!order.length || !currentId) return -1;
  const pos = order.findIndex((item) => item.id === currentId);
  if (pos < 0) return -1;
  const target = pos + dir;
  return target < 0 || target >= order.length ? -1 : target;
}

/**
 * Parses 1-based custom frame selection string like "1,5,10,25-100".
 * Returns sorted unique 0-based frame indices within [0, totalFrames - 1].
 */
export function parseFrameSelection(spec: string, totalFrames: number): number[] {
  const max = Math.max(0, totalFrames);
  if (max === 0) return [];
  const trimmed = spec.trim();
  if (!trimmed) return [];

  const result = new Set<number>();
  const parts = trimmed.split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-').map((s) => s.trim());
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const start = Math.max(1, Math.min(a, b));
      const end = Math.min(max, Math.max(a, b));
      for (let n = start; n <= end; n++) result.add(n - 1);
    } else {
      const n = parseInt(part, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= max) result.add(n - 1);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

/** Compute exact container-fitted content rect dimensions (FIT / FILL / 1:1). */
export function computeDisplayScale(
  vw: number,
  vh: number,
  cw: number,
  ch: number,
  rotDeg: number,
  displayMode: 0 | 1 | 2,
): number {
  if (vw <= 0 || vh <= 0 || cw <= 0 || ch <= 0) return 1;
  if (displayMode === 2) return 1; // 1:1 pixel-perfect
  const rad = (rotDeg * Math.PI) / 180;
  const sin = Math.sin(rad);
  const swap = sin * sin >= 0.5;
  const rw = swap ? ch : cw;
  const rh = swap ? cw : ch;
  if (displayMode === 1) {
    return Math.max(vw / rw, vh / rh); // FILL
  }
  return Math.min(vw / rw, vh / rh); // FIT
}

export function normalizeDeg(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

export const STANDARD_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

export interface FpsDetectionResult {
  fps: number;
  estimated: boolean;
  isVfr: boolean;
}

export function computeTotalFrames(durationSec: number, fps: number): number {
  if (!Number.isFinite(durationSec) || !Number.isFinite(fps) || durationSec <= 0 || fps <= 0) {
    return 1;
  }
  return Math.max(1, Math.round(durationSec * fps));
}

export function splitIntoBatches<T>(items: T[], batchSize: number): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(batchSize));
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

export function getRecommendedZipBatchSize(
  width: number,
  height: number,
  format: 'jpeg' | 'png',
): number {
  const px = Math.max(0, width) * Math.max(0, height);
  if (format === 'png') {
    if (px >= 3840 * 2160) return 80;
    if (px >= 1920 * 1080) return 150;
    return 250;
  }
  if (px >= 3840 * 2160) return 200;
  if (px >= 1920 * 1080) return 300;
  return 400;
}

export function formatFpsLabel(fps: number, estimated?: boolean, isVfr?: boolean): string {
  const rounded =
    Math.abs(fps - Math.round(fps)) < 0.01 ? `${Math.round(fps)}` : fps.toFixed(2).replace(/\.?0+$/, '');
  if (isVfr) return `${rounded} fps (VFR estimated)`;
  if (estimated) return `${rounded} fps (estimated)`;
  return `${rounded} fps`;
}

/**
 * Classifies frame-interval deltas (in seconds) collected from decoded video frames.
 * Snaps tight CFR streams to standard rates (23.976/24/25/29.97/30/50/59.94/60)
 * and flags variable frame rate (VFR) or low-confidence measurements as estimated.
 */
export function classifyFrameDeltas(deltas: number[]): FpsDetectionResult {
  const valid = deltas.filter((d) => Number.isFinite(d) && d > 0.004 && d < 0.25).sort((a, b) => a - b);
  if (valid.length < 6) {
    return { fps: 30, estimated: true, isVfr: false };
  }

  const pick = (q: number) => {
    const pos = Math.min(valid.length - 1, Math.max(0, Math.floor(q * (valid.length - 1))));
    return valid[pos];
  };

  const medianDt = pick(0.5);
  const q25 = pick(0.25);
  const q75 = pick(0.75);
  const iqrRatio = medianDt > 0 ? (q75 - q25) / medianDt : 1;

  let outliers = 0;
  for (const d of valid) {
    if (Math.abs(d - medianDt) / medianDt > 0.08) outliers += 1;
  }
  const outlierRatio = outliers / valid.length;
  const isVfr = iqrRatio > 0.12 || outlierRatio > 0.18;

  // Count frames over total time, not the median step: WebM timestamps are whole milliseconds,
  // so 60 fps arrives as a mix of 16 ms and 17 ms steps. A dropped frame shows up as one step
  // two or three frames long, so it still counts the right number of frames.
  let frames = 0;
  let span = 0;
  for (const d of valid) {
    const steps = Math.round(d / medianDt);
    if (steps < 1 || steps > 3 || Math.abs(d / (steps * medianDt) - 1) > 0.25) continue;
    frames += steps;
    span += d;
  }
  const rawFps = span > 0 ? frames / span : 1 / medianDt;
  let nearest: number = STANDARD_FPS[0];
  let bestDiff = Math.abs(rawFps - nearest);
  for (const cand of STANDARD_FPS) {
    const diff = Math.abs(rawFps - cand);
    if (diff < bestDiff) {
      bestDiff = diff;
      nearest = cand;
    }
  }

  const closeToStandard = bestDiff <= Math.max(0.45, nearest * 0.015);
  const fps = closeToStandard ? nearest : Math.round(rawFps * 100) / 100;
  const estimated = isVfr || !closeToStandard || valid.length < 10;

  return { fps, estimated, isVfr };
}

/**
 * Measures real frame rate from a local video URL using requestVideoFrameCallback.
 * Always cleans up and falls back cleanly to an estimated FPS if unsupported or blocked.
 */
export async function detectVideoFps(
  videoUrl: string,
  durationSec: number,
): Promise<FpsDetectionResult> {
  return new Promise((resolve) => {
    const video = document.createElement('video') as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    if (typeof video.requestVideoFrameCallback !== 'function') {
      resolve({ fps: 30, estimated: true, isVfr: false });
      return;
    }

    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    let done = false;
    let rvfcId: number | null = null;
    let lastMediaTime: number | null = null;
    const deltas: number[] = [];

    const finish = (result: FpsDetectionResult) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (rvfcId !== null && typeof video.cancelVideoFrameCallback === 'function') {
        try {
          video.cancelVideoFrameCallback(rvfcId);
        } catch {
          // Ignore cancel errors
        }
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish(classifyFrameDeltas(deltas));
    }, 3500);

    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      if (done) return;
      if (typeof meta?.mediaTime === 'number') {
        if (lastMediaTime !== null) {
          const dt = meta.mediaTime - lastMediaTime;
          if (dt > 0.004 && dt < 0.25) {
            deltas.push(dt);
          }
        }
        lastMediaTime = meta.mediaTime;
      }

      // A long enough span is needed to tell 59.94 from 60 and 29.97 from 30
      const spanSec = deltas.reduce((sum, d) => sum + d, 0);
      if (deltas.length >= 150 || (deltas.length >= 36 && spanSec >= 2.5)) {
        finish(classifyFrameDeltas(deltas));
        return;
      }
      rvfcId = video.requestVideoFrameCallback!(onFrame);
    };

    const startSampling = () => {
      if (done) return;
      if (Number.isFinite(durationSec) && durationSec > 1) {
        video.currentTime = Math.min(0.2, durationSec * 0.05);
      }
      rvfcId = video.requestVideoFrameCallback!(onFrame);
      video.play().catch(() => {
        finish({ fps: 30, estimated: true, isVfr: false });
      });
    };

    video.onloadeddata = startSampling;
    video.onerror = () => finish({ fps: 30, estimated: true, isVfr: false });
  });
}

/**
 * Generates metadata, thumbnail, and real FPS detection for a user-selected video File.
 */
export async function probeVideoFile(
  file: File,
  existingUrl?: string,
): Promise<{
  url: string;
  durationSec: number;
  width: number;
  height: number;
  fpsEstimate: number;
  fpsEstimated: boolean;
  fpsIsVfr: boolean;
  thumbUrl?: string;
}> {
  const url = existingUrl ?? URL.createObjectURL(file);
  const baseMeta = await new Promise<{
    durationSec: number;
    width: number;
    height: number;
    thumbUrl?: string;
  }>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    let done = false;
    const finish = (thumbUrl?: string) => {
      if (done) return;
      done = true;
      const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      // Clean up temporary video element without revoking object URL
      video.removeAttribute('src');
      video.load();
      resolve({ durationSec, width, height, thumbUrl });
    };

    const timer = window.setTimeout(() => finish(), 4000);

    video.onloadedmetadata = () => {
      const seekTarget = Math.min(0.5, Math.max(0, (video.duration || 0) * 0.1));
      if (seekTarget > 0) {
        video.currentTime = seekTarget;
      } else {
        window.clearTimeout(timer);
        finish();
      }
    };

    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const w = 224;
        const h = Math.max(126, Math.round((video.videoHeight / (video.videoWidth || 1)) * w));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          finish(canvas.toDataURL('image/jpeg', 0.72));
          return;
        }
      } catch {
        // Ignore canvas errors (e.g. unsupported codec)
      }
      finish();
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish();
    };
  });

  const fpsInfo = await detectVideoFps(url, baseMeta.durationSec);
  return {
    url,
    ...baseMeta,
    fpsEstimate: fpsInfo.fps,
    fpsEstimated: fpsInfo.estimated,
    fpsIsVfr: fpsInfo.isVfr,
  };
}

/** Converts a Uint8Array slice to base64 safely without call-stack overflow. */
function bytesToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/** Triggers a file save: native Android Gallery/Downloads inside APK, or browser download on web. */
export async function downloadBlob(
  blob: Blob,
  filename: string,
): Promise<{ ok: boolean; location?: string; error?: string }> {
  const native = window.TrueNainNative;
  if (
    native &&
    typeof native.startSaveFile === 'function' &&
    typeof native.appendSaveChunk === 'function' &&
    typeof native.finishSaveFile === 'function'
  ) {
    let token = '';
    try {
      const mime = blob.type || 'application/octet-stream';
      token = native.startSaveFile(filename, mime);
      if (token === 'PERMISSION_REQUIRED') {
        return {
          ok: false,
          error: 'Allow storage permission to save to Gallery, then try again',
        };
      }
      if (!token) {
        return { ok: false, error: 'Could not create file in storage' };
      }

      const CHUNK_SIZE = 256 * 1024;
      for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
        const buf = await blob.slice(offset, offset + CHUNK_SIZE).arrayBuffer();
        const b64 = bytesToBase64(new Uint8Array(buf));
        const ok = native.appendSaveChunk(token, b64);
        if (!ok) {
          native.abortSaveFile?.(token);
          return { ok: false, error: 'Failed while writing file data' };
        }
      }

      const savedLocation = native.finishSaveFile(token);
      if (!savedLocation) {
        return { ok: false, error: 'Could not finalize saved file' };
      }
      return { ok: true, location: savedLocation };
    } catch (err) {
      if (token) {
        try {
          native.abortSaveFile?.(token);
        } catch {
          // Ignore cleanup errors
        }
      }
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
