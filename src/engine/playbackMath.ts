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

/**
 * Generates metadata and thumbnail for a user-selected video File using an offscreen video element.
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
  thumbUrl?: string;
}> {
  const url = existingUrl ?? URL.createObjectURL(file);
  return new Promise((resolve) => {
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
      resolve({
        url,
        durationSec,
        width,
        height,
        fpsEstimate: 30,
        thumbUrl,
      });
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
