export type AppMode =
  | 'home'
  | 'library'
  | 'player'
  | 'frame'
  | 'extractor'
  | 'trim'
  | 'photo';

export type PreferredMode = 'player' | 'frame' | 'extractor';

export type DisplayMode = 0 | 1 | 2; // 0 = FIT, 1 = FILL, 2 = 1:1

export interface VideoItem {
  id: string;
  name: string;
  url: string;
  file?: File;
  size: number;
  type: string;
  durationSec: number;
  width: number;
  height: number;
  fpsEstimate: number;
  fpsEstimated?: boolean;
  fpsIsVfr?: boolean;
  thumbUrl?: string;
  addedAt: number;
}

export interface CustomColorCorrection {
  bright: number;   // -1..1
  contrast: number; // 0..2
  sat: number;      // 0..2
  warm: number;     // -1..1
  shadow: number;   // -1..1
  high: number;     // -1..1
}

export interface TrimRange {
  id: string;
  startSec: number;
  endSec: number;
}

export interface ControlDef {
  key: string;
  label: string;
  group: 'Top Bar' | 'Player' | 'Frame' | 'Extractor';
}

export const CONTROL_DEFS: ControlDef[] = [
  { key: 'top_back', label: 'Top Bar: Back', group: 'Top Bar' },
  { key: 'top_menu', label: 'Top Bar: Menu', group: 'Top Bar' },
  { key: 'player_prev', label: 'Player: Previous Video', group: 'Player' },
  { key: 'player_play', label: 'Player: Play/Pause', group: 'Player' },
  { key: 'player_next', label: 'Player: Next Video', group: 'Player' },
  { key: 'player_frame', label: 'Player: Frame Shortcut', group: 'Player' },
  { key: 'player_shot', label: 'Player: Screenshot', group: 'Player' },
  { key: 'player_fullscreen', label: 'Player: Fullscreen', group: 'Player' },
  { key: 'player_rotate', label: 'Player: Rotate', group: 'Player' },
  { key: 'player_fine360', label: 'Player: Fine Rotate 360', group: 'Player' },
  { key: 'player_zoomin', label: 'Player: Zoom In', group: 'Player' },
  { key: 'player_zoomout', label: 'Player: Zoom Out', group: 'Player' },
  { key: 'player_sheet', label: 'Player: Controls Sheet', group: 'Player' },
  { key: 'frame_prev', label: 'Frame: Previous Video', group: 'Frame' },
  { key: 'frame_next', label: 'Frame: Next Video', group: 'Frame' },
  { key: 'frame_nav', label: 'Frame: Step Buttons (±1/±10)', group: 'Frame' },
  { key: 'frame_play', label: 'Frame: Play/Pause', group: 'Frame' },
  { key: 'frame_save', label: 'Frame: SAVE Button', group: 'Frame' },
  { key: 'frame_fps', label: 'Frame: FPS Button', group: 'Frame' },
  { key: 'frame_zoom', label: 'Frame: Zoom Buttons', group: 'Frame' },
  { key: 'frame_rotate', label: 'Frame: Rotate', group: 'Frame' },
  { key: 'frame_fine360', label: 'Frame: Fine Rotate 360', group: 'Frame' },
  { key: 'frame_fullscreen', label: 'Frame: Fullscreen', group: 'Frame' },
  { key: 'extract_all', label: 'Extractor: Export All', group: 'Extractor' },
  { key: 'extract_custom', label: 'Extractor: Custom Range', group: 'Extractor' },
  { key: 'extract_rotate', label: 'Extractor: Photo Editor', group: 'Extractor' },
  { key: 'extract_library', label: 'Extractor: Library Button', group: 'Extractor' },
];

export const PLAYBACK_SPEEDS = [0.05, 0.1, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0] as const;
export const DEFAULT_SPEED_INDEX = 5; // 1.00x
export const VIEW_LABELS = ['FIT', 'FILL', '1:1'] as const;

export const PRESET_NAMES = [
  'Original',
  'HDR+',
  'Cinematic',
  'Vivid',
  'Warm',
  'Cool',
] as const;
