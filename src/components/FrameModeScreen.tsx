import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ChevronLeft,
  SkipBack,
  SkipForward,
  Maximize2,
  Minimize2,
  Palette,
  RotateCw,
  MoreVertical,
  Play,
  Pause,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import {
  CustomColorCorrection,
  DisplayMode,
  PRESET_NAMES,
  VideoItem,
} from '../types';
import { gradeImageData } from '../engine/colorGrade';
import { renderSharpViewport } from '../engine/sharpViewport';
import {
  enterFullscreen,
  exitFullscreen,
  isDomFullscreen,
  setNativeFullscreen,
  subscribeFullscreenChange,
} from '../engine/fullscreen';
import {
  computeDisplayScale,
  downloadBlob,
  fmtClock,
  fmtPts,
  formatFpsLabel,
  frameIndexAt,
  frameSeekTime,
  maxManualFps,
  normalizeDeg,
  waitForFramePaint,
} from '../engine/playbackMath';
import { scoreFrameSharpness } from '../engine/sharpFrameScorer';
import { ControlsSheet, SheetTab } from './ControlsSheet';
import { ColorCorrectionPanel } from './ColorCorrectionPanel';
import { ThreeDotMenu } from './ThreeDotMenu';

interface FrameModeScreenProps {
  video: VideoItem;
  initialPositionSec: number;
  gradePreset: number;
  onPresetChange: (preset: number) => void;
  customColor: CustomColorCorrection | null;
  onCustomColorChange: (c: CustomColorCorrection) => void;
  onCustomColorReset: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onPrevVideo: () => void;
  onNextVideo: () => void;
  onSwitchToPlayer: (posSec: number) => void;
  onOpenTrim: (posSec: number) => void;
  onOpenExtractor: () => void;
  onOpenLibrary: () => void;
  onOpenNewVideo: () => void;
  onOpenCustomize: () => void;
  onResetSettings: () => void;
  onBack: (posSec: number) => void;
  controlEnabled: (key: string) => boolean;
  onToast: (msg: string) => void;
}

