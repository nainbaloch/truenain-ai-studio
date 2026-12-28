import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Maximize2,
  RotateCw,
  RotateCcw,
  EyeOff,
  Lock,
  Unlock,
  Scan,
  Camera,
  Sparkles,
  Scissors,
  Layers,
  FolderOpen,
  Plus,
  SlidersHorizontal,
  Settings,
  Play,
  Download,
  Hash,
  Info,
  Gauge,
  PanelBottomOpen,
} from 'lucide-react';
import { DisplayMode, VIEW_LABELS } from '../types';

type MenuPage = 'root' | 'view' | 'tools';

interface ThreeDotMenuProps {
  open: boolean;
  mode: 'player' | 'frame';
  onClose: () => void;
  // View state & actions
  displayMode: DisplayMode;
  onDisplayModeChange: (m: DisplayMode) => void;
  rotDeg: number;
  onRotate90: () => void;
  fineRotateMode: boolean;
  onToggleFineRotate: () => void;
  onToggleFullscreen: () => void;
  onResetZoom: () => void;
  onCleanView: () => void;
  gestureLocked: boolean;
  onToggleGestureLock: () => void;
  // Tools actions
  autoNextEnabled?: boolean;
  onToggleAutoNext?: () => void;
  onSaveShotOrFrame: () => void;
  onSwitchMode: () => void;
  onFindSharper: () => void;
  onOpenTrim: () => void;
  onOpenExtractor: () => void;
  onOpenLibrary: () => void;
  onOpenNewVideo: () => void;
  onOpenControlsSheet: () => void;
  onOpenCustomize: () => void;
  onResetAll: () => void;
  onResetSettings: () => void;
  // Frame-specific tools
  onShowGoToFrame?: () => void;
  onShowFrameInfo?: () => void;
  onShowFpsDialog?: () => void;
  controlEnabled: (key: string) => boolean;
}

function MenuRow({
  icon,
  label,
  trailing,
  accent,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  trailing?: React.ReactNode;
  accent?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-[12.5px] text-white/90 hover:bg-white/10 transition-colors cursor-pointer"
    >
      <span className="w-4 h-4 flex items-center justify-center shrink-0" style={{ color: accent ?? 'rgba(255,255,255,0.75)' }}>
        {icon}
      </span>
      <span className="flex-1 truncate">{label}</span>
      {trailing && <span className="shrink-0 text-[11px] font-mono-tabular text-white/60">{trailing}</span>}
    </button>
  );
}

