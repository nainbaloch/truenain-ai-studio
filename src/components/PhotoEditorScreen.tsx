import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  RotateCcw,
  RotateCw,
  ZoomOut,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Save,
} from 'lucide-react';
import { downloadBlob } from '../engine/playbackMath';

interface PhotoEditorScreenProps {
  files: File[];
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const PhotoEditorScreen: React.FC<PhotoEditorScreenProps> = ({
  files,
  onClose,
  onToast,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ downX: number; downY: number; panX: number; panY: number } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; scale: number } | null>(null);

  const [index, setIndex] = useState(0);
  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [stageSize, setStageSize] = useState({ w: 800, h: 600 });
  const [rotationQuarter, setRotationQuarter] = useState(0); // 0..3
  const [userScale, setUserScale] = useState(1); // >= 1 relative to fit
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasAlpha, setHasAlpha] = useState(false);

  const [dataUrl, setDataUrl] = useState<string>('');
  const currentFile = files[index];

  // Observe stage size
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) setStageSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load current image
  useEffect(() => {
    if (!currentFile) return;
    const url = URL.createObjectURL(currentFile);
    setImgSize({ w: 0, h: 0 });
    setHasAlpha(currentFile.type === 'image/png' || currentFile.type === 'image/webp');
    setRotationQuarter(0);
    setUserScale(1);
    setPan({ x: 0, y: 0 });
    setDirty(false);
    setDataUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [currentFile]);

  const effectiveW = rotationQuarter % 2 === 0 ? imgSize.w : imgSize.h;
  const effectiveH = rotationQuarter % 2 === 0 ? imgSize.h : imgSize.w;
  const fitScale =
    effectiveW > 0 && effectiveH > 0
      ? Math.min(stageSize.w / effectiveW, stageSize.h / effectiveH)
      : 1;
  const totalScale = fitScale * userScale;

  const clampPan = useCallback(
    (px: number, py: number, scale: number) => {
      const shownW = effectiveW * fitScale * scale;
      const shownH = effectiveH * fitScale * scale;
      const maxX = Math.max(0, (shownW - stageSize.w) / 2);
      const maxY = Math.max(0, (shownH - stageSize.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, px)),
        y: Math.max(-maxY, Math.min(maxY, py)),
      };
    },
    [effectiveW, effectiveH, fitScale, stageSize],
  );

  const rotate = (deltaQuarter: number) => {
    if (saving) return;
    setRotationQuarter((q) => (q + deltaQuarter + 4) % 4);
    setUserScale(1);
    setPan({ x: 0, y: 0 });
    setDirty(true);
  };

  const zoomBy = (factor: number) => {
    if (saving) return;
    const next = Math.max(1, Math.min(12, userScale * factor));
    if (Math.abs(next - userScale) < 0.001) return;
    setUserScale(next);
    setPan((p) => clampPan(p.x, p.y, next));
    setDirty(true);
  };

  const resetView = () => {
    if (saving) return;
    setRotationQuarter(0);
    setUserScale(1);
    setPan({ x: 0, y: 0 });
    setDirty(false);
  };

  const goTo = (delta: -1 | 1) => {
    if (saving) return;
    const target = index + delta;
    if (target < 0 || target >= files.length) return;
    if (dirty) onToast('Unsaved changes skipped — opening next photo');
    setIndex(target);
  };

  // WYSIWYG crop + rotation save (mirrors PhotoEditorActivity.saveImage)
  const saveImage = () => {
    const img = imgRef.current;
    if (saving || !img || effectiveW === 0 || effectiveH === 0) return;
    setSaving(true);

    try {
      // 1) Render rotated full-res image onto offscreen canvas
      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = effectiveW;
      rotCanvas.height = effectiveH;
      const rCtx = rotCanvas.getContext('2d');
      if (!rCtx) throw new Error('Canvas unavailable');

      rCtx.imageSmoothingEnabled = true;
      rCtx.imageSmoothingQuality = 'high';
      rCtx.translate(effectiveW / 2, effectiveH / 2);
      rCtx.rotate((rotationQuarter * Math.PI) / 2);
      rCtx.drawImage(img, -imgSize.w / 2, -imgSize.h / 2, imgSize.w, imgSize.h);

      let outCanvas: HTMLCanvasElement;
      let cw = effectiveW;
      let ch = effectiveH;

      // Preserve exact full rotated dimensions when unzoomed (avoids float rounding shaving 1px)
      if (userScale <= 1.001) {
        outCanvas = rotCanvas;
      } else {
        // Invert view transform to get exact visible crop in rotated photo space
        const halfStageW = stageSize.w / 2;
        const halfStageH = stageSize.h / 2;
        const left = Math.max(0, (-halfStageW - pan.x) / totalScale + effectiveW / 2);
        const top = Math.max(0, (-halfStageH - pan.y) / totalScale + effectiveH / 2);
        const right = Math.min(effectiveW, (halfStageW - pan.x) / totalScale + effectiveW / 2);
        const bottom = Math.min(effectiveH, (halfStageH - pan.y) / totalScale + effectiveH / 2);

        cw = Math.max(1, Math.round(right - left));
        ch = Math.max(1, Math.round(bottom - top));

        outCanvas = document.createElement('canvas');
        outCanvas.width = cw;
        outCanvas.height = ch;
        const oCtx = outCanvas.getContext('2d');
        if (!oCtx) throw new Error('Canvas unavailable');
        oCtx.imageSmoothingEnabled = true;
        oCtx.imageSmoothingQuality = 'high';
        oCtx.drawImage(rotCanvas, left, top, cw, ch, 0, 0, cw, ch);
      }

      const mime = hasAlpha ? 'image/png' : 'image/jpeg';
      const ext = hasAlpha ? 'png' : 'jpg';
      outCanvas.toBlob(
        async (blob) => {
          if (!blob) {
            setSaving(false);
            onToast('Save failed');
            return;
          }
          const base = currentFile.name.replace(/\.[^.]+$/, '');
          const res = await downloadBlob(blob, `${base}_edited.${ext}`);
          setSaving(false);
          if (!res.ok) {
            onToast(`Save failed: ${res.error ?? 'Storage error'}`);
            return;
          }
          setDirty(false);
          onToast(
            res.location
              ? `Saved to ${res.location}`
              : `Saved ${cw}×${ch} (${ext.toUpperCase()})`,
          );
          if (index < files.length - 1) {
            setIndex((i) => i + 1);
          }
        },
        mime,
        hasAlpha ? undefined : 0.95,
      );
    } catch (err) {
      setSaving(false);
      onToast(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#121212] flex flex-col select-none">
      {/* Top Bar (outside stage so it never overlaps the photo) */}
      <div className="shrink-0 z-20 flex items-center gap-3 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 bg-[#0D1016] border-b border-white/10">
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
        <p className="flex-1 truncate text-sm font-bold text-white">
          {currentFile?.name ?? 'Photo Editor'}
        </p>
        <span className="text-xs font-mono-tabular text-white/75 shrink-0">
          {index + 1} / {files.length}
        </span>
      </div>

      {/* Interactive Image Stage (unobstructed between header and toolbar) */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 relative overflow-hidden flex items-center justify-center bg-[#0B0F14] touch-none cursor-grab active:cursor-grabbing"
        onDoubleClick={resetView}
        onWheel={(e) => {
          zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2);
        }}
        onPointerDown={(e) => {
          if (saving) return;
          activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore pointer capture errors
          }
          if (activePointersRef.current.size === 2) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            pinchRef.current = { dist: Math.max(10, dist), scale: userScale };
            dragRef.current = null;
            return;
          }
          dragRef.current = {
            downX: e.clientX,
            downY: e.clientY,
            panX: pan.x,
            panY: pan.y,
          };
        }}
        onPointerMove={(e) => {
          if (activePointersRef.current.has(e.pointerId)) {
            activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }
          if (pinchRef.current && activePointersRef.current.size >= 2) {
            const pts = Array.from(activePointersRef.current.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const next = Math.max(1, Math.min(12, pinchRef.current.scale * (dist / pinchRef.current.dist)));
            setUserScale(next);
            setPan((p) => clampPan(p.x, p.y, next));
            setDirty(true);
            return;
          }
          const d = dragRef.current;
          if (!d || userScale <= 1.001) return;
          setPan(clampPan(d.panX + (e.clientX - d.downX), d.panY + (e.clientY - d.downY), userScale));
        }}
        onPointerUp={(e) => {
          activePointersRef.current.delete(e.pointerId);
          if (pinchRef.current && activePointersRef.current.size < 2) {
            pinchRef.current = null;
          }
          dragRef.current = null;
        }}
        onPointerCancel={(e) => {
          activePointersRef.current.delete(e.pointerId);
          if (activePointersRef.current.size < 2) {
            pinchRef.current = null;
          }
          dragRef.current = null;
        }}
      >
        {dataUrl && (
          <img
            ref={imgRef}
            src={dataUrl}
            alt={currentFile?.name ?? 'Photo'}
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
            }}
            style={{
              width: imgSize.w || 'auto',
              height: imgSize.h || 'auto',
              maxWidth: 'none',
              maxHeight: 'none',
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${totalScale}) rotate(${rotationQuarter * 90}deg)`,
              transformOrigin: 'center center',
            }}
            className="pointer-events-none"
          />
        )}
      </div>

      {/* Compact Bottom Toolbar (outside stage so it never covers the photo) */}
      <div className="shrink-0 z-20 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-[#0D1016] border-t border-white/10 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-center gap-2 max-w-[640px] w-full mx-auto">
          {/* Rotate & Zoom cluster */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => rotate(-1)}
              title="Rotate left 90°"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => zoomBy(0.8)}
              title="Zoom out"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="min-w-[44px] text-center text-[11px] font-mono-tabular font-semibold text-white/85">
              {userScale.toFixed(1)}×
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => zoomBy(1.25)}
              title="Zoom in"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => rotate(1)}
              title="Rotate right 90°"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          <div className="hidden sm:block w-px h-6 bg-white/15 mx-1" />

          {/* Navigation & Save cluster */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={index === 0 || saving}
              onClick={() => goTo(-1)}
              title="Previous photo"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={resetView}
              title="Reset"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={saveImage}
              title="Save edited photo"
              className="px-4 h-10 rounded-xl bg-[#0076D6] hover:bg-[#31A8FF] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              disabled={index >= files.length - 1 || saving}
              onClick={() => goTo(1)}
              title="Next photo"
              className="glass-btn w-10 h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
