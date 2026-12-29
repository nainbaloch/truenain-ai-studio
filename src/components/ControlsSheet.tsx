import React, { useState } from 'react';
import {
  Camera,
  Scan,
  Scissors,
  FolderOpen,
  Layers,
  Plus,
  Lock,
  Unlock,
  EyeOff,
  RotateCcw,
  RotateCw,
  Settings,
  Maximize2,
  SkipBack,
  SkipForward,
  Play,
  SlidersHorizontal,
  Info,
  Sparkles,
  Download,
  Hash,
  Gauge,
} from 'lucide-react';
import {
  CustomColorCorrection,
  DisplayMode,
  PLAYBACK_SPEEDS,
  PRESET_NAMES,
  VIEW_LABELS,
} from '../types';
import { formatSpeed } from '../engine/playbackMath';
import { ColorCorrectionPanel } from './ColorCorrectionPanel';

export type SheetTab = 'Playback' | 'View' | 'Color' | 'Tools' | 'Frame';

interface ControlsSheetProps {
  open: boolean;
  mode: 'player' | 'frame';
  tab: SheetTab;
  onTabChange: (tab: SheetTab) => void;
  onClose: () => void;
  // Playback
  speedIndex: number;
  onSpeedChange: (idx: number) => void;
  abStart: number | null;
  abEnd: number | null;
  abEnabled: boolean;
  onSetA: () => void;
  onSetB: () => void;
  onClearAB: () => void;
  autoNextEnabled: boolean;
  onToggleAutoNext: () => void;
  seekStepSec: 5 | 10;
  onSeekStepChange: (sec: 5 | 10) => void;
  // View
  displayMode: DisplayMode;
  onDisplayModeChange: (m: DisplayMode) => void;
  zoom: number;
  onZoomChange: (z: number) => void;
  onResetZoom: () => void;
  onRotate90: (delta: number) => void;
  fineRotateMode: boolean;
  onToggleFineRotate: () => void;
  onToggleFullscreen: () => void;
  // Color
  gradePreset: number;
  onPresetChange: (preset: number) => void;
  customColor: CustomColorCorrection | null;
  onCustomColorChange: (c: CustomColorCorrection) => void;
  onCustomColorReset: () => void;
  // Tools / Frame actions
  gestureLocked: boolean;
  onToggleGestureLock: () => void;
  onCleanView: () => void;
  onSaveShotOrFrame: () => void;
  onSwitchMode: () => void;
  onFindSharper: () => void;
  onOpenTrim: () => void;
  onOpenLibrary: () => void;
  onOpenExtractor: () => void;
  onOpenNewVideo: () => void;
  onResetAll: () => void;
  onResetSettings: () => void;
  onOpenCustomize: () => void;
  onPrevVideo?: () => void;
  onNextVideo?: () => void;
  onFrameStep?: (delta: number) => void;
  onToggleFrameAutoPlay?: () => void;
  onShowFpsDialog?: () => void;
  onShowGoToFrame?: () => void;
  onShowFrameInfo?: () => void;
  controlEnabled: (key: string) => boolean;
}

const TABS: SheetTab[] = ['Playback', 'View', 'Color', 'Tools', 'Frame'];