export const ThreeDotMenu: React.FC<ThreeDotMenuProps> = ({
  open,
  mode,
  onClose,
  displayMode,
  onDisplayModeChange,
  rotDeg,
  onRotate90,
  fineRotateMode,
  onToggleFineRotate,
  onToggleFullscreen,
  onResetZoom,
  onCleanView,
  gestureLocked,
  onToggleGestureLock,
  autoNextEnabled,
  onToggleAutoNext,
  onSaveShotOrFrame,
  onSwitchMode,
  onFindSharper,
  onOpenTrim,
  onOpenExtractor,
  onOpenLibrary,
  onOpenNewVideo,
  onOpenControlsSheet,
  onOpenCustomize,
  onResetAll,
  onResetSettings,
  onShowGoToFrame,
  onShowFrameInfo,
  onShowFpsDialog,
  controlEnabled,
}) => {
  const [page, setPage] = useState<MenuPage>('root');
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setPage('root');
      setConfirmReset(false);
    }
  }, [open]);

  if (!open) return null;

  const accent = mode === 'frame' ? '#00E5C8' : '#31A8FF';

  return (
    <>
      {/* Backdrop to catch outside clicks without triggering stage taps */}
      <div
        className="fixed inset-0 z-30"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />

      <div
        className="absolute top-12 right-0 z-40 w-60 max-h-[75vh] overflow-y-auto rounded-xl bg-[#12171F]/95 border border-white/15 shadow-2xl p-1.5 space-y-0.5 backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        {page === 'root' && (
          <>
            <button
              type="button"
              onClick={() => setPage('view')}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-[13px] font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span>View</span>
              <span className="flex items-center gap-1 text-[11px] font-mono-tabular text-white/60">
                {VIEW_LABELS[displayMode]}
                <ChevronRight className="w-4 h-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPage('tools')}
              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-[13px] font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span>Tools</span>
              <ChevronRight className="w-4 h-4 text-white/60" />
            </button>
          </>
        )}

        {page === 'view' && (
          <>
            <button
              type="button"
              onClick={() => setPage('root')}
              className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-left text-xs font-bold uppercase tracking-wider hover:bg-white/10 transition-colors cursor-pointer"
              style={{ color: accent }}
            >
              <ChevronLeft className="w-4 h-4" />
              <span>View</span>
            </button>
            <div className="h-px bg-white/10 my-1" />

            {/* FIT / FILL / 1:1 */}
            {VIEW_LABELS.map((lbl, idx) => (
              <MenuRow
                key={lbl}
                icon={
                  displayMode === idx ? (
                    <Check className="w-4 h-4" style={{ color: accent }} />
                  ) : (
                    <span className="w-4" />
                  )
                }
                label={`View: ${lbl}`}
                accent={displayMode === idx ? accent : undefined}
                onClick={() => {
                  onDisplayModeChange(idx as DisplayMode);
                  onClose();
                }}
              />
            ))}

            <div className="h-px bg-white/10 my-1" />

            <MenuRow
              icon={<Maximize2 className="w-4 h-4" />}
              label="Fullscreen"
              onClick={() => {
                onClose();
                onToggleFullscreen();
              }}
            />
            <MenuRow
              icon={<RotateCw className="w-4 h-4" />}
              label="Rotate 90°"
              trailing={`${Math.round(rotDeg)}°`}
              onClick={() => {
                onRotate90();
              }}
            />
            <MenuRow
              icon={<span className="text-[10px] font-bold font-mono-tabular">360</span>}
              label="Fine Rotate (drag)"
              trailing={fineRotateMode ? 'ON' : 'OFF'}
              accent={fineRotateMode ? accent : undefined}
              onClick={() => {
                onClose();
                onToggleFineRotate();
              }}
            />
            <MenuRow
              icon={<RotateCcw className="w-4 h-4" />}
              label={mode === 'frame' ? 'Reset Zoom / Rotate' : 'Reset Zoom / Pan'}
              onClick={() => {
                onResetZoom();
                onClose();
              }}
            />
            <MenuRow
              icon={<EyeOff className="w-4 h-4" />}
              label="Clean View"
              onClick={() => {
                onClose();
                onCleanView();
              }}
            />
            {mode === 'player' && (
              <MenuRow
                icon={
                  gestureLocked ? (
                    <Lock className="w-4 h-4 text-[#FF9A00]" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )
                }
                label={gestureLocked ? 'Gesture Unlock' : 'Gesture Lock'}
                trailing={gestureLocked ? 'ON' : 'OFF'}
                onClick={() => {
                  onToggleGestureLock();
                  onClose();
                }}
              />
            )}
          </>
        )}

        {page === 'tools' && (
          <>
            <button
              type="button"
              onClick={() => setPage('root')}
              className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-left text-xs font-bold uppercase tracking-wider hover:bg-white/10 transition-colors cursor-pointer"
              style={{ color: accent }}
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Tools</span>
            </button>
            <div className="h-px bg-white/10 my-1" />

            {mode === 'player' ? (
              <>
                {controlEnabled('player_frame') && (
                  <MenuRow
                    icon={<Scan className="w-4 h-4" />}
                    label="Frame Mode"
                    onClick={() => {
                      onClose();
                      onSwitchMode();
                    }}
                  />
                )}
                {controlEnabled('player_shot') && (
                  <MenuRow
                    icon={<Camera className="w-4 h-4" />}
                    label="Screenshot"
                    onClick={() => {
                      onClose();
                      onSaveShotOrFrame();
                    }}
                  />
                )}
                <MenuRow
                  icon={<Sparkles className="w-4 h-4" />}
                  label="Find Sharper Frame"
                  onClick={() => {
                    onClose();
                    onFindSharper();
                  }}
                />
                {onToggleAutoNext && (
                  <MenuRow
                    icon={<Play className="w-4 h-4" />}
                    label="Auto-play Next"
                    trailing={autoNextEnabled ? 'ON' : 'OFF'}
                    onClick={onToggleAutoNext}
                  />
                )}
              </>
            ) : (
              <>
                <MenuRow
                  icon={<Play className="w-4 h-4" />}
                  label="Switch to Media Player"
                  onClick={() => {
                    onClose();
                    onSwitchMode();
                  }}
                />
                {controlEnabled('frame_save') && (
                  <MenuRow
                    icon={<Download className="w-4 h-4" />}
                    label="Save Frame (PNG)"
                    onClick={() => {
                      onClose();
                      onSaveShotOrFrame();
                    }}
                  />
                )}
                {onShowGoToFrame && (
                  <MenuRow
                    icon={<Hash className="w-4 h-4" />}
                    label="Go To Frame"
                    onClick={() => {
                      onClose();
                      onShowGoToFrame();
                    }}
                  />
                )}
                {onShowFrameInfo && (
                  <MenuRow
                    icon={<Info className="w-4 h-4" />}
                    label="Frame Info"
                    onClick={() => {
                      onClose();
                      onShowFrameInfo();
                    }}
                  />
                )}
                {controlEnabled('frame_fps') && onShowFpsDialog && (
                  <MenuRow
                    icon={<Gauge className="w-4 h-4" />}
                    label="FPS Settings"
                    onClick={() => {
                      onClose();
                      onShowFpsDialog();
                    }}
                  />
                )}
                <MenuRow
                  icon={<Sparkles className="w-4 h-4" />}
                  label="Find Sharper Frame"
                  onClick={() => {
                    onClose();
                    onFindSharper();
                  }}
                />
                <MenuRow
                  icon={
                    gestureLocked ? (
                      <Lock className="w-4 h-4 text-[#FF9A00]" />
                    ) : (
                      <Unlock className="w-4 h-4" />
                    )
                  }
                  label={gestureLocked ? 'Gesture Unlock' : 'Gesture Lock'}
                  trailing={gestureLocked ? 'ON' : 'OFF'}
                  onClick={() => {
                    onToggleGestureLock();
                    onClose();
                  }}
                />
              </>
            )}

            <div className="h-px bg-white/10 my-1" />

            <MenuRow
              icon={<PanelBottomOpen className="w-4 h-4" />}
              label="Controls Sheet"
              accent={accent}
              onClick={() => {
                onClose();
                onOpenControlsSheet();
              }}
            />
            <MenuRow
              icon={<Scissors className="w-4 h-4" />}
              label="Trim + Merge"
              onClick={() => {
                onClose();
                onOpenTrim();
              }}
            />
            <MenuRow
              icon={<Layers className="w-4 h-4" />}
              label="Extract All Frames"
              onClick={() => {
                onClose();
                onOpenExtractor();
              }}
            />
            <MenuRow
              icon={<FolderOpen className="w-4 h-4" />}
              label="Video Library"
              onClick={() => {
                onClose();
                onOpenLibrary();
              }}
            />
            <MenuRow
              icon={<Plus className="w-4 h-4" />}
              label="Open New Video"
              onClick={() => {
                onClose();
                onOpenNewVideo();
              }}
            />
            <MenuRow
              icon={<SlidersHorizontal className="w-4 h-4" />}
              label="Customize Controls"
              onClick={() => {
                onClose();
                onOpenCustomize();
              }}
            />
            <MenuRow
              icon={<RotateCcw className="w-4 h-4" />}
              label="Reset All (Original)"
              onClick={() => {
                onClose();
                onResetAll();
              }}
            />

            {!confirmReset ? (
              <MenuRow
                icon={<Settings className="w-4 h-4" />}
                label="Reset Settings"
                onClick={() => setConfirmReset(true)}
              />
            ) : (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 space-y-2 mt-1">
                <p className="text-[11px] text-white/90">Reset all settings to default?</p>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="glass-btn px-2.5 py-1 rounded-md text-[11px] text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      onClose();
                      onResetSettings();
                    }}
                    className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-red-600 text-white cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
