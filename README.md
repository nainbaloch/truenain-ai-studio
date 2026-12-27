# TRUE NAIN — Offline Video Player & Frame Inspector (Web)

React + Vite + TypeScript rewrite of the TRUE NAIN offline Android application (`v2.8.2`). All processing runs locally in the browser with no backend, no ads, no analytics, and no internet requirement after load.

## Features

- **Home & Video Library** — Drag-and-drop or select local videos (`MP4`, `WebM`, `MOV`, `MKV`). Files up to 250 MB persist offline in IndexedDB along with resume positions and thumbnails.
- **Media Player** — 9 playback speeds (`0.05×`–`2.00×`), A–B repeat, auto-next, double-tap seek (`5s`/`10s`), horizontal drag scrub with floating time pill, long-press `2×` speed boost, zoom (`1×`–`12×`) + pan, `FIT`/`FILL`/`1:1`, 90° & free 360° Fine Rotate drag dial, live Quality Look presets + 6-slider Color Correction, graded PNG screenshot export, Find Sharper Frame (nearby), and 5-tab bottom controls sheet.
- **Frame Mode** — Frame-by-frame inspection with `-10 / -1 / Play / +1 / +10`, long-press continuous stepping honoring selected FPS (`AUTO` or manual), settled Catmull-Rom bicubic sharp upscaling, canonical `ColorGrade` pixel pipeline, Fine Rotate 360°, Go to Frame, Frame Info, and source-resolution PNG save.
- **Frame Extractor** — Export all frames or custom ranges (`1,5,10,25-100`) as JPEG or PNG bundled in a single ZIP download, with export rotation and baked Quality Look.
- **Trim + Merge** — Non-destructive multi-range selection (`Set Start`, `Set End`, `+ Add Range`), reorder/remove, `Preview All`, and client-side merged video export.
- **Photo Editor** — Multi-photo gallery editor with fit-to-screen default, zoom (`1×`–`8×`), pan, 90° rotate, unsaved change warning, and WYSIWYG crop export (`JPEG` 95% or lossless `PNG` when alpha is present).
- **Customize Controls** — Toggle visibility of individual toolbar, player, frame, and extractor controls, persisted in `localStorage`.

## Development

```bash
npm install
npm run dev
npm run lint
npm run build
```

## Browser Limitations

- Browser video seeking in Frame Mode and Frame Extractor relies on the browser's `<video>` decoder rather than Android `MediaCodec`, so very long GOP or unsupported codecs may seek slower or fall back to approximate frames.
- Trim + Merge re-encodes selected ranges through `<canvas>` + `MediaRecorder` (`WebM`/`MP4` depending on browser support) rather than stream-copying via Android `MediaMuxer`.
- Files larger than 250 MB play normally in the current session but are not cached in IndexedDB to stay within browser storage quotas.
