/**
 * Direct port of SharpScale.java (v2.6.9 — includes the R/B channel fix).
 * Two-pass separable Catmull-Rom bicubic scaler + halo-guarded adaptive unsharp.
 */

function cubic(x: number): number {
  const ax = Math.abs(x);
  if (ax < 1) return 1.5 * ax * ax * ax - 2.5 * ax * ax + 1;
  if (ax < 2) return -0.5 * ax * ax * ax + 2.5 * ax * ax - 4 * ax + 2;
  return 0;
}

function clampi(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function scaleBicubic(
  src: ImageData,
  dw: number,
  dh: number,
  magnification = 1,
): ImageData | null {
  const sw = src.width;
  const sh = src.height;
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return null;

  // Byte budget guard (~10M px max in memory)
  const limit = 10_000_000;
  if (sw * sh > limit || dw * dh > limit) return null;

  const inData = src.data;
  const mid = new Uint8ClampedArray(dw * sh * 4);
  const scaleX = sw / dw;

  // Pass 1: horizontal
  for (let x = 0; x < dw; x++) {
    const fx = (x + 0.5) * scaleX - 0.5;
    const x0 = Math.floor(fx);
    const t = fx - x0;
    const w0 = cubic(t + 1);
    const w1 = cubic(t);
    const w2 = cubic(1 - t);
    const w3 = cubic(2 - t);

    const xa = clampi(x0 - 1, 0, sw - 1) * 4;
    const xb = clampi(x0, 0, sw - 1) * 4;
    const xc = clampi(x0 + 1, 0, sw - 1) * 4;
    const xd = clampi(x0 + 2, 0, sw - 1) * 4;

    for (let y = 0; y < sh; y++) {
      const srcRow = y * sw * 4;
      const dstIdx = (y * dw + x) * 4;
      mid[dstIdx] = clamp255(
        Math.round(
          w0 * inData[srcRow + xa] +
            w1 * inData[srcRow + xb] +
            w2 * inData[srcRow + xc] +
            w3 * inData[srcRow + xd],
        ),
      );
      mid[dstIdx + 1] = clamp255(
        Math.round(
          w0 * inData[srcRow + xa + 1] +
            w1 * inData[srcRow + xb + 1] +
            w2 * inData[srcRow + xc + 1] +
            w3 * inData[srcRow + xd + 1],
        ),
      );
      mid[dstIdx + 2] = clamp255(
        Math.round(
          w0 * inData[srcRow + xa + 2] +
            w1 * inData[srcRow + xb + 2] +
            w2 * inData[srcRow + xc + 2] +
            w3 * inData[srcRow + xd + 2],
        ),
      );
      mid[dstIdx + 3] = 255;
    }
  }

  // Pass 2: vertical
  const out = new Uint8ClampedArray(dw * dh * 4);
  const scaleY = sh / dh;
  for (let y = 0; y < dh; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.floor(fy);
    const t = fy - y0;
    const w0 = cubic(t + 1);
    const w1 = cubic(t);
    const w2 = cubic(1 - t);
    const w3 = cubic(2 - t);

    const r0 = clampi(y0 - 1, 0, sh - 1) * dw * 4;
    const r1 = clampi(y0, 0, sh - 1) * dw * 4;
    const r2 = clampi(y0 + 1, 0, sh - 1) * dw * 4;
    const r3 = clampi(y0 + 2, 0, sh - 1) * dw * 4;
    const outRow = y * dw * 4;

    for (let x = 0; x < dw; x++) {
      const ox = x * 4;
      const dstIdx = outRow + ox;
      out[dstIdx] = clamp255(
        Math.round(
          w0 * mid[r0 + ox] + w1 * mid[r1 + ox] + w2 * mid[r2 + ox] + w3 * mid[r3 + ox],
        ),
      );
      out[dstIdx + 1] = clamp255(
        Math.round(
          w0 * mid[r0 + ox + 1] +
            w1 * mid[r1 + ox + 1] +
            w2 * mid[r2 + ox + 1] +
            w3 * mid[r3 + ox + 1],
        ),
      );
      out[dstIdx + 2] = clamp255(
        Math.round(
          w0 * mid[r0 + ox + 2] +
            w1 * mid[r1 + ox + 2] +
            w2 * mid[r2 + ox + 2] +
            w3 * mid[r3 + ox + 2],
        ),
      );
      out[dstIdx + 3] = 255;
    }
  }

  // Gentle, noise-gated adaptive unsharp: keeps edges clean without amplifying
  // 4K H.264/HEVC compression blocks or creating harsh halo rings on deep zoom.
  const mag = Math.max(1, magnification);
  if (mag > 1.08) {
    const amount = Math.min(0.24, (mag - 1) * 0.14);
    const deadzone = 3;
    const copy = new Uint8ClampedArray(out);
    for (let y = 0; y < dh; y++) {
      const row = y * dw;
      const up = (y > 0 ? y - 1 : 0) * dw;
      const dn = (y < dh - 1 ? y + 1 : y) * dw;
      for (let x = 0; x < dw; x++) {
        const xl = Math.max(0, x - 1);
        const xr = Math.min(dw - 1, x + 1);
        const idx = (row + x) * 4;
        const iL = (row + xl) * 4;
        const iR = (row + xr) * 4;
        const iU = (up + x) * 4;
        const iD = (dn + x) * 4;

        for (let ch = 0; ch < 3; ch++) {
          const cv = copy[idx + ch];
          const avg = (copy[iL + ch] + copy[iR + ch] + copy[iU + ch] + copy[iD + ch]) * 0.25;
          let hp = cv - avg;
          if (hp > -deadzone && hp < deadzone) continue;
          if (hp > 16) hp = 16;
          else if (hp < -16) hp = -16;
          out[idx + ch] = clamp255(cv + Math.round(amount * hp));
        }
      }
    }
  }

  return new ImageData(out, dw, dh);
}
