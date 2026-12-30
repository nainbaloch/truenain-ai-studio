import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ChevronLeft,
  Download,
  SlidersHorizontal,
  RotateCcw,
  RotateCw,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { CustomColorCorrection, VideoItem } from '../types';
import { gradeImageData } from '../engine/colorGrade';
import {
  computeTotalFrames,
  downloadBlob,
  formatFpsLabel,
  getRecommendedZipBatchSize,
  normalizeDeg,
  parseFrameSelection,
  splitIntoBatches,
} from '../engine/playbackMath';

interface ExtractorScreenProps {
  video: VideoItem;
  gradePreset: number;
  customColor: CustomColorCorrection | null;
  onOpenPhotoPicker: () => void;
  onBackToLibrary: () => void;
  controlEnabled: (key: string) => boolean;
  onToast: (msg: string) => void;
}

export const ExtractorScreen: React.FC<ExtractorScreenProps> = ({
  video,
  gradePreset,
  customColor,
  onOpenPhotoPicker,
  onBackToLibrary,
  controlEnabled,
  onToast,
}) => {
  const [exportRotation, setExportRotation] = useState(0);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [rangeText, setRangeText] = useState('1,5,10,25-40');
  const [format, setFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({ part: 0, totalParts: 0, current: 0, total: 0 });
  const cancelRef = useRef(false);

  const sourceFps = video.fpsEstimate > 0 ? video.fpsEstimate : 30;
  const totalFrames = computeTotalFrames(video.durationSec || 0, sourceFps);

  // Automatic cancel when the screen unmounts mid-export
  useEffect(() => {
    return () => {
      cancelRef.current = true;
    };
  }, []);

  /**
   * Strict seek verification: resolves true only when the `seeked` event fires
   * AND readyState >= 2. Retries once with a longer timeout. Frame 0 special case
   * resolves when clamped <= 0.005 && currentTime <= 0.005 && readyState >= 2.
   */
  const seekVerified = async (vid: HTMLVideoElement, targetTime: number): Promise<boolean> => {
    const attempt = (t: number, timeoutMs: number) =>
      new Promise<boolean>((resolve) => {
        const clamped = Math.max(0, Math.min(vid.duration || 0, t));
        let settled = false;
        const cleanup = () => {
          vid.removeEventListener('seeked', onSeeked);
          vid.removeEventListener('error', onError);
          window.clearTimeout(timer);
        };
        const onSeeked = () => {
          if (settled) return;
          const atZero = clamped <= 0.005 && vid.currentTime <= 0.005;
          if (vid.readyState >= 2 && (atZero || Math.abs(vid.currentTime - clamped) < 0.25)) {
            settled = true;
            cleanup();
            resolve(true);
          }
          // Otherwise keep waiting: a stale position must not resolve true
        };
        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(false);
        };
        const timer = window.setTimeout(() => {
          if (settled) return;
          const atZero = clamped <= 0.005 && vid.currentTime <= 0.005 && vid.readyState >= 2;
          settled = true;
          cleanup();
          resolve(atZero);
        }, timeoutMs);
        vid.addEventListener('seeked', onSeeked);
        vid.addEventListener('error', onError);
        try {
          vid.currentTime = clamped;
        } catch {
          settled = true;
          cleanup();
          resolve(false);
        }
      });

    // Attempt 1: 1500ms, Attempt 2: 2500ms
    if (await attempt(targetTime, 1500)) return true;
    return await attempt(targetTime, 2500);
  };

  const runExport = async (rawIndices: number[], fmt: 'jpeg' | 'png') => {
    // Deduplicate and sort frame indices
    const indices = Array.from(new Set(rawIndices)).sort((a, b) => a - b);
    if (indices.length === 0) {
      onToast('No valid frame indices selected');
      return;
    }

    setExporting(true);
    cancelRef.current = false;

    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.src = video.url;

    let skippedFrames = 0;

    try {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 5000);
        vid.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        vid.onerror = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });

      const w = vid.videoWidth || 0;
      const h = vid.videoHeight || 0;
      if (w === 0 || h === 0) {
        onToast('Could not read video dimensions for export');
        return;
      }

      const swap = Math.abs(Math.sin((exportRotation * Math.PI) / 180)) >= 0.707;
      const canvas = document.createElement('canvas');
      canvas.width = swap ? h : w;
      canvas.height = swap ? w : h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      const baseName = video.name.replace(/\.[^.]+$/, '');
      const ext = fmt === 'png' ? 'png' : 'jpg';
      const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';

      // Multi-part export sized by resolution/format (STORE keeps RAM low; PNG/JPEG are already compressed)
      const batchSize = getRecommendedZipBatchSize(w, h, fmt);
      const batches = splitIntoBatches(indices, batchSize);
      const totalParts = batches.length;

      for (let partIdx = 0; partIdx < totalParts; partIdx++) {
        if (cancelRef.current) break;
        const batch = batches[partIdx];
        const zip = new JSZip();
        setProgress({ part: partIdx + 1, totalParts, current: 0, total: batch.length });

        for (let i = 0; i < batch.length; i++) {
          if (cancelRef.current) break;
          const frameIdx = batch[i];
          const targetTime = Math.min(
            (vid.duration || 0) - 0.001,
            Math.max(0, frameIdx / sourceFps),
          );
          const ok = await seekVerified(vid, targetTime);
          if (!ok) {
            // Skip this frame rather than saving a stale previous frame under its number
            skippedFrames++;
            setProgress({ part: partIdx + 1, totalParts, current: i + 1, total: batch.length });
            continue;
          }
          if (ctx) {
            ctx.save();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate((exportRotation * Math.PI) / 180);
            ctx.drawImage(vid, -w / 2, -h / 2, w, h);
            ctx.restore();

            if (customColor || gradePreset > 0) {
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const graded = gradeImageData(img, gradePreset, customColor, 1, true);
              ctx.putImageData(graded, 0, 0);
            }

            const blob = await new Promise<Blob | null>((res) =>
              canvas.toBlob(res, mime, fmt === 'jpeg' ? 0.94 : undefined),
            );
            if (blob) {
              zip.file(`${baseName}_F${String(frameIdx + 1).padStart(5, '0')}.${ext}`, blob);
            }
          }
          setProgress({ part: partIdx + 1, totalParts, current: i + 1, total: batch.length });
        }

        if (cancelRef.current) break;

        // Skip empty parts (e.g. every frame in this batch was skipped)
        if (Object.keys(zip.files).length === 0) continue;

        const singlePart = totalParts === 1;
        const zipName = singlePart
          ? `${baseName}_frames.zip`
          : `${baseName}_frames_part${partIdx + 1}of${totalParts}.zip`;

        const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
        const res = await downloadBlob(zipBlob, zipName);
        if (!res.ok) {
          onToast(`ZIP save failed (${zipName}): ${res.error ?? 'Storage error'}`);
          return;
        }
        onToast(res.location ? `Saved to ${res.location}` : `Exported part ${partIdx + 1}/${totalParts}`);
      }

      if (cancelRef.current) {
        onToast('Frame export cancelled');
        return;
      }
      if (skippedFrames > 0) {
        onToast(`Export finished with ${skippedFrames} skipped frame${skippedFrames === 1 ? '' : 's'} (seek failed)`);
      }
    } catch (err) {
      onToast(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      // Temp video element is always cleaned up and exporting state always resets
      vid.removeAttribute('src');
      vid.load();
      setExporting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#0B0F14] flex flex-col px-5 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] items-center">
      <div className="w-full max-w-[560px] flex flex-col gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-[0.04em] text-white">
            FRAME EXTRACTOR
          </h1>
          <p className="text-[12px] text-[#9E9E9E] mt-1 font-mono-tabular">
            {video.name} · {totalFrames} samples · {formatFpsLabel(sourceFps, video.fpsEstimated, video.fpsIsVfr)} fps
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-white/80">
          <span>Output format:</span>
          <div className="flex bg-white/5 border border-white/15 rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setFormat('jpeg')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                format === 'jpeg' ? 'bg-[#00E5C8] text-[#0B1220]' : 'text-white/75'
              }`}
            >
              JPEG (smaller)
            </button>
            <button
              type="button"
              onClick={() => setFormat('png')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                format === 'png' ? 'bg-[#00E5C8] text-[#0B1220]' : 'text-white/75'
              }`}
            >
              PNG (lossless)
            </button>
          </div>
        </div>

        {controlEnabled('extract_all') && (
          <button
            type="button"
            disabled={exporting}
            onClick={() => {
              const all = Array.from({ length: totalFrames }, (_, i) => i);
              runExport(all, format);
            }}
            className="h-14 rounded-2xl text-[14px] font-semibold text-[#0B1220] flex items-center justify-center gap-2 transition-all hover:brightness-110 disabled:opacity-50 cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #00E5C8 0%, #00897B 100%)', color: '#FFFFFF' }}
          >
            <Download className="w-5 h-5" />
            EXPORT ALL FRAMES
          </button>
        )}

        {controlEnabled('extract_custom') && (
          <button
            type="button"
            disabled={exporting}
            onClick={() => setCustomModalOpen(true)}
            className="glass-btn h-14 rounded-2xl text-[14px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <SlidersHorizontal className="w-5 h-5 text-[#00E5C8]" />
            CUSTOM FRAME RANGE / SELECTION
          </button>
        )}

        {controlEnabled('extract_rotate') && (
          <button
            type="button"
            disabled={exporting}
            onClick={onOpenPhotoPicker}
            className="glass-btn h-14 rounded-2xl text-[14px] font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <ImageIcon className="w-5 h-5 text-[#FF9A00]" />
            PHOTO EDITOR (GALLERY)
          </button>
        )}

        {/* Export Rotation Controls */}
        <div className="p-4 rounded-2xl bg-[#161B22] border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Rotate Exported Frames
            </span>
            <span className="text-xs font-mono-tabular text-[#00E5C8]">
              {exportRotation}°
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setExportRotation((r) => normalizeDeg(r - 90))}
              className="glass-btn py-2 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> -90°
            </button>
            <button
              type="button"
              onClick={() => setExportRotation((r) => normalizeDeg(r + 90))}
              className="glass-btn py-2 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" /> +90°
            </button>
            <button
              type="button"
              onClick={() => setExportRotation((r) => normalizeDeg(r + 180))}
              className="glass-btn py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
            >
              180°
            </button>
            <button
              type="button"
              onClick={() => setExportRotation(0)}
              className="glass-btn py-2 rounded-xl text-xs font-semibold text-white/80 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        <p className="text-[12px] text-[#9E9E9E]">
          Custom examples: <span className="font-mono-tabular text-white/75">1,5,10,25-100</span> (1-based). Active Quality Look is baked into exported files. Large exports are split into multiple ZIP parts automatically.
        </p>

        {/* Export Progress */}
        {exporting && (
          <div className="p-4 rounded-2xl bg-[#161B22] border border-[#00E5C8]/40 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white font-semibold font-mono-tabular">
                {progress.totalParts > 1
                  ? `Part ${progress.part}/${progress.totalParts} · Frame ${progress.current} / ${progress.total}`
                  : `Frame ${progress.current} / ${progress.total}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="text-red-400 hover:underline font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#00E5C8] transition-all duration-150"
                style={{
                  width: `${progress.total ? (progress.current / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        {controlEnabled('extract_library') && (
          <button
            type="button"
            disabled={exporting}
            onClick={onBackToLibrary}
            className="glass-btn h-12 rounded-xl text-[13px] font-semibold text-white flex items-center justify-center gap-1.5 mt-2 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            VIDEO LIBRARY
          </button>
        )}
      </div>

      {/* Custom Frame Range Modal */}
      {customModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={() => setCustomModalOpen(false)}
        >
          <form
            className="w-full max-w-[380px] rounded-2xl bg-[#12171F] border border-white/15 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const indices = parseFrameSelection(rangeText, totalFrames);
              setCustomModalOpen(false);
              runExport(indices, format);
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Custom Frame Range</h3>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#9E9E9E]">
              Source samples: {totalFrames} (1-based)
            </p>
            <input
              type="text"
              autoFocus
              value={rangeText}
              onChange={(e) => setRangeText(e.target.value)}
              placeholder="1,5,10,25-100"
              className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white font-mono-tabular text-sm outline-none focus:border-[#00E5C8]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="glass-btn px-4 py-2 rounded-xl text-xs text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#00E5C8] text-[#0B1220] cursor-pointer"
              >
                Export ZIP
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};