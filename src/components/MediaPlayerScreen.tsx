import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ChevronLeft,
  MoreVertical,
  Maximize2,
  Minimize2,
  RotateCw,
  SkipBack,
  Rewind,
  Play,
  Pause,
  FastForward,
  SkipForward,
  Scan,
  Camera,
  Minus,
  Plus,
  Palette,
} from 'lucide-react';
import {
  CustomColorCorrection,
  DisplayMode,
  PLAYBACK_SPEEDS,
  PRESET_NAMES,
  VideoItem,
} from '../types';
import {
  buildLiveCssFilter,
  gradeImageData,
} from '../engine/colorGrade';
import {
  computeDisplayScale,
  downloadBlob,
  effectiveSpeed,
  fmtClock,
  formatSpeed,
  normalizeDeg,
} from '../engine/playbackMath';
import { scoreFrameSharpness } from '../engine/sharpFrameScorer';
import { renderSharpViewport } from '../engine/sharpViewport';
import {
  enterFullscreen,
  exitFullscreen,
  isDomFullscreen,
  setNativeFullscreen,
  subscribeFullscreenChange,
} from '../engine/fullscreen';
import { ControlsSheet, SheetTab } from './ControlsSheet';
import { ColorCorrectionPanel } from './ColorCorrectionPanel';
import { ThreeDotMenu } from './ThreeDotMenu';

interface MediaPlayerScreenProps {
  video: VideoItem;
  videos: VideoItem[];
  initialPositionSec: number;
  speedIndex: number;
  onSpeedChange: (idx: number) => void;
  gradePreset: number;
  onPresetChange: (preset: number) => void;
  customColor: CustomColorCorrection | null;
  onCustomColorChange: (c: CustomColorCorrection) => void;
  onCustomColorReset: () => void;
  autoNextEnabled: boolean;
  onToggleAutoNext: () => void;
  seekStepSec: 5 | 10;
  onSeekStepChange: (sec: 5 | 10) => void;
  hasPrev: boolean;
  hasNext: boolean;
  onPrevVideo: () => void;
  onNextVideo: () => void;
  onSwitchToFrame: (posSec: number) => void;
  onOpenTrim: (posSec: number) => void;
  onOpenExtractor: () => void;
  onOpenLibrary: () => void;
  onOpenNewVideo: () => void;
  onOpenCustomize: () => void;
  onResetSettings: () => void;
  onBack: (posSec: number) => void;
  onSavePosition: (posSec: number) => void;
  controlEnabled: (key: string) => boolean;
  onToast: (msg: string) => void;
}

