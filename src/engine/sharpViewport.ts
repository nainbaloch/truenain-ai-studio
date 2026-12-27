import { CustomColorCorrection } from '../types';
import { gradeImageData } from './colorGrade';
import { scaleBicubic } from './sharpScale';

export interface SharpViewportParams {
  source: HTMLVideoElement | HTMLCanvasElement;
  srcW: number;
  srcH: number;
  targetCanvas: HTMLCanvasElement;
  viewW: number;
  viewH: number;
  baseScale: number;
  zoom: number;
  panX: number;
  panY: number;
  rotDeg: number;
  gradePreset: number;
  customColor: CustomColorCorrection | null;
}

// Reusable scratch canvases to reduce GC churn during pan/zoom settling
let cachedCropCanvas: HTMLCanvasElement | null = null;
let cachedSharpCanvas: HTMLCanvasElement | null = null;

/**
 * Renders a viewport-exact, settled Catmull-Rom bicubic sharp crop onto targetCanvas.
 * Mirrors TRUE NAIN's ZoomController.onSettled() + SharpScale.scale() + zoomOverlay
 * so deep zoom stays crisp at full display DPR instead of stretching a low-res CSS layer.
 *
 * Returns true if the sharp overlay was rendered successfully.
 */
export function renderSharpViewport(p: SharpViewportParams): boolean {
  const {
    source,
    srcW,
    srcH,
    targetCanvas,
    viewW,
    viewH,
    baseScale,
    zoom,
    panX,
    panY,
    rotDeg,
    gradePreset,
    customColor,
  } = p;

  if (srcW <= 0 || srcH <= 0 || viewW <= 0 || viewH <= 0 || zoom <= 1.05) {
    return false;
  }

  // Ensure video element actually has a decoded current frame before reading pixels
  if (source instanceof HTMLVideoElement && source.readyState < 2) {
    return false;
  }

  const s = baseScale * zoom;
  if (s <= 0) return false;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const outW = Math.max(1, Math.round(viewW * dpr));
  const outH = Math.max(1, Math.round(viewH * dpr));

  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Inverse map viewport corners (vx, vy) -> source pixels (sx, sy)
  const mapToSrc = (vx: number, vy: number) => {
    const dx = (vx - viewW / 2 - panX) / s;
    const dy = (vy - viewH / 2 - panY) / s;
    return {
      x: srcW / 2 + dx * cos + dy * sin,
      y: srcH / 2 - dx * sin + dy * cos,
    };
  };

  const c0 = mapToSrc(0, 0);
  const c1 = mapToSrc(viewW, 0);
  const c2 = mapToSrc(viewW, viewH);
  const c3 = mapToSrc(0, viewH);

  // Margin of 2 source px prevents dark edge clamp on Catmull-Rom 4-tap filter
  const cropL = Math.max(0, Math.floor(Math.min(c0.x, c1.x, c2.x, c3.x)) - 2);
  const cropT = Math.max(0, Math.floor(Math.min(c0.y, c1.y, c2.y, c3.y)) - 2);
  const cropR = Math.min(srcW, Math.ceil(Math.max(c0.x, c1.x, c2.x, c3.x)) + 2);
  const cropB = Math.min(srcH, Math.ceil(Math.max(c0.y, c1.y, c2.y, c3.y)) + 2);

  const cropW = cropR - cropL;
  const cropH = cropB - cropT;
  if (cropW <= 1 || cropH <= 1) return false;

  // Reuse visible source crop canvas
  if (!cachedCropCanvas) cachedCropCanvas = document.createElement('canvas');
  const cropCanvas = cachedCropCanvas;
  if (cropCanvas.width !== cropW || cropCanvas.height !== cropH) {
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
  }
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) return false;

  try {
    cropCtx.clearRect(0, 0, cropW, cropH);
    cropCtx.drawImage(source, cropL, cropT, cropW, cropH, 0, 0, cropW, cropH);
  } catch {
    return false;
  }

  let imgData = cropCtx.getImageData(0, 0, cropW, cropH);

  // Apply ColorGrade on crop using FULL-FRAME vignette coordinates so there is zero
  // brightness/vignette jump when swapping from the base canvas to the sharp overlay.
  if (customColor || gradePreset > 0) {
    imgData = gradeImageData(imgData, gradePreset, customColor, zoom, true, {
      ox: cropL,
      oy: cropT,
      fullW: srcW,
      fullH: srcH,
    });
  }

  // Screen device pixels per source pixel
  const mag = s * dpr;

  // Allow up to 4.2M px so Retina/high-DPR viewports render at full native sharpness
  const maxDstPixels = 4_200_000;
  const maxSrcPixels = 3_600_000;
  let dstCropW = Math.max(1, Math.round(cropW * mag));
  let dstCropH = Math.max(1, Math.round(cropH * mag));
  if (dstCropW * dstCropH > maxDstPixels) {
    const shrink = Math.sqrt(maxDstPixels / (dstCropW * dstCropH));
    dstCropW = Math.max(1, Math.round(dstCropW * shrink));
    dstCropH = Math.max(1, Math.round(dstCropH * shrink));
  }

  let sharpCanvas: HTMLCanvasElement;
  if (mag > 1.04 && cropW * cropH <= maxSrcPixels) {
    const scaled = scaleBicubic(imgData, dstCropW, dstCropH, Math.min(2.6, mag));
    if (scaled) {
      if (!cachedSharpCanvas) cachedSharpCanvas = document.createElement('canvas');
      sharpCanvas = cachedSharpCanvas;
      if (sharpCanvas.width !== dstCropW || sharpCanvas.height !== dstCropH) {
        sharpCanvas.width = dstCropW;
        sharpCanvas.height = dstCropH;
      }
      const sCtx = sharpCanvas.getContext('2d');
      if (!sCtx) return false;
      sCtx.putImageData(scaled, 0, 0);
    } else {
      cropCtx.putImageData(imgData, 0, 0);
      sharpCanvas = cropCanvas;
    }
  } else {
    cropCtx.putImageData(imgData, 0, 0);
    sharpCanvas = cropCanvas;
  }

  // Composite sharp crop onto full-viewport target canvas with exact transform
  if (targetCanvas.width !== outW || targetCanvas.height !== outH) {
    targetCanvas.width = outW;
    targetCanvas.height = outH;
  }
  const tCtx = targetCanvas.getContext('2d');
  if (!tCtx) return false;

  tCtx.save();
  tCtx.setTransform(1, 0, 0, 1, 0, 0);
  tCtx.clearRect(0, 0, outW, outH);
  tCtx.imageSmoothingEnabled = true;
  tCtx.imageSmoothingQuality = 'high';

  // Forward transform: viewport center + pan -> rotate -> scale -> source offset
  tCtx.translate((viewW / 2 + panX) * dpr, (viewH / 2 + panY) * dpr);
  tCtx.rotate(rad);
  tCtx.scale(mag, mag);
  tCtx.drawImage(
    sharpCanvas,
    cropL - srcW / 2,
    cropT - srcH / 2,
    cropW,
    cropH,
  );
  tCtx.restore();

  return true;
}