function SheetRow({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.09] text-left text-[14px] text-white/90 transition-colors cursor-pointer"
    >
      <span className="w-6 flex items-center justify-center text-white/80 shrink-0">
        {icon}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

export const ControlsSheet: React.FC<ControlsSheetProps> = (props) => {
  const { open, mode, tab, onTabChange, onClose, controlEnabled } = props;
  const accent = mode === 'frame' ? '#00E5C8' : '#31A8FF';
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/35 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[720px] h-[60vh] rounded-t-[24px] bg-[#0B0F14]/95 border-t border-x border-white/15 backdrop-blur-xl flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="pt-2.5 pb-1 flex justify-center">
          <div className="w-11 h-1 rounded-full bg-white/30" />
        </div>

        {/* Tab bar */}
        <div
          className="flex border-b px-2"
          style={{ borderColor: accent }}
        >
          {TABS.map((t) => {
            const active = t === tab;
            return (
              <button
                key={t}
                type="button"
                onClick={() => onTabChange(t)}
                className="flex-1 py-2.5 text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                style={{ color: active ? accent : '#9E9E9E' }}
              >
                {t}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
          {tab === 'Playback' && (
            mode === 'frame' ? (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase px-1">
                  Playback
                </p>
                <SheetRow
                  icon={<Play className="w-4 h-4" />}
                  label="Auto-play frames (toggle)"
                  onClick={() => props.onToggleFrameAutoPlay?.()}
                />
                {controlEnabled('frame_fps') && (
                  <SheetRow
                    icon={<Gauge className="w-4 h-4" />}
                    label="FPS settings"
                    onClick={() => {
                      onClose();
                      props.onShowFpsDialog?.();
                    }}
                  />
                )}
                <SheetRow
                  icon={<Hash className="w-4 h-4" />}
                  label="Go to frame"
                  onClick={() => {
                    onClose();
                    props.onShowGoToFrame?.();
                  }}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                    Playback Speed
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {PLAYBACK_SPEEDS.map((spd, idx) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => props.onSpeedChange(idx)}
                        className="glass-btn py-2 rounded-xl text-[13px] font-mono-tabular font-semibold cursor-pointer"
                        style={{
                          color: idx === props.speedIndex ? accent : 'rgba(255,255,255,0.9)',
                          borderColor:
                            idx === props.speedIndex ? accent : 'rgba(255,255,255,0.14)',
                        }}
                      >
                        {formatSpeed(spd)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                    A–B Repeat {props.abEnabled ? '(ON)' : ''}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={props.onSetA}
                      className="glass-btn py-2 rounded-xl text-[12px] font-semibold text-white cursor-pointer"
                    >
                      Set A {props.abStart !== null ? `(${Math.floor(props.abStart)}s)` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={props.onSetB}
                      className="glass-btn py-2 rounded-xl text-[12px] font-semibold text-white cursor-pointer"
                    >
                      Set B {props.abEnd !== null ? `(${Math.floor(props.abEnd)}s)` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={props.onClearAB}
                      className="glass-btn py-2 rounded-xl text-[12px] font-semibold text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                    Options
                  </p>
                  <SheetRow
                    icon={<Play className="w-4 h-4" />}
                    label={`Auto-play next video: ${props.autoNextEnabled ? 'ON' : 'OFF'}`}
                    onClick={props.onToggleAutoNext}
                  />
                </div>

                <div>
                  <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                    Double-Tap Seek Step
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {([5, 10] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => props.onSeekStepChange(sec)}
                        className="glass-btn py-2 rounded-xl text-[13px] font-semibold cursor-pointer"
                        style={{
                          color: props.seekStepSec === sec ? accent : 'rgba(255,255,255,0.9)',
                          borderColor:
                            props.seekStepSec === sec ? accent : 'rgba(255,255,255,0.14)',
                        }}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )
          )}

          {(tab === 'View' || tab === 'Frame') && (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                  Display Mode
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {VIEW_LABELS.map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => props.onDisplayModeChange(idx as DisplayMode)}
                      className="glass-btn py-2 rounded-xl text-[13px] font-semibold cursor-pointer"
                      style={{
                        color: props.displayMode === idx ? accent : 'rgba(255,255,255,0.9)',
                        borderColor:
                          props.displayMode === idx ? accent : 'rgba(255,255,255,0.14)',
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase">
                    Zoom
                  </span>
                  <span className="text-[12px] font-mono-tabular" style={{ color: accent }}>
                    {props.zoom.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.05}
                  value={props.zoom}
                  onChange={(e) => props.onZoomChange(parseFloat(e.target.value))}
                  className="tn-seek w-full"
                  style={{ ['--seek-color' as string]: accent }}
                />
                <button
                  type="button"
                  onClick={props.onResetZoom}
                  className="glass-btn mt-2 w-full py-2 rounded-xl text-[12px] font-semibold text-white cursor-pointer"
                >
                  Reset zoom
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase px-1">
                  Rotate &amp; Display
                </p>
                <SheetRow
                  icon={<RotateCcw className="w-4 h-4" />}
                  label="Rotate left 90°"
                  onClick={() => props.onRotate90(-90)}
                />
                <SheetRow
                  icon={<RotateCw className="w-4 h-4" />}
                  label="Rotate right 90°"
                  onClick={() => props.onRotate90(90)}
                />
                <SheetRow
                  icon={<span className="text-[10px] font-bold font-mono-tabular">360</span>}
                  label={`Fine rotate (drag) — ${props.fineRotateMode ? 'ON' : 'OFF'}`}
                  onClick={() => {
                    onClose();
                    props.onToggleFineRotate();
                  }}
                />
                <SheetRow
                  icon={<Maximize2 className="w-4 h-4" />}
                  label="Fullscreen"
                  onClick={() => {
                    onClose();
                    props.onToggleFullscreen();
                  }}
                />
              </div>
            </div>
          )}

          {tab === 'Color' && (
            <div className="space-y-4">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                  Look Presets
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_NAMES.map((name, idx) => {
                    const active = props.gradePreset === idx && !props.customColor;
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => props.onPresetChange(idx)}
                        className="glass-btn py-2 rounded-xl text-[13px] font-semibold cursor-pointer"
                        style={{
                          color: active ? accent : 'rgba(255,255,255,0.9)',
                          borderColor: active ? accent : 'rgba(255,255,255,0.14)',
                        }}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold tracking-[0.08em] text-[#9E9E9E] uppercase mb-2">
                  Color Correction
                </p>
                <ColorCorrectionPanel
                  custom={props.customColor}
                  onChange={props.onCustomColorChange}
                  onReset={props.onCustomColorReset}
                />
              </div>
            </div>
          )}

          {tab === 'Tools' && (
            <div className="space-y-1.5">
              {mode === 'player' ? (
                <>
                  {controlEnabled('player_shot') && (
                    <SheetRow
                      icon={<Camera className="w-4 h-4" />}
                      label="Screenshot"
                      onClick={() => {
                        onClose();
                        props.onSaveShotOrFrame();
                      }}
                    />
                  )}
                  {controlEnabled('player_frame') && (
                    <SheetRow
                      icon={<Scan className="w-4 h-4" />}
                      label="Frame Mode (this moment)"
                      onClick={() => {
                        onClose();
                        props.onSwitchMode();
                      }}
                    />
                  )}
                  <SheetRow
                    icon={<Sparkles className="w-4 h-4" />}
                    label="Find sharper frame (nearby)"
                    onClick={() => {
                      onClose();
                      props.onFindSharper();
                    }}
                  />
                </>
              ) : (
                <>
                  {controlEnabled('frame_save') && (
                    <SheetRow
                      icon={<Download className="w-4 h-4" />}
                      label="Save frame (PNG)"
                      onClick={() => {
                        onClose();
                        props.onSaveShotOrFrame();
                      }}
                    />
                  )}
                  <SheetRow
                    icon={<SkipBack className="w-4 h-4" />}
                    label="Previous video"
                    onClick={() => {
                      onClose();
                      props.onPrevVideo?.();
                    }}
                  />
                  <SheetRow
                    icon={<SkipForward className="w-4 h-4" />}
                    label="Next video"
                    onClick={() => {
                      onClose();
                      props.onNextVideo?.();
                    }}
                  />
                  <SheetRow
                    icon={<span className="text-[11px] font-mono-tabular font-bold">-10</span>}
                    label="Back 10 frames"
                    onClick={() => props.onFrameStep?.(-10)}
                  />
                  <SheetRow
                    icon={<span className="text-[11px] font-mono-tabular font-bold">+10</span>}
                    label="Forward 10 frames"
                    onClick={() => props.onFrameStep?.(10)}
                  />
                  <SheetRow
                    icon={<Info className="w-4 h-4" />}
                    label="Frame info"
                    onClick={() => {
                      onClose();
                      props.onShowFrameInfo?.();
                    }}
                  />
                  <SheetRow
                    icon={<Play className="w-4 h-4" />}
                    label="Switch to Media Player"
                    onClick={() => {
                      onClose();
                      props.onSwitchMode();
                    }}
                  />
                  <SheetRow
                    icon={<Hash className="w-4 h-4" />}
                    label="Go to frame"
                    onClick={() => {
                      onClose();
                      props.onShowGoToFrame?.();
                    }}
                  />
                </>
              )}

              <SheetRow
                icon={<Scissors className="w-4 h-4" />}
                label="Trim + Merge"
                onClick={() => {
                  onClose();
                  props.onOpenTrim();
                }}
              />
              <SheetRow
                icon={<FolderOpen className="w-4 h-4" />}
                label="Video Library"
                onClick={() => {
                  onClose();
                  props.onOpenLibrary();
                }}
              />
              <SheetRow
                icon={<Layers className="w-4 h-4" />}
                label="Extract all frames"
                onClick={() => {
                  onClose();
                  props.onOpenExtractor();
                }}
              />
              <SheetRow
                icon={<Plus className="w-4 h-4" />}
                label="Open new video"
                onClick={() => {
                  onClose();
                  props.onOpenNewVideo();
                }}
              />
              <SheetRow
                icon={
                  props.gestureLocked ? (
                    <Lock className="w-4 h-4 text-[#FF9A00]" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )
                }
                label={`Gesture lock: ${props.gestureLocked ? 'ON' : 'OFF'}`}
                onClick={props.onToggleGestureLock}
              />
              <SheetRow
                icon={<EyeOff className="w-4 h-4" />}
                label="Clean view (hide controls)"
                onClick={() => {
                  onClose();
                  props.onCleanView();
                }}
              />
              <SheetRow
                icon={<RotateCcw className="w-4 h-4" />}
                label="Reset all (Original)"
                onClick={() => {
                  onClose();
                  props.onResetAll();
                }}
              />
              {!confirmResetOpen ? (
                <SheetRow
                  icon={<Settings className="w-4 h-4" />}
                  label="Reset settings"
                  onClick={() => setConfirmResetOpen(true)}
                />
              ) : (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-2">
                  <span className="text-xs text-white/90">
                    Reset all settings to default?
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="glass-btn px-2.5 py-1 rounded-lg text-xs text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmResetOpen(false);
                        onClose();
                        props.onResetSettings();
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-red-600 text-white cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}
              <SheetRow
                icon={<SlidersHorizontal className="w-4 h-4" />}
                label="Customize controls"
                onClick={() => {
                  onClose();
                  props.onOpenCustomize();
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
