import { CustomColorCorrection, PRESET_NAMES } from '../types';

/**
 * Direct port of ColorGrade.java (canonical v2.6.4 / v2.5.13 pipeline).
 *
 * Preset table order:
 *   [0] bright, [1] contrast, [2] sat, [3] warm, [4] shadow, [5] high, [6] vig, [7] sharp
 */
export const PRESETS: ReadonlyArray<readonly number[]> = [
  [0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0],       // 0 Original
  [0.015, 1.15, 1.18, 0.06, 0.3, 0.22, 0.1, 0.6], // 1 HDR+
  [0.0, 1.22, 0.95, -0.25, 0.35, 0.28, 0.2, 0.35], // 2 Cinematic
  [0.0, 1.18, 1.35, 0.05, 0.15, 0.12, 0.0, 0.5],  // 3 Vivid
  [0.03, 1.0, 1.08, 0.4, 0.0, 0.0, 0.0, 0.0],     // 4 Warm
  [0.0, 1.0, 1.05, -0.4, 0.0, 0.0, 0.0, 0.0],     // 5 Cool
];

export const DEFAULT_CUSTOM: CustomColorCorrection = {
  bright: 0,
  contrast: 1,
  sat: 1,
  warm: 0,
  shadow: 0,
  high: 0,
};

export function presetName(preset: number): string {
  const idx = Math.max(0, Math.min(PRESET_NAMES.length - 1, preset));
  return PRESET_NAMES[idx];
}

export function activeParams(
  preset: number,
  custom: CustomColorCorrection | null,
): readonly number[] {
  if (custom) {
    return [
      custom.bright,
      custom.contrast,
      custom.sat,
      custom.warm,
      custom.shadow,
      custom.high,
      0,
      0,
    ];
  }
  const idx = Math.max(0, Math.min(PRESETS.length - 1, preset));
  return PRESETS[idx];
}