export const FrameModeScreen: React.FC<FrameModeScreenProps> = ({
  video,
  initialPositionSec,
  gradePreset,
  onPresetChange,
  customColor,
  onCustomColorChange,
  onCustomColorReset,
  hasPrev,
  hasNext,
  onPrevVideo,
  onNextVideo,
  onSwitchToPlayer,
  onOpenTrim,
  onOpenExtractor,
  onOpenLibrary,
  onOpenNewVideo,
  onOpenCustomize,
  onResetSettings,
  onBack,
  controlEnabled,
  onToast,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);
  const sharpCanvasRef = useRef<HTMLCanvasElement>(null);
  const rawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sharpVisible, setSharpVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const repeatTimerRef = useRef<number | null>(null);
  const autoPlayTimerRef = useRef<number | null>(null);
  const rotStartRef = useRef<{ touchAngle: number; startRot: number; downX: number; downY: number; dragging: boolean } | null>(null);
  const panDragRef = useRef<{ downX: number; downY: number; panX: number; panY: number; moved: boolean } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const stageLongPressRef = useRef<number | null>(null);
  const holdBoostRef = useRef(false);

  const sourceFps = video.fpsEstimate > 0 ? video.fpsEstimate : 30;
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [videoSize, setVideoSize] = useState({ w: video.width || 1280, h: video.height || 720 });
  const [containerSize, setContainerSize] = useState({ w: 1280, h: 720 });

  const totalFrames = Math.max(1, Math.round(duration * sourceFps));
  const [frameIndex, setFrameIndex] = useState(() =>
    Math.max(0, Math.min(totalFrames - 1, frameIndexAt(initialPositionSec, sourceFps))),
  );
  const frameIndexRef = useRef(frameIndex);
  frameIndexRef.current = frameIndex;

  const [autoPlaying, setAutoPlaying] = useState(false);
  const [holdBoost, setHoldBoost] = useState(false);
  const [manualFps, setManualFps] = useState(0); // 0 = AUTO
  const [displayMode, setDisplayMode] = useState<DisplayMode>(0);
  const [rot90, setRot90] = useState(0);
  const [fineRot, setFineRot] = useState(0);
  const [fineRotateMode, setFineRotateMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [gestureLocked, setGestureLocked] = useState(false);

  const [lookMenuOpen, setLookMenuOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<SheetTab>('Frame');
  const [fpsDialogOpen, setFpsDialogOpen] = useState(false);
  const [goToDialogOpen, setGoToDialogOpen] = useState(false);
  const [goToInput, setGoToInput] = useState('');
  const [infoDialogOpen, setInfoDialogOpen] = useState(false);

  const totalRot = normalizeDeg(rot90 + fineRot);
  const currentPtsSec = Math.min(duration, frameIndex / sourceFps);
  const effectiveFps = manualFps > 0 ? manualFps : sourceFps;

  // Container resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) setContainerSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset per-video state when switching videos via Prev / Next
  useEffect(() => {
    setAutoPlaying(false);
    holdBoostRef.current = false;
    setHoldBoost(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRot90(0);
    setFineRot(0);
    setSharpVisible(false);
    setDuration(video.durationSec || 0);
    setVideoSize({ w: video.width || 1280, h: video.height || 720 });
    if (rawCanvasRef.current) {
      rawCanvasRef.current.width = 0;
      rawCanvasRef.current.height = 0;
    }
    const dst = displayCanvasRef.current;
    if (dst) {
      const ctx = dst.getContext('2d');
      ctx?.clearRect(0, 0, dst.width, dst.height);
    }
  }, [video.id, video.durationSec, video.width, video.height]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (repeatTimerRef.current) window.clearInterval(repeatTimerRef.current);
      if (holdDelayRef.current) window.clearTimeout(holdDelayRef.current);
      if (stageLongPressRef.current) window.clearTimeout(stageLongPressRef.current);
      if (autoPlayTimerRef.current) window.clearTimeout(autoPlayTimerRef.current);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  // Paint graded frame from rawCanvas onto displayCanvas (full frame at 1x)
  const paintCurrentFrame = useCallback(() => {
    const raw = rawCanvasRef.current;
    const dst = displayCanvasRef.current;
    if (!raw || !dst || raw.width === 0 || raw.height === 0) return;

    if (dst.width !== raw.width || dst.height !== raw.height) {
      dst.width = raw.width;
      dst.height = raw.height;
    }

    const ctx = dst.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    // Fast path: skip 33MB getImageData/putImageData copy on 4K frames when Original look is active
    if (!customColor && gradePreset <= 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(raw, 0, 0);
      return;
    }

    const rCtx = raw.getContext('2d', { willReadFrequently: true });
    if (!rCtx) return;
    const img = rCtx.getImageData(0, 0, raw.width, raw.height);
    const graded = gradeImageData(img, gradePreset, customColor, 1, true);
    ctx.putImageData(graded, 0, 0);
  }, [customColor, gradePreset]);

  // Capture video frame to rawCanvas
  const captureFrame = useCallback(() => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) return;
    if (!rawCanvasRef.current) {
      rawCanvasRef.current = document.createElement('canvas');
    }
    const raw = rawCanvasRef.current;
    if (raw.width !== vid.videoWidth || raw.height !== vid.videoHeight) {
      raw.width = vid.videoWidth;
      raw.height = vid.videoHeight;
    }
    const rCtx = raw.getContext('2d', { willReadFrequently: true });
    if (!rCtx) return;
    rCtx.imageSmoothingEnabled = true;
    rCtx.imageSmoothingQuality = 'high';
    rCtx.drawImage(vid, 0, 0, raw.width, raw.height);
    setSharpVisible(false);
    paintCurrentFrame();
  }, [paintCurrentFrame]);
  const captureFrameRef = useRef(captureFrame);
  captureFrameRef.current = captureFrame;

  // Re-grade immediately when look preset or custom color changes
  useEffect(() => {
    if (rawCanvasRef.current) {
      setSharpVisible(false);
      paintCurrentFrame();
    }
  }, [gradePreset, customColor, paintCurrentFrame]);

  // Settled viewport-exact Catmull-Rom bicubic sharp crop when zoomed
  useEffect(() => {
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    setSharpVisible(false);
    if (zoom <= 1.01 || autoPlaying || holdBoost) return;

    settleTimerRef.current = window.setTimeout(() => {
      const raw = rawCanvasRef.current;
      const sharp = sharpCanvasRef.current;
      if (!raw || !sharp || raw.width <= 0 || raw.height <= 0) return;
      const base = computeDisplayScale(
        containerSize.w,
        containerSize.h,
        videoSize.w,
        videoSize.h,
        totalRot,
        displayMode,
      );
      const ok = renderSharpViewport({
        source: raw,
        srcW: raw.width,
        srcH: raw.height,
        targetCanvas: sharp,
        viewW: containerSize.w,
        viewH: containerSize.h,
        baseScale: base,
        zoom,
        panX: pan.x,
        panY: pan.y,
        rotDeg: totalRot,
        gradePreset,
        customColor,
      });
      if (ok) setSharpVisible(true);
    }, 120);

    return () => {
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    };
  }, [
    zoom,
    pan.x,
    pan.y,
    totalRot,
    displayMode,
    containerSize.w,
    containerSize.h,
    videoSize.w,
    videoSize.h,
    gradePreset,
    customColor,
    frameIndex,
    autoPlaying,
    holdBoost,
  ]);

  // Seek hidden video element to exact frame index
  const goToFrame = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(totalFrames - 1, idx));
      setFrameIndex(clamped);
      const vid = videoRef.current;
      if (!vid || duration <= 0) return;
      const targetTime = frameSeekTime(clamped, sourceFps, duration);
      if (Math.abs(vid.currentTime - targetTime) < 0.001) {
        captureFrame();
      } else {
        vid.currentTime = targetTime;
      }
    },
    [totalFrames, duration, sourceFps, captureFrame],
  );

  // Manual step never toggles Play/Pause state (FINAL_UI_UX_LOCK §4)
  const manualStep = useCallback(
    (delta: number) => {
      goToFrame(frameIndexRef.current + delta);
    },
    [goToFrame],
  );

  // Auto-play + long-press 2x engine:
  // - Normal Play (autoPlaying): ALWAYS deterministic frame-by-frame stepping (no vid.play())
  //   so every single frame (F N -> F N+1 -> F N+2...) is decoded, drawn, and never skipped
  // - Long-press holdBoost on stage: temporary smooth 2.0x YouTube-style preview stream;
  //   releasing stops on the exact decoded frame (or resumes frame-by-frame if autoPlaying)
  useEffect(() => {
    const active = autoPlaying || holdBoost;
    if (!active) {
      if (autoPlayTimerRef.current) window.clearTimeout(autoPlayTimerRef.current);
      return;
    }

    const vid = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;
    if (!vid) return;

    let cancelled = false;

    if (holdBoost) {
      const startSec = frameSeekTime(
        frameIndexRef.current,
        sourceFps,
        duration || vid.duration || 0,
      );
      if (Math.abs(vid.currentTime - startSec) > 0.02) {
        vid.currentTime = startSec;
      }

      try {
        vid.playbackRate = 2.0;
      } catch {
        vid.playbackRate = 2.0;
      }

      let rvfcId: number | null = null;
      let rafId: number | null = null;
      let lastCapturedMediaTime = -1;

      const onFrame = (mediaSec: number) => {
        if (cancelled) return;
        if (mediaSec !== lastCapturedMediaTime && vid.readyState >= 2) {
          lastCapturedMediaTime = mediaSec;
          captureFrameRef.current();
          const estIdx = Math.max(
            0,
            Math.min(totalFrames - 1, Math.round(mediaSec * sourceFps)),
          );
          setFrameIndex(estIdx);
        }
        if (vid.ended || vid.currentTime >= (duration || vid.duration || 0) - 0.01) {
          setAutoPlaying(false);
          holdBoostRef.current = false;
          setHoldBoost(false);
          return;
        }
        scheduleNext();
      };

      const scheduleNext = () => {
        if (cancelled) return;
        if (typeof vid.requestVideoFrameCallback === 'function') {
          rvfcId = vid.requestVideoFrameCallback((_now, meta) => {
            onFrame(meta.mediaTime);
          });
        } else {
          rafId = window.requestAnimationFrame(() => {
            onFrame(vid.currentTime);
          });
        }
      };

      vid.play().then(scheduleNext).catch(() => {});

      return () => {
        cancelled = true;
        if (rvfcId !== null && typeof vid.cancelVideoFrameCallback === 'function') {
          vid.cancelVideoFrameCallback(rvfcId);
        }
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        vid.pause();
        if (vid.readyState >= 2) {
          captureFrameRef.current();
          setFrameIndex(
            Math.min(totalFrames - 1, frameIndexAt(vid.currentTime, sourceFps)),
          );
        }
      };
    }

    // Strict frame-by-frame step loop for ALL Frame Mode Play rates (AUTO & manual FPS)
    vid.pause();
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, effectiveFps)));

    const seekAndCapture = (targetIdx: number) =>
      new Promise<void>((resolve) => {
        if (duration <= 0) {
          resolve();
          return;
        }
        const targetTime = frameSeekTime(targetIdx, sourceFps, duration);
        setFrameIndex(targetIdx);
        if (Math.abs(vid.currentTime - targetTime) < 0.001) {
          captureFrameRef.current();
          resolve();
          return;
        }
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          vid.removeEventListener('seeked', done);
          // Let the frame reach the screen before the next seek starts
          void waitForFramePaint().then(resolve);
        };
        vid.addEventListener('seeked', done);
        vid.currentTime = targetTime;
        window.setTimeout(done, 450);
      });

    const tick = async () => {
      if (cancelled) return;
      const start = performance.now();
      const next = frameIndexRef.current + 1;
      if (next >= totalFrames) {
        setAutoPlaying(false);
        return;
      }
      await seekAndCapture(next);
      if (cancelled) return;
      const elapsed = performance.now() - start;
      autoPlayTimerRef.current = window.setTimeout(tick, Math.max(4, intervalMs - elapsed));
    };

    autoPlayTimerRef.current = window.setTimeout(tick, intervalMs);
    return () => {
      cancelled = true;
      if (autoPlayTimerRef.current) window.clearTimeout(autoPlayTimerRef.current);
    };
  }, [autoPlaying, holdBoost, effectiveFps, sourceFps, totalFrames, duration]);

  const holdDelayRef = useRef<number | null>(null);

  // Long-press repeat on -1 / +1 buttons
  const startRepeat = (delta: -1 | 1) => {
    manualStep(delta);
    if (holdDelayRef.current) window.clearTimeout(holdDelayRef.current);
    if (repeatTimerRef.current) window.clearInterval(repeatTimerRef.current);
    const delay = Math.max(40, Math.round(1000 / Math.max(1, effectiveFps)));
    holdDelayRef.current = window.setTimeout(() => {
      repeatTimerRef.current = window.setInterval(() => {
        manualStep(delta);
      }, delay);
    }, 320);
  };

  const stopRepeat = () => {
    if (holdDelayRef.current) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (repeatTimerRef.current) {
      window.clearInterval(repeatTimerRef.current);
      repeatTimerRef.current = null;
    }
  };

  // Auto-hide controls after 30s inactivity (FINAL_UI_UX_LOCK §4)
  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (sheetOpen || menuOpen || lookMenuOpen || colorPanelOpen || fineRotateMode || fpsDialogOpen || goToDialogOpen || infoDialogOpen) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 30000);
  }, [sheetOpen, menuOpen, lookMenuOpen, colorPanelOpen, fineRotateMode, fpsDialogOpen, goToDialogOpen, infoDialogOpen]);

  useEffect(() => {
    if (controlsVisible) scheduleHide();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [controlsVisible, scheduleHide]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (fineRotateMode) setFineRot((r) => r - 1);
        else manualStep(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (fineRotateMode) setFineRot((r) => r + 1);
        else manualStep(1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoPlaying((p) => !p);
      } else if (e.key === 'PageDown' && hasNext) {
        onNextVideo();
      } else if (e.key === 'PageUp' && hasPrev) {
        onPrevVideo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fineRotateMode, manualStep, hasNext, hasPrev, onNextVideo, onPrevVideo]);

  const clampPan = useCallback(
    (px: number, py: number, z: number, rotDeg: number, dm: DisplayMode) => {
      const base = computeDisplayScale(containerSize.w, containerSize.h, videoSize.w, videoSize.h, rotDeg, dm);
      const s = base * z;
      const rad = (rotDeg * Math.PI) / 180;
      const ac = Math.abs(Math.cos(rad));
      const as = Math.abs(Math.sin(rad));
      const rw = ac * videoSize.w * s + as * videoSize.h * s;
      const rh = as * videoSize.w * s + ac * videoSize.h * s;
      const maxX = Math.max(0, (rw - containerSize.w) / 2);
      const maxY = Math.max(0, (rh - containerSize.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, px)),
        y: Math.max(-maxY, Math.min(maxY, py)),
      };
    },
    [containerSize, videoSize],
  );

  // Save source-decoded PNG (with active ColorGrade look baked in)
  const saveCurrentFrame = useCallback(() => {
    const raw = rawCanvasRef.current;
    if (!raw || raw.width === 0) {
      onToast('No frame decoded yet');
      return;
    }
    const out = document.createElement('canvas');
    const rad = (totalRot * Math.PI) / 180;
    const ac = Math.abs(Math.cos(rad));
    const as = Math.abs(Math.sin(rad));
    out.width = Math.max(1, Math.ceil(raw.width * ac + raw.height * as));
    out.height = Math.max(1, Math.ceil(raw.width * as + raw.height * ac));
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(raw, -raw.width / 2, -raw.height / 2, raw.width, raw.height);
    ctx.restore();

    if (customColor || gradePreset > 0) {
      const img = ctx.getImageData(0, 0, out.width, out.height);
      const graded = gradeImageData(img, gradePreset, customColor, 1, true);
      ctx.putImageData(graded, 0, 0);
    }

    out.toBlob(async (blob) => {
      if (!blob) {
        onToast('Save failed');
        return;
      }
      const base = video.name.replace(/\.[^.]+$/, '');
      const res = await downloadBlob(blob, `${base}_F${String(frameIndex + 1).padStart(5, '0')}.png`);
      if (!res.ok) {
        onToast(`Save failed: ${res.error ?? 'Storage error'}`);
        return;
      }
      onToast(
        res.location
          ? `Saved to ${res.location}`
          : `Saved Frame ${frameIndex + 1} (${out.width}×${out.height} PNG)`,
      );
    }, 'image/png');
  }, [totalRot, customColor, gradePreset, video.name, frameIndex, onToast]);

  const findSharperNearby = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth <= 0) return;
    setAutoPlaying(false);
    onToast('Checking nearby source frames…');

    const center = frameIndexRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let bestIdx = center;
    let bestScore = -1;

    const seekTo = (t: number) =>
      new Promise<void>((resolve) => {
        const clamped = Math.max(0, Math.min(duration, t));
        const onSeeked = () => {
          vid.removeEventListener('seeked', onSeeked);
          resolve();
        };
        vid.addEventListener('seeked', onSeeked);
        vid.currentTime = clamped;
        window.setTimeout(() => {
          vid.removeEventListener('seeked', onSeeked);
          resolve();
        }, 450);
      });

    for (let n = 0; n < 9; n++) {
      const targetIdx = Math.max(0, Math.min(totalFrames - 1, center + (n - 4) * 4));
      await seekTo(frameSeekTime(targetIdx, sourceFps, duration));
      await waitForFramePaint();
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const s = scoreFrameSharpness(canvas);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = targetIdx;
      }
    }

    goToFrame(bestIdx);
    onToast(`Sharper candidate at Frame ${bestIdx + 1} (edge-score estimate)`);
  }, [duration, totalFrames, sourceFps, goToFrame, onToast]);

  const fullscreenRef = useRef(false);
  const domFsActiveRef = useRef(false);

  useEffect(() => {
    fullscreenRef.current = fullscreen;
  }, [fullscreen]);

  const toggleFullscreen = useCallback(() => {
    if (!fullscreenRef.current) {
      setFullscreen(true);
      setControlsVisible(false);
      onToast('Fullscreen ON — tap screen for controls');
      void enterFullscreen(containerRef.current).then(() => {
        domFsActiveRef.current = isDomFullscreen();
      });
    } else {
      domFsActiveRef.current = false;
      setFullscreen(false);
      setControlsVisible(true);
      void exitFullscreen();
    }
  }, [onToast]);

  useEffect(() => {
    const unsub = subscribeFullscreenChange((domFs) => {
      if (domFs) {
        domFsActiveRef.current = true;
        setFullscreen(true);
      } else if (domFsActiveRef.current) {
        domFsActiveRef.current = false;
        setNativeFullscreen(false);
        setFullscreen(false);
        setControlsVisible(true);
      }
    });
    return () => {
      unsub();
      if (fullscreenRef.current || isDomFullscreen()) {
        void exitFullscreen();
      }
    };
  }, []);

  const resetFrameToOriginal = () => {
    onPresetChange(0);
    onCustomColorReset();
    setDisplayMode(0);
    setRot90(0);
    setFineRot(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setManualFps(0);
    setGestureLocked(false);
    onToast('Frame reset to Original');
  };

  // Stage pointer handlers (supports pan + two-finger pinch-to-zoom + long-press 2x + double-tap step)
  const handleStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setLookMenuOpen(false);
    setMenuOpen(false);
    if (gestureLocked) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    if (activePointersRef.current.size === 2) {
      if (stageLongPressRef.current) {
        window.clearTimeout(stageLongPressRef.current);
        stageLongPressRef.current = null;
      }
      holdBoostRef.current = false;
      setHoldBoost(false);
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { dist: Math.max(10, dist), zoom };
      panDragRef.current = null;
      return;
    }

    panDragRef.current = {
      downX: e.clientX,
      downY: e.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };

    // Long-press anywhere on stage = YouTube-style 2.0x speed playback while held
    if (stageLongPressRef.current) window.clearTimeout(stageLongPressRef.current);
    stageLongPressRef.current = window.setTimeout(() => {
      stageLongPressRef.current = null;
      holdBoostRef.current = true;
      setHoldBoost(true);
    }, 320);
  };

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (gestureLocked) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchRef.current && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextZ = Math.max(1, Math.min(12, pinchRef.current.zoom * (dist / pinchRef.current.dist)));
      setZoom(nextZ);
      setPan((p) => clampPan(p.x, p.y, nextZ, totalRot, displayMode));
      return;
    }

    const d = panDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.downX;
    const dy = e.clientY - d.downY;
    if (Math.abs(dx) > 14 || Math.abs(dy) > 14) {
      d.moved = true;
      if (stageLongPressRef.current) {
        window.clearTimeout(stageLongPressRef.current);
        stageLongPressRef.current = null;
      }
      if (holdBoostRef.current) {
        holdBoostRef.current = false;
        setHoldBoost(false);
      }
    }
    if (zoom <= 1.01) return;
    setPan(clampPan(d.panX + dx, d.panY + dy, zoom, totalRot, displayMode));
  };

  const handleStageUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (stageLongPressRef.current) {
      window.clearTimeout(stageLongPressRef.current);
      stageLongPressRef.current = null;
    }
    if (pinchRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
      }
      return;
    }
    if (holdBoostRef.current || holdBoost) {
      holdBoostRef.current = false;
      setHoldBoost(false);
      panDragRef.current = null;
      return;
    }

    const d = panDragRef.current;
    panDragRef.current = null;
    if (d && d.moved) return;

    const now = Date.now();
    const rect = containerRef.current?.getBoundingClientRect();
    const relX = rect ? e.clientX - rect.left : e.clientX;
    const width = rect?.width || containerSize.w;

    if (
      !gestureLocked &&
      lastTapRef.current &&
      now - lastTapRef.current.time < 280 &&
      Math.abs(relX - lastTapRef.current.x) < 80
    ) {
      lastTapRef.current = null;
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      manualStep(relX < width / 2 ? -1 : 1);
      scheduleHide();
      return;
    }

    lastTapRef.current = { time: now, x: relX };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      if (lastTapRef.current && Date.now() - lastTapRef.current.time >= 260) {
        setControlsVisible((v) => !v);
        lastTapRef.current = null;
      }
    }, 280);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (gestureLocked) return;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZ = Math.max(1, Math.min(12, zoom * factor));
    setZoom(nextZ);
    setPan((p) => clampPan(p.x, p.y, nextZ, totalRot, displayMode));
  };

  // Fine Rotate 360 drag handlers
  const handleRotateDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    rotStartRef.current = {
      touchAngle: angle,
      startRot: totalRot,
      downX: e.clientX,
      downY: e.clientY,
      dragging: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleRotateMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = rotStartRef.current;
    if (!st) return;
    if (!st.dragging) {
      const dx = e.clientX - st.downX;
      const dy = e.clientY - st.downY;
      if (dx * dx + dy * dy > 36) st.dragging = true;
    }
    if (!st.dragging) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = (Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI;
    let delta = angle - st.touchAngle;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    setFineRot(normalizeDeg(st.startRot + delta) - rot90);
  };

  const handleRotateUp = () => {
    const st = rotStartRef.current;
    rotStartRef.current = null;
    if (st && !st.dragging) setControlsVisible((v) => !v);
  };

  const baseScale = computeDisplayScale(
    containerSize.w,
    containerSize.h,
    videoSize.w,
    videoSize.h,
    totalRot,
    displayMode,
  );
  const effectiveScale = baseScale * zoom;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className="relative w-full h-dvh bg-[#0B0F14] overflow-hidden select-none"
    >
      {/* Hidden source video decoder */}
      <video
        ref={videoRef}
        key={video.id}
        src={video.url}
        muted
        playsInline
        preload="auto"
        className="hidden"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDuration(v.duration || 0);
          setVideoSize({ w: v.videoWidth || 1280, h: v.videoHeight || 720 });
          const targetIdx = Math.max(
            0,
            Math.min(
              Math.max(0, Math.round((v.duration || 0) * sourceFps) - 1),
              frameIndexAt(initialPositionSec, sourceFps),
            ),
          );
          setFrameIndex(targetIdx);
          const targetTime = frameSeekTime(targetIdx, sourceFps, v.duration || 0);
          if (Math.abs(v.currentTime - targetTime) < 0.001) {
            if (v.readyState >= 2) captureFrame();
          } else {
            v.currentTime = targetTime;
          }
        }}
        onLoadedData={() => {
          // Ensures Frame 0 renders immediately when opening at 0:00 (where onSeeked doesn't fire)
          if (!rawCanvasRef.current || rawCanvasRef.current.width === 0) {
            captureFrame();
          }
        }}
        onSeeked={() => {
          void waitForFramePaint().then(() => captureFrameRef.current());
        }}
      />

      {/* Display canvas */}
      <div
        className="absolute inset-0 flex items-center justify-center touch-none cursor-pointer"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleStageDown}
        onPointerMove={handleStageMove}
        onPointerUp={handleStageUp}
        onPointerCancel={handleStageUp}
      >
        <canvas
          ref={displayCanvasRef}
          style={{
            width: videoSize.w,
            height: videoSize.h,
            maxWidth: 'none',
            maxHeight: 'none',
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${effectiveScale}) rotate(${totalRot}deg)`,
            transformOrigin: 'center center',
            opacity: sharpVisible ? 0 : 1,
          }}
          className="pointer-events-none"
        />
        <canvas
          ref={sharpCanvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: sharpVisible ? 1 : 0,
          }}
          className="pointer-events-none"
        />
      </div>

      {/* Fine Rotate 360 Overlay */}
      {fineRotateMode && (
        <div
          className="absolute inset-0 z-20 touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={handleRotateDown}
          onPointerMove={handleRotateMove}
          onPointerUp={handleRotateUp}
          onPointerCancel={handleRotateUp}
        >
          <div className="absolute bottom-32 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-[#020810]/85 border border-[#00E5C8]/40 text-sm font-mono-tabular font-semibold text-[#00E5C8] pointer-events-none">
            {totalRot.toFixed(1)}°
          </div>
        </div>
      )}

      {holdBoost && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-[#020810]/85 border border-[#00E5C8]/50 text-[#00E5C8] text-xs font-semibold pointer-events-none">
          2.0× Speed ▶▶
        </div>
      )}

      {/* Top Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-30 flex items-center gap-1 sm:gap-2 px-2 sm:px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 bg-gradient-to-b from-black/75 to-transparent transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {controlEnabled('top_back') && (
          <button
            type="button"
            onClick={() => onBack(currentPtsSec)}
            aria-label="Back"
            className="glass-btn w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}
        {controlEnabled('frame_prev') && (
          <button
            type="button"
            disabled={!hasPrev}
            onClick={onPrevVideo}
            title="Previous video"
            className="glass-btn w-7 h-8 sm:w-9 sm:h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-35 cursor-pointer shrink-0"
          >
            <SkipBack className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        )}
        {controlEnabled('frame_next') && (
          <button
            type="button"
            disabled={!hasNext}
            onClick={onNextVideo}
            title="Next video"
            className="glass-btn w-7 h-8 sm:w-9 sm:h-10 rounded-xl flex items-center justify-center text-white disabled:opacity-35 cursor-pointer shrink-0"
          >
            <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        )}

        <p className="flex-1 min-w-0 truncate text-[12px] sm:text-[13px] font-semibold text-white drop-shadow px-0.5 sm:px-1">
          {video.name}
        </p>

        <div className="relative glass-pill rounded-[16px] sm:rounded-[20px] p-0.5 sm:p-1 flex items-center gap-0.5 sm:gap-1 shrink-0">
          {controlEnabled('frame_fullscreen') && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen"
              className="w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Maximize2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setLookMenuOpen((v) => !v);
            }}
            title="Quality look"
            className={`w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl flex items-center justify-center cursor-pointer ${
              customColor || gradePreset > 0
                ? 'bg-[#00E5C8]/25 text-[#00E5C8]'
                : 'hover:bg-white/15 text-white'
            }`}
          >
            <Palette className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          {controlEnabled('frame_rotate') && (
            <button
              type="button"
              onClick={() => setRot90((r) => (r + 90) % 360)}
              title="Rotate 90°"
              className="w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}
          {controlEnabled('frame_fine360') && (
            <button
              type="button"
              onClick={() => {
                setFineRotateMode((m) => {
                  const next = !m;
                  onToast(next ? 'Fine Rotate ON — drag to rotate, ← → for 1°' : 'Fine Rotate OFF');
                  return next;
                });
              }}
              title="Fine rotate 360"
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl flex items-center justify-center text-[10px] sm:text-[11px] font-mono-tabular font-bold cursor-pointer ${
                fineRotateMode ? 'bg-[#00E5C8] text-[#0B1220]' : 'hover:bg-white/15 text-white'
              }`}
            >
              360
            </button>
          )}
          {controlEnabled('top_menu') && (
            <button
              type="button"
              onClick={() => {
                setLookMenuOpen(false);
                setMenuOpen((v) => !v);
              }}
              title="Menu"
              className="w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}

          <ThreeDotMenu
            open={menuOpen}
            mode="frame"
            onClose={() => setMenuOpen(false)}
            displayMode={displayMode}
            onDisplayModeChange={(m) => {
              setDisplayMode(m);
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            rotDeg={totalRot}
            onRotate90={() => setRot90((r) => (r + 90) % 360)}
            fineRotateMode={fineRotateMode}
            onToggleFineRotate={() => {
              setFineRotateMode((m) => {
                const next = !m;
                onToast(next ? 'Fine Rotate ON — drag to rotate, ← → for 1°' : 'Fine Rotate OFF');
                return next;
              });
            }}
            onToggleFullscreen={toggleFullscreen}
            onResetZoom={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setRot90(0);
              setFineRot(0);
            }}
            onCleanView={() => setControlsVisible(false)}
            gestureLocked={gestureLocked}
            onToggleGestureLock={() => setGestureLocked((l) => !l)}
            onSaveShotOrFrame={saveCurrentFrame}
            onSwitchMode={() => onSwitchToPlayer(currentPtsSec)}
            onFindSharper={findSharperNearby}
            onOpenTrim={() => onOpenTrim(currentPtsSec)}
            onOpenExtractor={onOpenExtractor}
            onOpenLibrary={onOpenLibrary}
            onOpenNewVideo={onOpenNewVideo}
            onOpenControlsSheet={() => {
              setSheetTab('Frame');
              setSheetOpen(true);
            }}
            onOpenCustomize={onOpenCustomize}
            onResetAll={resetFrameToOriginal}
            onResetSettings={() => {
              onResetSettings();
              resetFrameToOriginal();
            }}
            onShowGoToFrame={() => {
              setGoToInput(String(frameIndex + 1));
              setGoToDialogOpen(true);
            }}
            onShowFrameInfo={() => setInfoDialogOpen(true)}
            onShowFpsDialog={() => setFpsDialogOpen(true)}
            controlEnabled={controlEnabled}
          />

          {lookMenuOpen && (
            <div className="absolute top-12 right-0 z-40 w-44 rounded-xl bg-[#12171F]/95 border border-white/15 shadow-2xl p-1.5 space-y-0.5 backdrop-blur-md">
              {PRESET_NAMES.map((name, idx) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    onPresetChange(idx);
                    setLookMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                    idx === gradePreset && !customColor
                      ? 'bg-[#00E5C8]/20 text-[#00E5C8] font-semibold'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  {name}
                </button>
              ))}
              <div className="h-px bg-white/10 my-1" />
              <button
                type="button"
                onClick={() => {
                  setLookMenuOpen(false);
                  setColorPanelOpen(true);
                }}
                className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-white/90 hover:bg-white/10 cursor-pointer"
              >
                Color Correction…
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Panel */}
      <div
        className={`absolute bottom-0 inset-x-0 z-30 px-2 sm:px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-3 bg-gradient-to-t from-black/85 to-transparent flex flex-col gap-1.5 sm:gap-2 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Info line */}
        <p className="text-[10.5px] sm:text-[11px] font-mono-tabular font-semibold text-[#00E5C8] drop-shadow px-0.5 truncate">
          F {frameIndex + 1} / {totalFrames} · {fmtPts(currentPtsSec)} / {fmtClock(duration)} ·{' '}
          {manualFps > 0 ? `${manualFps} fps` : formatFpsLabel(sourceFps, video.fpsEstimated, video.fpsIsVfr)} · {videoSize.w}×{videoSize.h}
        </p>

        {/* Frame seek bar */}
        <input
          type="range"
          min={0}
          max={Math.max(1, totalFrames - 1)}
          step={1}
          value={frameIndex}
          onChange={(e) => {
            goToFrame(parseInt(e.target.value, 10));
            scheduleHide();
          }}
          className="tn-seek w-full"
          style={{ ['--seek-color' as string]: '#00E5C8' }}
        />

        {/* Pills row — stays on one single consistent row on mobile & desktop */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 flex-nowrap">
          {/* Nav pill: -10 -1 ▶ +1 +10 */}
          <div className="glass-pill rounded-[16px] sm:rounded-[20px] p-0.5 sm:p-1 flex items-center gap-0.5 shrink-0">
            {controlEnabled('frame_nav') && (
              <button
                type="button"
                onClick={() => manualStep(-10)}
                className="w-8 h-8 sm:w-11 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 text-[11px] sm:text-[12px] font-mono-tabular font-semibold text-white cursor-pointer"
              >
                -10
              </button>
            )}
            {controlEnabled('frame_nav') && (
              <button
                type="button"
                onPointerDown={() => startRepeat(-1)}
                onPointerUp={stopRepeat}
                onPointerLeave={stopRepeat}
                onPointerCancel={stopRepeat}
                className="w-7 h-8 sm:w-10 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 text-[11px] sm:text-[12px] font-mono-tabular font-semibold text-white cursor-pointer"
              >
                -1
              </button>
            )}
            {controlEnabled('frame_play') && (
              <button
                type="button"
                onClick={() => setAutoPlaying((p) => !p)}
                className="w-8 h-8 sm:w-10 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                {autoPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
              </button>
            )}
            {controlEnabled('frame_nav') && (
              <button
                type="button"
                onPointerDown={() => startRepeat(1)}
                onPointerUp={stopRepeat}
                onPointerLeave={stopRepeat}
                onPointerCancel={stopRepeat}
                className="w-7 h-8 sm:w-10 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 text-[11px] sm:text-[12px] font-mono-tabular font-semibold text-white cursor-pointer"
              >
                +1
              </button>
            )}
            {controlEnabled('frame_nav') && (
              <button
                type="button"
                onClick={() => manualStep(10)}
                className="w-8 h-8 sm:w-11 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 text-[11px] sm:text-[12px] font-mono-tabular font-semibold text-white cursor-pointer"
              >
                +10
              </button>
            )}
          </div>

          {/* Actions pill: FPS | SAVE | − | ＋ */}
          <div className="glass-pill rounded-[16px] sm:rounded-[20px] p-0.5 sm:p-1 flex items-center gap-0.5 shrink-0">
            {controlEnabled('frame_fps') && (
              <button
                type="button"
                onClick={() => setFpsDialogOpen(true)}
                className="px-1.5 sm:px-2.5 h-8 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 text-[10px] sm:text-[11px] font-mono-tabular font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                {manualFps > 0 ? `${manualFps} FPS` : 'FPS'}
              </button>
            )}
            {controlEnabled('frame_save') && (
              <button
                type="button"
                onClick={saveCurrentFrame}
                className="px-2 sm:px-2.5 h-8 sm:h-9 rounded-lg sm:rounded-xl bg-[#00E5C8]/20 hover:bg-[#00E5C8]/30 text-[10px] sm:text-[11px] font-semibold text-[#00E5C8] cursor-pointer whitespace-nowrap"
              >
                SAVE
              </button>
            )}
            {controlEnabled('frame_zoom') && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const nz = Math.max(1, zoom / 1.25);
                    setZoom(nz);
                    setPan((p) => clampPan(p.x, p.y, nz, totalRot, displayMode));
                  }}
                  className="w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nz = Math.min(12, zoom * 1.25);
                    setZoom(nz);
                    setPan((p) => clampPan(p.x, p.y, nz, totalRot, displayMode));
                  }}
                  className="w-7 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Non-modal Color Correction Panel */}
      {colorPanelOpen && (
        <ColorCorrectionPanel
          floating
          custom={customColor}
          onChange={onCustomColorChange}
          onReset={onCustomColorReset}
          onClose={() => setColorPanelOpen(false)}
        />
      )}

      {/* FPS Settings Modal */}
      {fpsDialogOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setFpsDialogOpen(false)}
        >
          <div
            className="w-full max-w-[340px] rounded-2xl bg-[#12171F] border border-white/15 p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Frame Playback FPS</h3>
              <button onClick={() => setFpsDialogOpen(false)} className="text-white/60 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setManualFps(0);
                setFpsDialogOpen(false);
              }}
              className={`w-full py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                manualFps === 0 ? 'bg-[#00E5C8] text-[#0B1220]' : 'glass-btn text-white'
              }`}
            >
              AUTO ({sourceFps.toFixed(1)} fps)
            </button>
            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 5, 10, 15, 24, 30, maxManualFps(sourceFps)]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setManualFps(f);
                      setFpsDialogOpen(false);
                    }}
                    className={`py-2 rounded-xl text-xs font-mono-tabular font-semibold cursor-pointer ${
                      manualFps === f ? 'bg-[#00E5C8] text-[#0B1220]' : 'glass-btn text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Go To Frame Modal */}
      {goToDialogOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setGoToDialogOpen(false)}
        >
          <form
            className="w-full max-w-[320px] rounded-2xl bg-[#12171F] border border-white/15 p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseInt(goToInput, 10);
              if (!Number.isNaN(n)) goToFrame(n - 1);
              setGoToDialogOpen(false);
            }}
          >
            <h3 className="text-sm font-bold text-white">Go To Frame (1 – {totalFrames})</h3>
            <input
              type="number"
              min={1}
              max={totalFrames}
              autoFocus
              value={goToInput}
              onChange={(e) => setGoToInput(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white font-mono-tabular text-sm outline-none focus:border-[#00E5C8]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGoToDialogOpen(false)}
                className="glass-btn px-3 py-1.5 rounded-lg text-xs text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#00E5C8] text-[#0B1220] cursor-pointer"
              >
                Jump
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Frame Info Modal */}
      {infoDialogOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setInfoDialogOpen(false)}
        >
          <div
            className="w-full max-w-[340px] rounded-2xl bg-[#12171F] border border-white/15 p-4 space-y-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-bold text-white">Frame Info</h3>
              <button onClick={() => setInfoDialogOpen(false)} className="text-white/60 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-white/80 font-mono-tabular">File: {video.name}</p>
            <p className="text-white/80 font-mono-tabular">Frame: {frameIndex + 1} / {totalFrames}</p>
            <p className="text-white/80 font-mono-tabular">Timestamp: {fmtPts(currentPtsSec)}</p>
            <p className="text-white/80 font-mono-tabular">Duration: {fmtClock(duration)}</p>
            <p className="text-white/80 font-mono-tabular">Resolution: {videoSize.w}×{videoSize.h}</p>
            <p className="text-white/80 font-mono-tabular">
              FPS: {sourceFps.toFixed(2)}{video.fpsIsVfr ? ' (VFR est.)' : video.fpsEstimated ? ' (est.)' : ''} (Playback: {effectiveFps.toFixed(1)})
            </p>
            <p className="text-white/80 font-mono-tabular">Rotation: {totalRot.toFixed(1)}°</p>
            <p className="text-white/80 font-mono-tabular">Zoom: {zoom.toFixed(2)}×</p>
          </div>
        </div>
      )}

      {/* 5-Tab Bottom Controls Sheet */}
      <ControlsSheet
        open={sheetOpen}
        mode="frame"
        tab={sheetTab}
        onTabChange={setSheetTab}
        onClose={() => setSheetOpen(false)}
        speedIndex={5}
        onSpeedChange={() => {}}
        abStart={null}
        abEnd={null}
        abEnabled={false}
        onSetA={() => {}}
        onSetB={() => {}}
        onClearAB={() => {}}
        autoNextEnabled={false}
        onToggleAutoNext={() => {}}
        seekStepSec={5}
        onSeekStepChange={() => {}}
        displayMode={displayMode}
        onDisplayModeChange={(m) => {
          setDisplayMode(m);
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }}
        zoom={zoom}
        onZoomChange={(z) => {
          setZoom(z);
          setPan((p) => clampPan(p.x, p.y, z, totalRot, displayMode));
        }}
        onResetZoom={() => {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }}
        onRotate90={(delta) => setRot90((r) => normalizeDeg(r + delta))}
        fineRotateMode={fineRotateMode}
        onToggleFineRotate={() => setFineRotateMode((v) => !v)}
        onToggleFullscreen={toggleFullscreen}
        gradePreset={gradePreset}
        onPresetChange={onPresetChange}
        customColor={customColor}
        onCustomColorChange={onCustomColorChange}
        onCustomColorReset={onCustomColorReset}
        gestureLocked={gestureLocked}
        onToggleGestureLock={() => setGestureLocked((l) => !l)}
        onCleanView={() => setControlsVisible(false)}
        onSaveShotOrFrame={saveCurrentFrame}
        onSwitchMode={() => onSwitchToPlayer(currentPtsSec)}
        onFindSharper={findSharperNearby}
        onOpenTrim={() => onOpenTrim(currentPtsSec)}
        onOpenLibrary={onOpenLibrary}
        onOpenExtractor={onOpenExtractor}
        onOpenNewVideo={onOpenNewVideo}
        onResetAll={resetFrameToOriginal}
        onResetSettings={() => {
          onResetSettings();
          resetFrameToOriginal();
        }}
        onOpenCustomize={onOpenCustomize}
        onPrevVideo={onPrevVideo}
        onNextVideo={onNextVideo}
        onFrameStep={manualStep}
        onToggleFrameAutoPlay={() => setAutoPlaying((p) => !p)}
        onShowFpsDialog={() => setFpsDialogOpen(true)}
        onShowGoToFrame={() => {
          setGoToInput(String(frameIndex + 1));
          setGoToDialogOpen(true);
        }}
        onShowFrameInfo={() => setInfoDialogOpen(true)}
        controlEnabled={controlEnabled}
      />
    </div>
  );
};
