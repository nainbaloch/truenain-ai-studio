/**
 * Direct port of SharpFrameScorer.java.
 * Computes Laplacian variance heuristic on a downsampled (<= 192px max edge) copy
 * of the source frame for "Find Sharper Frame (nearby)".
 */
export function scoreFrameSharpness(source: HTMLCanvasElement): number {
  const w = source.width;
  const h = source.height;
  if (w < 4 || h < 4) return -1;

  const factor = Math.min(1, 192 / Math.max(w, h));
  const sw = Math.max(4, Math.round(w * factor));
  const sh = Math.max(4, Math.round(h * factor));

  const sample = document.createElement('canvas');
  sample.width = sw;
  sample.height = sh;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  if (!ctx) return -1;
  ctx.drawImage(source, 0, 0, sw, sh);

  const data = ctx.getImageData(0, 0, sw, sh).data;
  const lum = (i: number) =>
    (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >>> 8;

  let sum = 0;
  let count = 0;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = (y * sw + x) * 4;
      const center = lum(idx);
      const lap =
        4 * center -
        lum(idx - 4) -
        lum(idx + 4) -
        lum(idx - sw * 4) -
        lum(idx + sw * 4);
      sum += lap * lap;
      count++;
    }
  }
  return count === 0 ? -1 : sum / count;
}