export const MediaPlayerScreen: React.FC<MediaPlayerScreenProps> = ({
  video,
  initialPositionSec,
  speedIndex,
  onSpeedChange,
  gradePreset,
  onPresetChange,
  customColor,
  onCustomColorChange,
  onCustomColorReset,
  autoNextEnabled,
  onToggleAutoNext,
  seekStepSec,
  onSeekStepChange,
  hasPrev,
  hasNext,
  onPrevVideo,
  onNextVideo,
  onSwitchToFrame,
  onOpenTrim,
  onOpenExtractor,
  onOpenLibrary,
  onOpenNewVideo,
  onOpenCustomize,
  onResetSettings,
  onBack,
  onSavePosition,
  controlEnabled,
  onToast,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sharpCanvasRef = useRef<HTMLCanvasElement>(null);
  const sharpSettleRef = useRef<number | null>(null);
  const [sharpVisible, setSharpVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const holdBoostRef = useRef(false);
  const holdWasPausedRef = useRef(false);
  const stepTimerRef = useRef<number | null>(null);
  const stepModeRef = useRef(false);
  const prevStepSpeedRef = useRef<number | null>(null);
  const stepToastShownRef = useRef(false);
  const playingRef = useRef(playing);
  const stepTimerRef = useRef<number | null>(null);
  const stepModeRef = useRef(false);
  const prevStepSpeedRef = useRef<number | null>(null);
  const rotStartRef = useRef<{ touchAngle: number; startRot: number; downX: number; downY: number; dragging: boolean } | null>(null);
  const dragRef = useRef<{ downX: number; downY: number; startTime: number; panX: number; panY: number; mode: 'none' | 'scrub' | 'pan' } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const seekFlashTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialPositionSec);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [videoSize, setVideoSize] = useState({ w: video.width || 1280, h: video.height || 720 });
  const [containerSize, setContainerSize] = useState({ w: 1280, h: 720 });

  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [gestureLocked, setGestureLocked] = useState(false);

  // View / Transform state
  const [displayMode, setDisplayMode] = useState<DisplayMode>(0);
  const [rot90, setRot90] = useState(0);
  const [fineRot, setFineRot] = useState(0);
  const [fineRotateMode, setFineRotateMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Playback options
  const [holdBoost, setHoldBoost] = useState(false);
  const [abStart, setAbStart] = useState<number | null>(null);
  const [abEnd, setAbEnd] = useState<number | null>(null);
  const [abEnabled, setAbEnabled] = useState(false);

  // Overlays & menus
  const [seekFlash, setSeekFlash] = useState<string | null>(null);
  const [scrubText, setScrubText] = useState<string | null>(null);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [lookMenuOpen, setLookMenuOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<SheetTab>('Playback');

  const totalRot = normalizeDeg(rot90 + fineRot);

  // Container resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setContainerSize({ w: r.width, h: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

// Real 0.05× frame-stepping (browsers clamp playbackRate < 0.0625)
const startStepTimer = useCallback(
  (vid: HTMLVideoElement) => {
    const fps = video.fpsEstimate > 0 ? video.fpsEstimate : 30;
    const stepSec = 1 / fps;
    const intervalMs = Math.max(40, Math.round(1000 / (fps * 0.05)));

    const step = () => {
      if (!vid || !stepModeRef.current) return;

      const dur = vid.duration || 0;
      let nextTime = vid.currentTime + stepSec;

      // A-B loop
      if (abEnabled && abStart !== null && abEnd !== null && nextTime >= abEnd) {
        nextTime = abStart;
      }

      // End of video
      if (nextTime >= dur) {
        if (stepTimerRef.current) {
          window.clearTimeout(stepTimerRef.current);
          stepTimerRef.current = null;
        }
        stepModeRef.current = false;
        setPlaying(false);
        if (autoNextEnabled && hasNext) {
          window.setTimeout(() => onNextVideo(), 800);
        } else {
          vid.currentTime = Math.max(0, dur - 0.001);
          setCurrentTime(vid.currentTime);
        }
        return;
      }

      vid.currentTime = nextTime;
      setCurrentTime(nextTime);
      stepTimerRef.current = window.setTimeout(step, intervalMs);
    };

    stepTimerRef.current = window.setTimeout(step, intervalMs);
  },
  [abEnabled, abStart, abEnd, autoNextEnabled, hasNext, onNextVideo, video.fpsEstimate],
);
  // Auto-hide controls after 10s inactivity when playing
  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (sheetOpen || menuOpen || speedMenuOpen || lookMenuOpen || colorPanelOpen || fineRotateMode) {
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 6000);
  }, [sheetOpen, menuOpen, speedMenuOpen, lookMenuOpen, colorPanelOpen, fineRotateMode]);

  useEffect(() => {
    if (controlsVisible && playing) {
      scheduleHide();
    } else if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
    }
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [controlsVisible, playing, scheduleHide]);

  // Reset per-video state when switching videos via Prev / Next
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRot90(0);
    setFineRot(0);
    setAbStart(null);
    setAbEnd(null);
    setAbEnabled(false);
    holdBoostRef.current = false;
    holdWasPausedRef.current = false;
    setHoldBoost(false);
    setSharpVisible(false);
    setDuration(video.durationSec || 0);
    setVideoSize({ w: video.width || 1280, h: video.height || 720 });
  }, [video.id, video.durationSec, video.width, video.height]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (stepTimerRef.current) window.clearTimeout(stepTimerRef.current);
      if (sharpSettleRef.current) window.clearTimeout(sharpSettleRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
    };
  }, []);

  // Apply playback speed (including long-press 2x boost)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const rate = effectiveSpeed(PLAYBACK_SPEEDS[speedIndex], holdBoost);

    // Enter 0.05× step mode when effective rate < 0.0625 (browsers clamp playbackRate)
    const shouldStep = rate < 0.0625;
    if (shouldStep && !stepModeRef.current) {
      stepModeRef.current = true;
      prevStepSpeedRef.current = rate;
      vid.pause();
      playingRef.current = playing;
      if (!stepToastShownRef.current) {
        stepToastShownRef.current = true;
        onToast('0.05× uses real frame-stepping (muted)');
      }
      startStepTimer(vid);
    } else if (!shouldStep && stepModeRef.current) {
      // Leaving step mode: restore native playbackRate and resume if playing was true
      stepModeRef.current = false;
      stepToastShownRef.current = false;
      if (stepTimerRef.current) {
        window.clearTimeout(stepTimerRef.current);
        stepTimerRef.current = null;
      }
      try {
        vid.playbackRate = rate;
      } catch {
        vid.playbackRate = Math.max(0.0625, Math.min(16, rate));
      }
      if (playingRef.current) {
        vid.play().catch(() => {});
      }
      prevStepSpeedRef.current = null;
    } else if (stepModeRef.current && stepTimerRef.current === null) {
      // Already in step mode; if playing state changed, restart timer
      if (playingRef.current !== playing) {
        playingRef.current = playing;
        if (playing) startStepTimer(vid);
      }
    } else {
      try {
        vid.playbackRate = rate;
      } catch {
        vid.playbackRate = Math.max(0.0625, Math.min(16, rate));
      }
    }
    playingRef.current = playing;
  }, [speedIndex, holdBoost, video.id, playing, autoNextEnabled, hasNext, onNextVideo, onToast, video.fpsEstimate]);

  // Save position periodically
  useEffect(() => {
    const id = window.setInterval(() => {
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        onSavePosition(vid.currentTime);
      }
    }, 2500);
    return () => window.clearInterval(id);
  }, [onSavePosition]);

  // Settled Catmull-Rom bicubic sharp overlay when paused + zoomed (mirrors zoomOverlay in MainActivity.java)
  useEffect(() => {
    if (sharpSettleRef.current) window.clearTimeout(sharpSettleRef.current);
    setSharpVisible(false);
    if (playing || zoom <= 1.01) return;

    sharpSettleRef.current = window.setTimeout(() => {
      const vid = videoRef.current;
      const sharp = sharpCanvasRef.current;
      if (!vid || !sharp || !vid.paused || vid.videoWidth <= 0 || vid.videoHeight <= 0) return;
      const base = computeDisplayScale(
        containerSize.w,
        containerSize.h,
        videoSize.w,
        videoSize.h,
        totalRot,
        displayMode,
      );
      const ok = renderSharpViewport({
        source: vid,
        srcW: vid.videoWidth,
        srcH: vid.videoHeight,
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
      if (sharpSettleRef.current) window.clearTimeout(sharpSettleRef.current);
    };
  }, [
    playing,
    zoom,
    pan.x,
    pan.y,
    totalRot,
    displayMode,
    currentTime,
    containerSize.w,
    containerSize.h,
    videoSize.w,
    videoSize.h,
    gradePreset,
    customColor,
  ]);

  // Clamp pan when zoom/rotation/displayMode changes
  const clampPan = useCallback(
    (px: number, py: number, z: number, rotDeg: number, dm: DisplayMode) => {
      const base = computeDisplayScale(containerSize.w, containerSize.h, videoSize.w, videoSize.h, rotDeg, dm);
      const s = base * z;
      const rad = (rotDeg * Math.PI) / 180;
      const ac = Math.abs(Math.cos(rad));
      const as = Math.abs(Math.sin(rad));
      const renderedW = ac * videoSize.w * s + as * videoSize.h * s;
      const renderedH = as * videoSize.w * s + ac * videoSize.h * s;
      const maxX = Math.max(0, (renderedW - containerSize.w) / 2);
      const maxY = Math.max(0, (renderedH - containerSize.h) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, px)),
        y: Math.max(-maxY, Math.min(maxY, py)),
      };
    },
    [containerSize, videoSize],
  );

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (stepModeRef.current) {
      // In step mode, pause toggles frame stepping (stepping timer is paused/resumed via playing state)
      stepModeRef.current = false;
      if (stepTimerRef.current) {
        window.clearTimeout(stepTimerRef.current);
        stepTimerRef.current = null;
      }
      setPlaying(false);
      playingRef.current = false;
      vid.pause();
      return;
    }
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const seekBy = useCallback(
    (deltaSec: number, showFlash = false) => {
      const vid = videoRef.current;
      if (!vid) return;
      const dur = vid.duration || duration || 0;
      const next = Math.max(0, Math.min(dur, vid.currentTime + deltaSec));
      vid.currentTime = next;
      setCurrentTime(next);
      if (showFlash) {
        setSeekFlash(deltaSec < 0 ? `« ${Math.abs(deltaSec)}s` : `${Math.abs(deltaSec)}s »`);
        if (seekFlashTimerRef.current) window.clearTimeout(seekFlashTimerRef.current);
        seekFlashTimerRef.current = window.setTimeout(() => setSeekFlash(null), 650);
      }
      setControlsVisible(true);
      scheduleHide();
    },
    [duration, scheduleHide],
  );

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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (fineRotateMode) {
          setFineRot((r) => r - 1);
        } else {
          seekBy(-5, true);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (fineRotateMode) {
          setFineRot((r) => r + 1);
        } else {
          seekBy(5, true);
        }
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'PageDown' && hasNext) {
        e.preventDefault();
        onNextVideo();
      } else if (e.key === 'PageUp' && hasPrev) {
        e.preventDefault();
        onPrevVideo();
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      } else if (e.key === 'Escape' && fullscreenRef.current) {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fineRotateMode, seekBy, togglePlay, hasNext, hasPrev, onNextVideo, onPrevVideo, toggleFullscreen]);

  // Save screenshot with exact ColorGrade pixel pipeline baked in
  const saveScreenshot = useCallback(() => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth <= 0) {
      onToast('No video frame ready yet');
      return;
    }
    const w = vid.videoWidth;
    const h = vid.videoHeight;
    const canvas = document.createElement('canvas');
    const rad = (totalRot * Math.PI) / 180;
    const ac = Math.abs(Math.cos(rad));
    const as = Math.abs(Math.sin(rad));
    canvas.width = Math.max(1, Math.ceil(w * ac + h * as));
    canvas.height = Math.max(1, Math.ceil(w * as + h * ac));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(vid, -w / 2, -h / 2, w, h);
    ctx.restore();

    if (customColor || gradePreset > 0) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const graded = gradeImageData(img, gradePreset, customColor, 1, true);
      ctx.putImageData(graded, 0, 0);
    }

    canvas.toBlob(async (blob) => {
      if (!blob) {
        onToast('Screenshot failed');
        return;
      }
      const base = video.name.replace(/\.[^.]+$/, '');
      const res = await downloadBlob(blob, `${base}_shot_${Math.floor(vid.currentTime * 1000)}.png`);
      if (!res.ok) {
        onToast(`Screenshot failed: ${res.error ?? 'Storage error'}`);
        return;
      }
      onToast(
        res.location
          ? `Saved to ${res.location}`
          : `Screenshot saved (${canvas.width}×${canvas.height})`,
      );
    }, 'image/png');
  }, [totalRot, customColor, gradePreset, video.name, onToast]);

  // Bounded sharpness search around current time (±1s, 9 candidates)
  const findSharperNearby = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth <= 0) return;
    vid.pause();
    onToast('Checking nearby source frames…');

    const center = vid.currentTime;
    const dur = vid.duration || 0;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let bestTime = center;
    let bestScore = -1;

    const seekTo = (t: number) =>
      new Promise<void>((resolve) => {
        const clamped = Math.max(0, Math.min(dur, t));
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
      const sampleT = Math.max(0, Math.min(dur, center + (n - 4) * 0.25));
      await seekTo(sampleT);
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const s = scoreFrameSharpness(canvas);
      if (s > bestScore) {
        bestScore = s;
        bestTime = sampleT;
      }
    }

    await seekTo(bestTime);
    setCurrentTime(bestTime);
    onToast(`Sharper candidate at ${fmtClock(bestTime)} (edge-score estimate)`);
  }, [onToast]);

  const resetPlayerZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setFineRot(0);
  }, []);

  const resetAllToOriginal = useCallback(() => {
    onPresetChange(0);
    onCustomColorReset();
    onSpeedChange(5);
    setDisplayMode(0);
    setRot90(0);
    setFineRot(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setAbStart(null);
    setAbEnd(null);
    setAbEnabled(false);
    setGestureLocked(false);
    onToast('Reset to Original');
  }, [onPresetChange, onCustomColorReset, onSpeedChange, onToast]);

  // Pointer handlers for tap / double-tap / long-press 2x / horizontal scrub / pan / pinch-to-zoom
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    setSpeedMenuOpen(false);
    setLookMenuOpen(false);
    setMenuOpen(false);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);

    if (gestureLocked) return;

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    if (activePointersRef.current.size === 2) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (holdBoostRef.current) {
        holdBoostRef.current = false;
        setHoldBoost(false);
        if (holdWasPausedRef.current) {
          videoRef.current?.pause();
          holdWasPausedRef.current = false;
        }
      }
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { dist: Math.max(10, dist), zoom };
      dragRef.current = null;
      return;
    }

    const vid = videoRef.current;
    dragRef.current = {
      downX: e.clientX,
      downY: e.clientY,
      startTime: vid?.currentTime ?? 0,
      panX: pan.x,
      panY: pan.y,
      mode: 'none',
    };

    // Long-press anywhere on stage = YouTube-style 2.0x speed boost while held
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const v = videoRef.current;
      if (!v) return;
      holdWasPausedRef.current = v.paused;
      holdBoostRef.current = true;
      setHoldBoost(true);
      if (v.paused) {
        v.play().catch(() => {});
      }
    }, 320);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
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

    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.downX;
    const dy = e.clientY - d.downY;

    if (d.mode === 'none' && (Math.abs(dx) > 14 || Math.abs(dy) > 14)) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (holdBoostRef.current) {
        holdBoostRef.current = false;
        setHoldBoost(false);
        if (holdWasPausedRef.current) {
          videoRef.current?.pause();
          holdWasPausedRef.current = false;
        }
      }
      if (zoom > 1.01) {
        d.mode = 'pan';
      } else if (Math.abs(dx) > Math.abs(dy)) {
        d.mode = 'scrub';
      }
    }

    if (d.mode === 'pan') {
      setPan(clampPan(d.panX + dx, d.panY + dy, zoom, totalRot, displayMode));
    } else if (d.mode === 'scrub') {
      const vid = videoRef.current;
      const dur = vid?.duration || duration || 0;
      const span = Math.max(10, Math.min(60, dur * 0.15));
      const target = Math.max(0, Math.min(dur, d.startTime + (dx / Math.max(1, containerSize.w)) * span));
      const delta = target - d.startTime;
      setScrubText(`${fmtClock(target)} / ${fmtClock(dur)} (${delta >= 0 ? '+' : '−'}${fmtClock(Math.abs(delta))})`);
      setCurrentTime(target);
      if (vid) vid.currentTime = target;
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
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
      if (holdWasPausedRef.current) {
        videoRef.current?.pause();
        holdWasPausedRef.current = false;
      }
      dragRef.current = null;
      return;
    }

    const d = dragRef.current;
    dragRef.current = null;
    setScrubText(null);

    if (d && d.mode !== 'none') {
      scheduleHide();
      return;
    }

    // Double-tap zone detection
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
      if (relX < width * 0.35) {
        seekBy(-seekStepSec, true);
      } else if (relX > width * 0.65) {
        seekBy(seekStepSec, true);
      } else {
        togglePlay();
      }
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

  // Mouse wheel zoom
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (gestureLocked) return;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZ = Math.max(1, Math.min(12, zoom * factor));
    setZoom(nextZ);
    setPan((p) => clampPan(p.x, p.y, nextZ, totalRot, displayMode));
  };

  // Fine Rotate 360 drag overlay handlers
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
    const target = normalizeDeg(st.startRot + delta);
    setFineRot(target - rot90);
  };

  const handleRotateUp = () => {
    const st = rotStartRef.current;
    rotStartRef.current = null;
    if (st && !st.dragging) {
      setControlsVisible((v) => !v);
    }
  };

  // Compute CSS video transform matching ZoomController
  const baseScale = computeDisplayScale(
    containerSize.w,
    containerSize.h,
    videoSize.w,
    videoSize.h,
    totalRot,
    displayMode,
  );
  const effectiveScale = baseScale * zoom;
  const cssFilter = buildLiveCssFilter(gradePreset, customColor);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className="relative w-full h-dvh bg-black overflow-hidden select-none"
    >
      {/* Video stage */}
      <div
        className="absolute inset-0 flex items-center justify-center touch-none cursor-pointer"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
      >
        <video
          ref={videoRef}
          key={video.id}
          src={video.url}
          playsInline
          style={{
            width: videoSize.w,
            height: videoSize.h,
            maxWidth: 'none',
            maxHeight: 'none',
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${effectiveScale}) rotate(${totalRot}deg)`,
            transformOrigin: 'center center',
            filter: cssFilter === 'none' ? undefined : cssFilter,
            opacity: sharpVisible ? 0 : 1,
          }}
          className="pointer-events-none"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(v.duration || 0);
            setVideoSize({ w: v.videoWidth || 1280, h: v.videoHeight || 720 });
            if (initialPositionSec > 0 && initialPositionSec < (v.duration || 0)) {
              v.currentTime = initialPositionSec;
              setCurrentTime(initialPositionSec);
            }
            if (!stepModeRef.current) {
              v.play().catch(() => {});
            }
          }}
          onPlay={() => {
            if (!stepModeRef.current) setPlaying(true);
          }}
          onPause={() => {
            if (!stepModeRef.current) setPlaying(false);
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentTime(t);
            if (abEnabled && abStart !== null && abEnd !== null && t >= abEnd) {
              e.currentTarget.currentTime = abStart;
            }
          }}
          onEnded={() => {
            if (stepModeRef.current) return;
            setPlaying(false);
            setControlsVisible(true);
            if (abEnabled && abStart !== null) {
              const vid = videoRef.current;
              if (vid) {
                vid.currentTime = abStart;
                vid.play().catch(() => {});
              }
              return;
            }
            if (autoNextEnabled && hasNext) {
              window.setTimeout(() => onNextVideo(), 800);
            }
          }}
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

      {/* Fine Rotate 360 Drag Overlay */}
      {fineRotateMode && (
        <div
          className="absolute inset-0 z-20 touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={handleRotateDown}
          onPointerMove={handleRotateMove}
          onPointerUp={handleRotateUp}
          onPointerCancel={handleRotateUp}
        >
          <div className="absolute bottom-28 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-[#020810]/85 border border-white/20 text-sm font-mono-tabular font-semibold text-white pointer-events-none">
            {totalRot.toFixed(1)}°
          </div>
        </div>
      )}

      {/* Center feedback pills */}
      {seekFlash && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-2 rounded-full bg-[#020810]/80 text-white text-sm font-semibold pointer-events-none">
          {seekFlash}
        </div>
      )}
      {scrubText && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-4 py-2 rounded-full bg-[#020810]/85 text-white text-sm font-mono-tabular pointer-events-none">
          {scrubText}
        </div>
      )}
      {holdBoost && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-[#020810]/85 border border-[#31A8FF]/50 text-[#31A8FF] text-xs font-semibold pointer-events-none">
          2.0× Speed ▶▶
        </div>
      )}

      {/* Gradient scrims */}
      <div
        className={`absolute top-0 inset-x-0 h-24 bg-gradient-to-b from-black/75 to-transparent pointer-events-none transition-opacity duration-200 z-10 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        className={`absolute bottom-0 inset-x-0 h-24 bg-gradient-to-t from-black/85 to-transparent pointer-events-none transition-opacity duration-200 z-10 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Top Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-30 flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {controlEnabled('top_back') && (
          <button
            type="button"
            onClick={() => onBack(currentTime)}
            aria-label="Back"
            className="glass-btn w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        )}

        <p className="flex-1 min-w-0 truncate text-[12px] sm:text-[13px] font-semibold text-white drop-shadow px-0.5 sm:px-1">
          {video.name}
        </p>

        <div className="relative glass-pill rounded-[18px] sm:rounded-[20px] p-0.5 sm:p-1 flex items-center gap-0.5 sm:gap-1 shrink-0">
          {controlEnabled('player_fullscreen') && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Fullscreen"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          {controlEnabled('player_rotate') && (
            <button
              type="button"
              onClick={() => {
                setRot90((r) => (r + 90) % 360);
                setFineRot(0);
              }}
              title="Rotate 90°"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          )}
          {controlEnabled('player_fine360') && (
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
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-[10px] sm:text-[11px] font-mono-tabular font-bold cursor-pointer ${
                fineRotateMode ? 'bg-[#31A8FF] text-[#0B1220]' : 'hover:bg-white/15 text-white'
              }`}
            >
              360
            </button>
          )}
          {controlEnabled('top_menu') && (
            <button
              type="button"
              onClick={() => {
                setSpeedMenuOpen(false);
                setLookMenuOpen(false);
                setMenuOpen((v) => !v);
              }}
              title="Menu"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          )}

          <ThreeDotMenu
            open={menuOpen}
            mode="player"
            onClose={() => setMenuOpen(false)}
            displayMode={displayMode}
            onDisplayModeChange={(m) => {
              setDisplayMode(m);
              resetPlayerZoom();
            }}
            rotDeg={totalRot}
            onRotate90={() => {
              setRot90((r) => (r + 90) % 360);
              setFineRot(0);
            }}
            fineRotateMode={fineRotateMode}
            onToggleFineRotate={() => {
              setFineRotateMode((m) => {
                const next = !m;
                onToast(next ? 'Fine Rotate ON — drag to rotate, ← → for 1°' : 'Fine Rotate OFF');
                return next;
              });
            }}
            onToggleFullscreen={toggleFullscreen}
            onResetZoom={resetPlayerZoom}
            onCleanView={() => setControlsVisible(false)}
            gestureLocked={gestureLocked}
            onToggleGestureLock={() => setGestureLocked((l) => !l)}
            autoNextEnabled={autoNextEnabled}
            onToggleAutoNext={onToggleAutoNext}
            onSaveShotOrFrame={saveScreenshot}
            onSwitchMode={() => onSwitchToFrame(currentTime)}
            onFindSharper={findSharperNearby}
            onOpenTrim={() => onOpenTrim(currentTime)}
            onOpenExtractor={onOpenExtractor}
            onOpenLibrary={onOpenLibrary}
            onOpenNewVideo={onOpenNewVideo}
            onOpenControlsSheet={() => {
              setSheetTab('Playback');
              setSheetOpen(true);
            }}
            onOpenCustomize={onOpenCustomize}
            onResetAll={resetAllToOriginal}
            onResetSettings={() => {
              onResetSettings();
              resetAllToOriginal();
            }}
            controlEnabled={controlEnabled}
          />
        </div>
      </div>

      {/* Bottom Controls */}
      <div
        className={`absolute bottom-0 inset-x-0 z-30 px-1.5 sm:px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 flex flex-col gap-1.5 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Seek row */}
        <div className="flex items-center gap-2 sm:gap-2.5 px-1">
          <span className="text-[11px] font-mono-tabular font-semibold text-white min-w-[36px] text-right">
            {fmtClock(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, duration)}
            step={0.05}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => {
              const t = parseFloat(e.target.value);
              setCurrentTime(t);
              if (videoRef.current) videoRef.current.currentTime = t;
              scheduleHide();
            }}
            className="tn-seek flex-1"
            style={{ ['--seek-color' as string]: '#FFFFFF' }}
          />
          <span className="text-[11px] font-mono-tabular text-white/80 min-w-[36px]">
            {fmtClock(duration)}
          </span>
        </div>

        {/* Unified bottom bar: [Frame, Shot]  [⏮ ⏪ ▶/⏸ ⏩ ⏭]  [− + 1x 🎨] */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 flex-nowrap">
          {/* Left pill: Frame mode & Screenshot */}
          <div className="glass-pill rounded-[16px] sm:rounded-[18px] p-0.5 sm:p-1 flex items-center gap-0.5 sm:gap-1 shrink-0">
            {controlEnabled('player_frame') && (
              <button
                type="button"
                onClick={() => onSwitchToFrame(currentTime)}
                title="Frame mode"
                className="w-[26px] h-7 sm:w-9 sm:h-8 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-[#00E5C8] cursor-pointer"
              >
                <Scan className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            )}
            {controlEnabled('player_shot') && (
              <button
                type="button"
                onClick={saveScreenshot}
                title="Save screenshot"
                className="w-[26px] h-7 sm:w-9 sm:h-8 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            )}
          </div>

          {/* Center transport: ⏮ ⏪ ▶/⏸ ⏩ ⏭ */}
          <div className="flex items-center justify-center gap-0.5 sm:gap-2 shrink-0">
            {controlEnabled('player_prev') && (
              <button
                type="button"
                disabled={!hasPrev}
                onClick={onPrevVideo}
                title="Previous video"
                className="glass-btn w-[26px] h-7 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
              >
                <SkipBack className="w-3 h-3 sm:w-4 sm:h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => seekBy(-5, true)}
              title="Rewind 5s"
              className="glass-btn w-[26px] h-7 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white cursor-pointer"
            >
              <Rewind className="w-3 h-3 sm:w-4 sm:h-4" />
            </button>
            {controlEnabled('player_play') && (
              <button
                type="button"
                onClick={togglePlay}
                title={playing ? 'Pause' : 'Play'}
                className="glass-btn w-[34px] h-[34px] sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-white cursor-pointer border-white/30"
              >
                {playing ? (
                  <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />
                ) : (
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-white ml-0.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => seekBy(5, true)}
              title="Forward 5s"
              className="glass-btn w-[26px] h-7 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white cursor-pointer"
            >
              <FastForward className="w-3 h-3 sm:w-4 sm:h-4" />
            </button>
            {controlEnabled('player_next') && (
              <button
                type="button"
                disabled={!hasNext}
                onClick={onNextVideo}
                title="Next video"
                className="glass-btn w-[26px] h-7 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white disabled:opacity-35 cursor-pointer"
              >
                <SkipForward className="w-3 h-3 sm:w-4 sm:h-4" />
              </button>
            )}
          </div>

          {/* Right pill: Zoom, Speed & Look */}
          <div className="relative glass-pill rounded-[16px] sm:rounded-[18px] p-0.5 sm:p-1 flex items-center gap-0.5 sm:gap-1 shrink-0">
            {controlEnabled('player_zoomout') && (
              <button
                type="button"
                onClick={() => {
                  const nz = Math.max(1, zoom / 1.35);
                  setZoom(nz);
                  setPan((p) => clampPan(p.x, p.y, nz, totalRot, displayMode));
                }}
                title="Zoom out"
                className="w-6 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <Minus className="w-3 h-3 sm:w-4 sm:h-4" />
              </button>
            )}
            {controlEnabled('player_zoomin') && (
              <button
                type="button"
                onClick={() => {
                  const nz = Math.min(12, zoom * 1.35);
                  setZoom(nz);
                  setPan((p) => clampPan(p.x, p.y, nz, totalRot, displayMode));
                }}
                title="Zoom in"
                className="w-6 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <Plus className="w-3 h-3 sm:w-4 sm:h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setLookMenuOpen(false);
                setSpeedMenuOpen((v) => !v);
              }}
              className="px-1 sm:px-2 h-7 sm:h-8 rounded-lg sm:rounded-xl hover:bg-white/15 text-[10px] sm:text-[12px] font-mono-tabular font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              <span className="sm:hidden">
                {formatSpeed(PLAYBACK_SPEEDS[speedIndex]).replace(/\.00x$/, 'x').replace(/(\.\d)0x$/, '$1x')}
              </span>
              <span className="hidden sm:inline">
                {formatSpeed(PLAYBACK_SPEEDS[speedIndex])}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSpeedMenuOpen(false);
                setLookMenuOpen((v) => !v);
              }}
              title="Quality look"
              className={`w-6 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl flex items-center justify-center cursor-pointer ${
                customColor || gradePreset > 0
                  ? 'bg-[#31A8FF]/25 text-[#31A8FF]'
                  : 'hover:bg-white/15 text-white'
              }`}
            >
              <Palette className="w-3 h-3 sm:w-4 sm:h-4" />
            </button>

            {/* Speed popup */}
            {speedMenuOpen && (
              <div className="absolute bottom-11 right-8 z-40 w-32 rounded-xl bg-[#12171F]/95 border border-white/15 shadow-2xl p-1.5 space-y-0.5 backdrop-blur-md">
                {PLAYBACK_SPEEDS.map((spd, idx) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      onSpeedChange(idx);
                      setSpeedMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-mono-tabular cursor-pointer ${
                      idx === speedIndex
                        ? 'bg-[#31A8FF]/20 text-[#31A8FF] font-semibold'
                        : 'text-white/90 hover:bg-white/10'
                    }`}
                  >
                    {formatSpeed(spd)}
                  </button>
                ))}
              </div>
            )}

            {/* Look popup */}
            {lookMenuOpen && (
              <div className="absolute bottom-11 right-0 z-40 w-44 rounded-xl bg-[#12171F]/95 border border-white/15 shadow-2xl p-1.5 space-y-0.5 backdrop-blur-md">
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
                        ? 'bg-[#31A8FF]/20 text-[#31A8FF] font-semibold'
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
                {customColor && (
                  <button
                    type="button"
                    onClick={() => {
                      onCustomColorReset();
                      setLookMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-xs text-[#FF9A00] hover:bg-white/10 cursor-pointer"
                  >
                    Reset Correction
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Non-modal Color Correction panel */}
      {colorPanelOpen && (
        <ColorCorrectionPanel
          floating
          custom={customColor}
          onChange={onCustomColorChange}
          onReset={onCustomColorReset}
          onClose={() => setColorPanelOpen(false)}
        />
      )}

      {/* 5-Tab Bottom Controls Sheet */}
      <ControlsSheet
        open={sheetOpen}
        mode="player"
        tab={sheetTab}
        onTabChange={setSheetTab}
        onClose={() => setSheetOpen(false)}
        speedIndex={speedIndex}
        onSpeedChange={onSpeedChange}
        abStart={abStart}
        abEnd={abEnd}
        abEnabled={abEnabled}
        onSetA={() => {
          setAbStart(currentTime);
          setAbEnabled(false);
          onToast(`A set at ${fmtClock(currentTime)}`);
        }}
        onSetB={() => {
          if (abStart === null) {
            onToast('Set A first');
            return;
          }
          if (currentTime <= abStart) {
            onToast('B must be after A');
            return;
          }
          setAbEnd(currentTime);
          setAbEnabled(true);
          onToast('A–B repeat ON');
        }}
        onClearAB={() => {
          setAbStart(null);
          setAbEnd(null);
          setAbEnabled(false);
          onToast('A–B cleared');
        }}
        autoNextEnabled={autoNextEnabled}
        onToggleAutoNext={onToggleAutoNext}
        seekStepSec={seekStepSec}
        onSeekStepChange={onSeekStepChange}
        displayMode={displayMode}
        onDisplayModeChange={(m) => {
          setDisplayMode(m);
          resetPlayerZoom();
        }}
        zoom={zoom}
        onZoomChange={(z) => {
          setZoom(z);
          setPan((p) => clampPan(p.x, p.y, z, totalRot, displayMode));
        }}
        onResetZoom={resetPlayerZoom}
        onRotate90={(delta) => {
          setRot90((r) => normalizeDeg(r + delta));
          setFineRot(0);
        }}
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
        onSaveShotOrFrame={saveScreenshot}
        onSwitchMode={() => onSwitchToFrame(currentTime)}
        onFindSharper={findSharperNearby}
        onOpenTrim={() => onOpenTrim(currentTime)}
        onOpenLibrary={onOpenLibrary}
        onOpenExtractor={onOpenExtractor}
        onOpenNewVideo={onOpenNewVideo}
        onResetAll={resetAllToOriginal}
        onResetSettings={() => {
          onResetSettings();
          resetAllToOriginal();
        }}
        onOpenCustomize={onOpenCustomize}
        controlEnabled={controlEnabled}
      />
    </div>
  );
};
