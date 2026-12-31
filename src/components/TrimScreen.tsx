import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Play,
  Pause,
  ArrowUp,
  ArrowDown,
  X,
  Plus,
  Scissors,
} from 'lucide-react';
import { TrimRange, VideoItem } from '../types';
import { downloadBlob, fmtClock, fmtPts } from '../engine/playbackMath';

interface TrimScreenProps {
  video: VideoItem;
  initialPositionSec: number;
  onBack: () => void;
  onToast: (msg: string) => void;
}

export const TrimScreen: React.FC<TrimScreenProps> = ({
  video,
  initialPositionSec,
  onBack,
  onToast,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewIdxRef = useRef<number>(0);
  const exportCancelledRef = useRef<boolean>(false);

  const [duration, setDuration] = useState(video.durationSec || 0);
  const [currentTime, setCurrentTime] = useState(initialPositionSec);
  const [playing, setPlaying] = useState(false);

  const [startSec, setStartSec] = useState<number | null>(null);
  const [endSec, setEndSec] = useState<number | null>(null);
  const [ranges, setRanges] = useState<TrimRange[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);

  useEffect(() => {
    return () => {
      exportCancelledRef.current = true;
    };
  }, []);

  // Preview-all range jump logic (mirrors TrimActivity.previewWatcher)
  useEffect(() => {
    if (!previewing || ranges.length === 0) return;
    const vid = videoRef.current;
    if (!vid) return;

    const timer = window.setInterval(() => {
      const idx = previewIdxRef.current;
      if (idx >= ranges.length) {
        setPreviewing(false);
        vid.pause();
        return;
      }
      const cur = ranges[idx];
      if (vid.currentTime >= cur.endSec - 0.03) {
        const nextIdx = idx + 1;
        if (nextIdx >= ranges.length) {
          setPreviewing(false);
          vid.pause();
          return;
        }
        previewIdxRef.current = nextIdx;
        vid.currentTime = ranges[nextIdx].startSec;
        vid.play().catch(() => {});
      }
    }, 40);

    return () => window.clearInterval(timer);
  }, [previewing, ranges]);

  const addRange = () => {
    if (startSec === null || endSec === null || endSec <= startSec) {
      onToast('Set a valid Start and End first');
      return;
    }
    setRanges((prev) => [
      ...prev,
      { id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, startSec, endSec },
    ]);
    setStartSec(null);
    setEndSec(null);
  };

  const moveRange = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= ranges.length) return;
    setPreviewing(false);
    setRanges((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const previewAll = () => {
    if (ranges.length === 0) {
      onToast('Add at least one range');
      return;
    }
    const vid = videoRef.current;
    if (!vid) return;
    previewIdxRef.current = 0;
    setPreviewing(true);
    vid.currentTime = ranges[0].startSec;
    vid.play().catch(() => {});
  };

  // Client-side multi-range merge export via canvas + MediaRecorder
  const exportMerged = async () => {
    if (ranges.length === 0) {
      onToast('Add at least one range');
      return;
    }
    setPreviewing(false);
    setExporting(true);
    setExportPct(0);
    exportCancelledRef.current = false;
    onToast('MERGE started…');

    let src: HTMLVideoElement | null = null;
    let rafId = 0;

    try {
      src = document.createElement('video');
      src.src = video.url;
      src.playsInline = true;
      src.muted = false;
      src.preload = 'auto';

      await new Promise<void>((resolve, reject) => {
        if (!src) return reject(new Error('Video unavailable'));
        const timer = window.setTimeout(() => reject(new Error('Timed out loading video')), 5000);
        src.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        src.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Could not load video for export'));
        };
      });

      const videoEl = src;
      // Ensure even dimensions required by YUV420p encoders (avoids chroma shift/green bars)
      const w = Math.max(2, (videoEl.videoWidth || 1280) & ~1);
      const h = Math.max(2, (videoEl.videoHeight || 720) & ~1);

      const seekSafe = (t: number) =>
        new Promise<void>((resolve) => {
          if (Math.abs(videoEl.currentTime - t) < 0.01) {
            resolve();
            return;
          }
          const onSeeked = () => {
            videoEl.removeEventListener('seeked', onSeeked);
            resolve();
          };
          videoEl.addEventListener('seeked', onSeeked);
          videoEl.currentTime = t;
          window.setTimeout(() => {
            videoEl.removeEventListener('seeked', onSeeked);
            resolve();
          }, 700);
        });

      // Seek to the first range so the decoder has a real frame ready before capture
      await seekSafe(ranges[0].startSec);

      // Prefer direct video captureStream() to preserve original color matrix / range
      // without double YUV -> RGB -> YUV canvas conversion (major cause of bad/washed colors).
      let stream: MediaStream | null = null;
      let usingCanvasFallback = false;
      let canvasCtx: CanvasRenderingContext2D | null = null;

      try {
        const mediaEl = videoEl as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        };
        const fn =
          typeof mediaEl.captureStream === 'function'
            ? () => mediaEl.captureStream!()
            : typeof mediaEl.mozCaptureStream === 'function'
              ? () => mediaEl.mozCaptureStream!()
              : null;
        if (fn) {
          const direct = fn();
          if (direct && direct.getVideoTracks().length > 0) {
            stream = direct;
          }
        }
      } catch {
        // Fall through to hardened canvas capture
      }

      if (!stream) {
        usingCanvasFallback = true;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { alpha: false, colorSpace: 'srgb' });
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        canvasCtx = ctx;
        stream = canvas.captureStream(30);
      }

      const hasAudio = stream.getAudioTracks().length > 0;
      if (!hasAudio) {
        onToast('Note: Merged output will have no audio track');
      }
      const preferredTypes = hasAudio
        ? [
            'video/mp4;codecs=avc1.640028,mp4a.40.2',
            'video/mp4;codecs=avc1.4D4028,mp4a.40.2',
            'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
            'video/mp4',
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm',
          ]
        : [
            'video/mp4;codecs=avc1.640028',
            'video/mp4;codecs=avc1.4D4028',
            'video/mp4;codecs=avc1.42E01E',
            'video/mp4',
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm',
          ];

      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      // Scale bitrate to resolution (8 Mbps min, up to 24 Mbps for 2K/4K) to avoid color banding
      const videoBitsPerSecond = Math.min(24_000_000, Math.max(8_000_000, Math.round(w * h * 6)));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, videoBitsPerSecond } : { videoBitsPerSecond },
      );

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
        };
      });

      const totalOutSec = ranges.reduce((sum, r) => sum + Math.max(0, r.endSec - r.startSec), 0);
      let completedSec = 0;
      let recorderStarted = false;

      if (usingCanvasFallback && canvasCtx) {
        const ctx = canvasCtx;
        const drawLoop = () => {
          if (videoEl.readyState >= 2) {
            ctx.drawImage(videoEl, 0, 0, w, h);
          }
          rafId = requestAnimationFrame(drawLoop);
        };
        rafId = requestAnimationFrame(drawLoop);
      }

      for (const r of ranges) {
        if (exportCancelledRef.current) break;
        await seekSafe(r.startSec);
        if (usingCanvasFallback && canvasCtx && videoEl.readyState >= 2) {
          canvasCtx.drawImage(videoEl, 0, 0, w, h);
        }

        if (!recorderStarted) {
          recorder.start();
          recorderStarted = true;
        } else {
          recorder.resume();
        }

        let playOk = false;
        try {
          await videoEl.play();
          playOk = true;
        } catch {
          videoEl.muted = true;
          try {
            await videoEl.play();
            playOk = true;
          } catch {
            playOk = false;
          }
        }

        if (!playOk) {
          videoEl.pause();
          if (recorder.state === 'recording') recorder.pause();
          throw new Error('Could not play video range for merge');
        }

        await new Promise<void>((resolve, reject) => {
          let lastTime = videoEl.currentTime;
          let lastProgressAt = Date.now();
          const check = () => {
            if (exportCancelledRef.current) {
              videoEl.pause();
              resolve();
              return;
            }
            const now = Date.now();
            if (Math.abs(videoEl.currentTime - lastTime) > 0.005) {
              lastTime = videoEl.currentTime;
              lastProgressAt = now;
            } else if (now - lastProgressAt > 6000) {
              videoEl.pause();
              if (recorder.state === 'recording') recorder.pause();
              reject(new Error('Merge stalled — playback stopped advancing'));
              return;
            }
            const curProg = completedSec + Math.max(0, videoEl.currentTime - r.startSec);
            setExportPct(Math.min(99, Math.round((curProg / Math.max(0.1, totalOutSec)) * 100)));
            if (videoEl.currentTime >= r.endSec - 0.02 || videoEl.ended) {
              videoEl.pause();
              if (recorder.state === 'recording') recorder.pause();
              resolve();
              return;
            }
            window.setTimeout(check, 25);
          };
          check();
        });

        completedSec += Math.max(0, r.endSec - r.startSec);
      }

      cancelAnimationFrame(rafId);
      if (recorderStarted && recorder.state !== 'inactive') {
        recorder.stop();
        const blob = await donePromise;
        if (!exportCancelledRef.current) {
          const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
          const base = video.name.replace(/\.[^.]+$/, '');
          const res = await downloadBlob(blob, `${base}_merged.${ext}`);
          setExportPct(100);
          if (!res.ok) {
            onToast(`Save failed: ${res.error ?? 'Storage error'}`);
          } else {
            const audioNote = hasAudio ? '' : ' (no audio)';
            onToast(
              res.location
                ? `Saved to ${res.location}${audioNote}`
                : `Merged video saved (${ext.toUpperCase()})${audioNote}`,
            );
          }
        }
      }
    } catch (err) {
      if (!exportCancelledRef.current) {
        onToast(`Merge failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    } finally {
      cancelAnimationFrame(rafId);
      if (src) {
        src.pause();
        src.removeAttribute('src');
        src.load();
      }
      setExporting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#050A12] flex flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-[820px] mx-auto flex-1 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-bold tracking-[0.04em] text-white flex items-center gap-2">
              <Scissors className="w-5 h-5 text-[#FF9A00]" />
              TRIM + MULTI-RANGE MERGE
            </h1>
            <p className="text-[11px] text-[#90A4AE] mt-0.5">
              Set Start → Set End → + Add Range. Repeat, preview, reorder/remove, then MERGE.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="glass-btn px-3 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1 cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>
        </div>

        {/* Video preview */}
        <div className="relative w-full aspect-video max-h-[48vh] bg-black rounded-2xl overflow-hidden border border-white/10 flex items-center justify-center">
          <video
            ref={videoRef}
            src={video.url}
            playsInline
            className="w-full h-full object-contain"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              if (initialPositionSec > 0 && initialPositionSec < (v.duration || 0)) {
                v.currentTime = initialPositionSec;
                setCurrentTime(initialPositionSec);
              }
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        </div>

        {/* Time + Seek */}
        <div className="space-y-1.5">
          <p className="text-center text-xs font-mono-tabular font-semibold text-white">
            {fmtPts(currentTime)} / {fmtClock(duration)}
          </p>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, duration)}
            step={0.02}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => {
              setPreviewing(false);
              const t = parseFloat(e.target.value);
              setCurrentTime(t);
              if (videoRef.current) videoRef.current.currentTime = t;
            }}
            className="tn-seek w-full"
            style={{ ['--seek-color' as string]: '#FF9A00' }}
          />
          <p className="text-center text-xs font-mono-tabular font-semibold text-[#64B5F6]">
            Start: {startSec === null ? '—' : fmtPts(startSec)} · End:{' '}
            {endSec === null ? '—' : fmtPts(endSec)}
          </p>
        </div>

        {/* Primary controls row */}
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => {
              setPreviewing(false);
              const vid = videoRef.current;
              if (!vid) return;
              if (vid.paused) vid.play().catch(() => {});
              else vid.pause();
            }}
            className="h-11 rounded-xl bg-[#132033] hover:bg-[#1C304B] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              setStartSec(currentTime);
              if (endSec !== null && endSec <= currentTime) setEndSec(null);
            }}
            className="h-11 rounded-xl bg-[#132033] hover:bg-[#1C304B] text-white text-xs font-semibold cursor-pointer"
          >
            Set Start
          </button>
          <button
            type="button"
            onClick={() => setEndSec(currentTime)}
            className="h-11 rounded-xl bg-[#132033] hover:bg-[#1C304B] text-white text-xs font-semibold cursor-pointer"
          >
            Set End
          </button>
          <button
            type="button"
            onClick={addRange}
            className="h-11 rounded-xl bg-[#1E3A5F] hover:bg-[#285082] text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Range
          </button>
        </div>

        {/* Range list */}
        <div className="flex-1 min-h-[120px] max-h-[200px] overflow-y-auto rounded-xl bg-[#0D1522] border border-white/10 p-2 space-y-1.5">
          {ranges.length === 0 ? (
            <p className="text-xs text-[#90A4AE] text-center py-6">No ranges yet</p>
          ) : (
            ranges.map((r, idx) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#132033]"
              >
                <span className="text-xs font-mono-tabular font-semibold text-white">
                  #{idx + 1} · {fmtPts(r.startSec)} → {fmtPts(r.endSec)}{' '}
                  <span className="text-[#90A4AE]">
                    ({(r.endSec - r.startSec).toFixed(2)}s)
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveRange(idx, -1)}
                    className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === ranges.length - 1}
                    onClick={() => moveRange(idx, 1)}
                    className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewing(false);
                      setRanges((prev) => prev.filter((item) => item.id !== r.id));
                    }}
                    className="p-1.5 rounded bg-white/10 hover:bg-red-500/30 text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Export progress */}
        {exporting && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-mono-tabular text-[#FF9A00]">
              <span>Merging ranges…</span>
              <span>{exportPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#FF9A00] transition-all duration-150"
                style={{ width: `${exportPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Bottom action row */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={previewAll}
            className="h-12 rounded-xl bg-[#132033] hover:bg-[#1C304B] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
          >
            {previewing ? 'Previewing…' : 'Preview All'}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={exportMerged}
            className="h-12 rounded-xl text-sm font-bold text-white disabled:opacity-50 cursor-pointer hover:brightness-110 transition-all"
            style={{ background: 'linear-gradient(135deg, #FF9A00 0%, #E65100 100%)' }}
          >
            MERGE
          </button>
        </div>
      </div>
    </div>
  );
};
