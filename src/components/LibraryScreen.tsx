import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  Plus,
  Film,
  Trash2,
  ArrowLeftRight,
  Image as ImageIcon,
} from 'lucide-react';
import { PreferredMode, VideoItem } from '../types';
import { fmtBytes, fmtClock } from '../engine/playbackMath';

interface LibraryScreenProps {
  videos: VideoItem[];
  preferredMode: PreferredMode;
  pendingOpenTrim: boolean;
  onChangePreferredMode: (mode: PreferredMode) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onOpenVideo: (video: VideoItem) => void;
  onRemoveVideo: (id: string) => void;
  onOpenPhotoPicker: () => void;
  onBackHome: () => void;
}

export const LibraryScreen: React.FC<LibraryScreenProps> = ({
  videos,
  preferredMode,
  pendingOpenTrim,
  onChangePreferredMode,
  onAddFiles,
  onOpenVideo,
  onRemoveVideo,
  onOpenPhotoPicker,
  onBackHome,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const modeLabel = pendingOpenTrim
    ? 'TRIM + MERGE'
    : preferredMode === 'frame'
      ? 'FRAME MODE'
      : preferredMode === 'extractor'
        ? 'FRAME EXTRACTOR'
        : 'MEDIA PLAYER';

  const accentColor = pendingOpenTrim
    ? '#FF9A00'
    : preferredMode === 'frame' || preferredMode === 'extractor'
      ? '#00E5C8'
      : '#31A8FF';

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="min-h-dvh w-full bg-[#0B0F14] flex flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onAddFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <div className="w-full max-w-[780px] mx-auto flex-1 flex flex-col px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h1 className="text-[22px] font-bold tracking-[0.04em] text-white">
              VIDEO LIBRARY
            </h1>
            <p className="text-xs text-[#9E9E9E] mt-0.5">
              Choose video for{' '}
              <span className="font-semibold" style={{ color: accentColor }}>
                {modeLabel}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="glass-btn px-3.5 py-2 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            MAIN MENU
          </button>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-12 px-4 rounded-xl text-[13px] font-semibold text-[#0B1220] flex items-center justify-center gap-2 transition-all hover:brightness-110 active:scale-[0.98] cursor-pointer whitespace-nowrap"
            style={{
              background: 'linear-gradient(135deg, #31A8FF 0%, #0076D6 100%)',
              color: '#FFFFFF',
            }}
          >
            <Plus className="w-4 h-4" />
            ADD VIDEO FROM DEVICE
          </button>

          <button
            type="button"
            onClick={() =>
              onChangePreferredMode(preferredMode === 'player' ? 'frame' : 'player')
            }
            className="glass-btn h-12 px-4 rounded-xl text-[13px] font-semibold text-white flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-4 h-4 text-[#00E5C8]" />
            SWITCH TO {preferredMode === 'frame' ? 'MEDIA PLAYER' : 'FRAME MODE'}
          </button>

          <button
            type="button"
            onClick={onOpenPhotoPicker}
            className="glass-btn h-12 px-4 rounded-xl text-[13px] font-semibold text-white flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4 text-[#FF9A00]" />
            PHOTO EDITOR
          </button>
        </div>

        {/* Dropzone / List */}
        <div
          className={`flex-1 rounded-2xl transition-colors ${
            dragActive
              ? 'border-2 border-dashed border-[#31A8FF] bg-[#31A8FF]/10 p-3'
              : ''
          }`}
        >
          {videos.length === 0 ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[260px] rounded-2xl border border-dashed border-white/20 bg-[#161B22]/60 flex flex-col items-center justify-center p-8 text-center cursor-pointer hover:border-[#31A8FF]/60 hover:bg-[#161B22] transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center mb-3">
                <Film className="w-6 h-6 text-[#31A8FF]" />
              </div>
              <p className="text-sm font-semibold text-white">
                No videos added yet
              </p>
              <p className="text-xs text-[#9E9E9E] mt-1 max-w-[320px]">
                Tap here to select MP4, WebM, MOV, or MKV files locally on your
                device. Nothing is uploaded anywhere.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {videos.map((v) => (
                <div
                  key={v.id}
                  onClick={() => onOpenVideo(v)}
                  className="group flex items-center gap-3.5 p-2 rounded-xl bg-[#1E1E1E] border border-white/15 hover:border-white/35 transition-all cursor-pointer"
                >
                  <div className="relative w-[118px] h-[72px] rounded-lg overflow-hidden bg-[#162238] shrink-0 flex items-center justify-center">
                    {v.thumbUrl ? (
                      <img
                        src={v.thumbUrl}
                        alt={v.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Film className="w-6 h-6 text-white/40" />
                    )}
                    {v.durationSec > 0 && (
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular text-white">
                        {fmtClock(v.durationSec)}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-semibold text-white truncate">
                      {v.name}
                    </p>
                    <p className="text-[12px] text-[#9E9E9E] mt-1 font-mono-tabular">
                      {v.width > 0 && v.height > 0 ? `${v.width}×${v.height}` : 'Video'}
                      {v.size > 0 ? ` · ${fmtBytes(v.size)}` : ''}
                      {v.durationSec > 0 ? ` · ${fmtClock(v.durationSec)}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    title="Remove from library"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveVideo(v.id);
                    }}
                    className="p-2.5 rounded-lg text-white/45 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="mt-5 text-[11px] text-[#9E9E9E] text-center">
          Videos stay 100% on your device · Files up to 250 MB persist offline in app storage
        </p>
      </div>
    </div>
  );
};