export function sharpenScale(zoom: number): number {
  return Math.max(0.55, Math.min(1.0, 1.0 - 0.06 * Math.max(0, zoom - 1)));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Returns a fast CSS filter approximation for real-time HTMLVideoElement playback,
 * matching the brightness/contrast/sat/warmth of the active preset or custom grading.
 * Exact per-pixel pipeline (including denoise, unsharp, shadow/highlight masks, vignette)
 * is applied via gradeImageData() on Frame Mode, Screenshots, and Exports.
 */
export function buildLiveCssFilter(
  preset: number,
  custom: CustomColorCorrection | null,
): string {
  const p = activeParams(preset, custom);
  if (
    !custom &&
    preset <= 0
  ) {
    return 'none';
  }
  const bright = 1 + p[0];
  const contrast = p[1];
  const sat = p[2];
  const warm = p[3];
  const shadowLift = p[4] * 0.12;
  const sepia = warm > 0 ? Math.min(0.45, warm * 0.45) : 0;
  const hue = warm < 0 ? warm * 24 : 0;
  return `brightness(${Math.max(0.1, bright + shadowLift).toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${sat.toFixed(3)}) sepia(${sepia.toFixed(3)}) hue-rotate(${hue.toFixed(1)}deg)`;
}

/**
 * Canonical float-space pixel pipeline matching ColorGrade.java v2.6.4:
 *   1. Single 3×3 gather: box mean & Gaussian [1 2 1; 2 4 2; 1 2 1]/16
 *   2. Light denoise -> unsharp (skipped for custom correction or Original)
 *   3. bright -> contrast (pivot 0.5) -> saturation -> warm
 *   4. shadow / highlight masks from post-warm clamped luma
 *   5. Multiplicative vignette with linear radius smooth(0.20, 0.80) [optional]
 *   6. Single round + clamp to 0..255
 */
export function gradeImageData(
  src: ImageData,
  preset: number,
  custom: CustomColorCorrection | null,
  zoom = 1,
  vignette = true,
  cropOffset?: { ox: number; oy: number; fullW: number; fullH: number },
): ImageData {
  if (!custom && preset <= 0) {
    return src;
  }

  const { width: w, height: h, data } = src;
  if (w <= 0 || h <= 0) return src;

  const p = activeParams(preset, custom);
  const bright = p[0];
  const contrast = p[1];
  const sat = p[2];
  const warm = p[3];
  const shadow = p[4];
  const high = p[5];
  const vig = vignette ? p[6] : 0;
  const isCustom = custom !== null;
  const sharp = isCustom ? 0 : p[7] * sharpenScale(zoom);
  const denoise = isCustom || zoom >= 2.0 ? 0 : 0.12;

  const out = new Uint8ClampedArray(data.length);
  const inv255 = 1 / 255;
  const useKernel = denoise > 0.001 || sharp > 0.001;

  const ox = cropOffset ? cropOffset.ox : 0;
  const oy = cropOffset ? cropOffset.oy : 0;
  const fullW = cropOffset ? cropOffset.fullW : w;
  const fullH = cropOffset ? cropOffset.fullH : h;
  const halfW = fullW / 2;
  const halfH = fullH / 2;
  const vigCorner = Math.sqrt(halfW * halfW + halfH * halfH) || 1;

  for (let y = 0; y < h; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < h - 1 ? y + 1 : y;
    const row = y * w;
    const rowUp = yUp * w;
    const rowDn = yDn * w;
    const dy = oy + y + 0.5 - halfH;

    for (let x = 0; x < w; x++) {
      const idx = (row + x) * 4;
      let r: number;
      let g: number;
      let b: number;

      if (useKernel) {
        const xL = x > 0 ? x - 1 : 0;
        const xR = x < w - 1 ? x + 1 : x;

        const iTL = (rowUp + xL) * 4;
        const iTC = (rowUp + x) * 4;
        const iTR = (rowUp + xR) * 4;
        const iML = (row + xL) * 4;
        const iMC = idx;
        const iMR = (row + xR) * 4;
        const iBL = (rowDn + xL) * 4;
        const iBC = (rowDn + x) * 4;
        const iBR = (rowDn + xR) * 4;

        // Channel R
        {
          const mc = data[iMC];
          const box =
            (data[iTL] + data[iTC] + data[iTR] + data[iML] + mc + data[iMR] + data[iBL] + data[iBC] + data[iBR]) / 9;
          const gauss =
            (data[iTL] + 2 * data[iTC] + data[iTR] + 2 * data[iML] + 4 * mc + 2 * data[iMR] + data[iBL] + 2 * data[iBC] + data[iBR]) / 16;
          const cD = mc + (box - mc) * denoise;
          const bD = gauss + (box - gauss) * denoise;
          r = (cD + sharp * (cD - bD)) * inv255;
        }
        // Channel G
        {
          const mc = data[iMC + 1];
          const box =
            (data[iTL + 1] + data[iTC + 1] + data[iTR + 1] + data[iML + 1] + mc + data[iMR + 1] + data[iBL + 1] + data[iBC + 1] + data[iBR + 1]) / 9;
          const gauss =
            (data[iTL + 1] + 2 * data[iTC + 1] + data[iTR + 1] + 2 * data[iML + 1] + 4 * mc + 2 * data[iMR + 1] + data[iBL + 1] + 2 * data[iBC + 1] + data[iBR + 1]) / 16;
          const cD = mc + (box - mc) * denoise;
          const bD = gauss + (box - gauss) * denoise;
          g = (cD + sharp * (cD - bD)) * inv255;
        }
        // Channel B
        {
          const mc = data[iMC + 2];
          const box =
            (data[iTL + 2] + data[iTC + 2] + data[iTR + 2] + data[iML + 2] + mc + data[iMR + 2] + data[iBL + 2] + data[iBC + 2] + data[iBR + 2]) / 9;
          const gauss =
            (data[iTL + 2] + 2 * data[iTC + 2] + data[iTR + 2] + 2 * data[iML + 2] + 4 * mc + 2 * data[iMR + 2] + data[iBL + 2] + 2 * data[iBC + 2] + data[iBR + 2]) / 16;
          const cD = mc + (box - mc) * denoise;
          const bD = gauss + (box - gauss) * denoise;
          b = (cD + sharp * (cD - bD)) * inv255;
        }
      } else {
        r = data[idx] * inv255;
        g = data[idx + 1] * inv255;
        b = data[idx + 2] * inv255;
      }

      // 3) brightness -> contrast (pivot 0.5) -> saturation -> warm
      r += bright;
      g += bright;
      b += bright;

      r = (r - 0.5) * contrast + 0.5;
      g = (g - 0.5) * contrast + 0.5;
      b = (b - 0.5) * contrast + 0.5;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * sat;
      g = lum + (g - lum) * sat;
      b = lum + (b - lum) * sat;

      r += warm * 0.08;
      b -= warm * 0.08;

      // 4) shadow / highlight masks from post-warm clamped luma
      const l01 = clamp01(0.299 * r + 0.587 * g + 0.114 * b);
      const sMask = 1 - smooth(0, 0.45, l01);
      const hMask = smooth(0.55, 1, l01);
      const sAdd = shadow * sMask * 0.1;
      const hSub = high * hMask * 0.1;
      r += sAdd - hSub;
      g += sAdd - hSub;
      b += sAdd - hSub;

      // 5) multiplicative vignette with linear radius
      if (vig > 0.0001) {
        const dx = ox + x + 0.5 - halfW;
        const rad = Math.sqrt(dx * dx + dy * dy) / vigCorner;
        const k = 1 - vig * smooth(0.2, 0.8, rad);
        r *= k;
        g *= k;
        b *= k;
      }

      // 6) single round + clamp
      out[idx] = clamp255(Math.round(clamp01(r) * 255));
      out[idx + 1] = clamp255(Math.round(clamp01(g) * 255));
      out[idx + 2] = clamp255(Math.round(clamp01(b) * 255));
      out[idx + 3] = data[idx + 3];
    }
  }

  return new ImageData(out, w, h);
}

/** Formats slider value identically to MainActivity.fmtCorrection(). */
export function fmtCorrection(idx: number, val: number): string {
  if (idx === 1 || idx === 2) {
    return `${Math.round(val * 100)}%`;
  }
  const pct = Math.round(val * 100);
  return pct >= 0 ? `+${pct}` : `${pct}`;
}
