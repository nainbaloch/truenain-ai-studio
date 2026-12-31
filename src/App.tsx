import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppMode,
  CustomColorCorrection,
  DEFAULT_SPEED_INDEX,
  PreferredMode,
  VideoItem,
} from './types';
import { probeVideoFile, stepLibraryOrder } from './engine/playbackMath';
import {
  deleteVideoFromDb,
  getAutoNextPref,
  getControlMap,
  getResumePosition,
  getSeekStepPref,
  loadVideosFromDb,
  MAX_PERSIST_VIDEO_BYTES,
  persistVideoToDb,
  resetAllSettingsPrefs,
  saveAutoNextPref,
  saveControlMap,
  saveResumePosition,
  saveSeekStepPref,
} from './engine/storage';
import { HomeScreen } from './components/HomeScreen';
import { LibraryScreen } from './components/LibraryScreen';
import { MediaPlayerScreen } from './components/MediaPlayerScreen';
import { FrameModeScreen } from './components/FrameModeScreen';
import { ExtractorScreen } from './components/ExtractorScreen';
import { TrimScreen } from './components/TrimScreen';
import { PhotoEditorScreen } from './components/PhotoEditorScreen';
import { CustomizeControlsModal } from './components/CustomizeControlsModal';
import { OfflineIndicator } from './components/OfflineIndicator';

export function App() {
  const [mode, setMode] = useState<AppMode>('home');
  const [preferredMode, setPreferredMode] = useState<PreferredMode>('player');
  const [pendingOpenTrim, setPendingOpenTrim] = useState(false);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);
  const [syncPosSec, setSyncPosSec] = useState(0);

  // Shared media & grading state
  const [speedIndex, setSpeedIndex] = useState<number>(DEFAULT_SPEED_INDEX);
  const [gradePreset, setGradePreset] = useState<number>(0);
  const [customColor, setCustomColor] = useState<CustomColorCorrection | null>(null);
  const [autoNextEnabled, setAutoNextEnabled] = useState<boolean>(() => getAutoNextPref());
  const [seekStepSec, setSeekStepSec] = useState<5 | 10>(() => getSeekStepPref());

  // Control customization
  const [controlMap, setControlMap] = useState<Record<string, boolean>>(() => getControlMap());
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // Photo editor files
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoReturnMode, setPhotoReturnMode] = useState<'home' | 'library'>('library');
  const photoInputRef = useRef<HTMLInputElement>(null);
  const newVideoInputRef = useRef<HTMLInputElement>(null);

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Load persisted offline videos from IndexedDB on mount
  useEffect(() => {
    let active = true;
    loadVideosFromDb().then((stored) => {
      if (active && stored.length > 0) {
        setVideos(stored);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync in-app screen state with browser/Android WebView history so Back button
  // navigates screen-by-screen instead of exiting the app (e.g. after a video ends).
  const historyInitRef = useRef(false);
  const historyDepthRef = useRef(0);
  const fromPopStateRef = useRef(false);
  const pendingIgnoresRef = useRef(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const photoReturnRef = useRef(photoReturnMode);
  photoReturnRef.current = photoReturnMode;
  const customizeOpenRef = useRef(customizeOpen);
  customizeOpenRef.current = customizeOpen;

  const getModeDepth = useCallback((m: AppMode, photoRet: 'home' | 'library'): number => {
    if (m === 'home') return 0;
    if (m === 'library') return 1;
    if (m === 'photo') return photoRet === 'library' ? 2 : 1;
    if (m === 'trim') return 3;
    return 2; // player, frame, extractor
  }, []);

  useEffect(() => {
    const targetDepth = getModeDepth(mode, photoReturnMode);
    if (!historyInitRef.current) {
      historyInitRef.current = true;
      historyDepthRef.current = targetDepth;
      window.history.replaceState({ tnMode: mode, tnDepth: targetDepth }, '');
      return;
    }
    if (fromPopStateRef.current) {
      fromPopStateRef.current = false;
      return;
    }
    const curDepth = historyDepthRef.current;
    if (targetDepth > curDepth) {
      for (let d = curDepth + 1; d <= targetDepth; d++) {
        window.history.pushState({ tnMode: mode, tnDepth: d }, '');
      }
      historyDepthRef.current = targetDepth;
    } else if (targetDepth < curDepth) {
      pendingIgnoresRef.current += 1;
      const delta = targetDepth - curDepth;
      historyDepthRef.current = targetDepth;
      window.history.go(delta);
    } else {
      // Same depth (e.g. player <-> frame switch): replace so Back goes to Library
      window.history.replaceState({ tnMode: mode, tnDepth: targetDepth }, '');
    }
  }, [mode, photoReturnMode, getModeDepth]);

  const customizeHistoryPushedRef = useRef(false);

  const openCustomizeModal = useCallback(() => {
    setCustomizeOpen(true);
    if (!customizeHistoryPushedRef.current) {
      customizeHistoryPushedRef.current = true;
      window.history.pushState(
        { tnMode: modeRef.current, tnDepth: historyDepthRef.current, tnModal: 'customize' },
        '',
      );
    }
  }, []);

  const closeCustomizeModal = useCallback(() => {
    setCustomizeOpen(false);
    if (customizeHistoryPushedRef.current) {
      customizeHistoryPushedRef.current = false;
      pendingIgnoresRef.current += 1;
      window.history.go(-1);
    }
  }, []);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      if (pendingIgnoresRef.current > 0) {
        pendingIgnoresRef.current -= 1;
        return;
      }

      if (customizeOpenRef.current) {
        customizeHistoryPushedRef.current = false;
        setCustomizeOpen(false);
        return;
      }

      const stateDepth =
        typeof (e.state as { tnDepth?: unknown } | null)?.tnDepth === 'number'
          ? (e.state as { tnDepth: number }).tnDepth
          : Math.max(0, historyDepthRef.current - 1);
      historyDepthRef.current = stateDepth;

      const cur = modeRef.current;
      if (cur === 'trim') {
        fromPopStateRef.current = true;
        setMode('player');
      } else if (cur === 'player' || cur === 'frame' || cur === 'extractor') {
        fromPopStateRef.current = true;
        setMode('library');
      } else if (cur === 'photo') {
        fromPopStateRef.current = true;
        setMode(photoReturnRef.current);
      } else if (cur === 'library') {
        fromPopStateRef.current = true;
        setPendingOpenTrim(false);
        setMode('home');
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const currentVideo = videos.find((v) => v.id === currentVideoId) ?? null;

  const hasPrev = stepLibraryOrder(videos, currentVideoId, -1) >= 0;
  const hasNext = stepLibraryOrder(videos, currentVideoId, 1) >= 0;

  const controlEnabled = useCallback(
    (key: string) => controlMap[key] !== false,
    [controlMap],
  );

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[], openFirstInCurrentMode = false) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('video/') || /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(f.name));
      if (files.length === 0) {
        showToast('Please select a valid video file');
        return;
      }

      const added: VideoItem[] = [];
      let largeCount = 0;
      for (const file of files) {
        const meta = await probeVideoFile(file);
        const item: VideoItem = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          url: meta.url,
          file,
          size: file.size,
          type: file.type || 'video/mp4',
          durationSec: meta.durationSec,
          width: meta.width,
          height: meta.height,
          fpsEstimate: meta.fpsEstimate,
          fpsEstimated: meta.fpsEstimated,
          fpsIsVfr: meta.fpsIsVfr,
          thumbUrl: meta.thumbUrl,
          addedAt: Date.now(),
        };
        added.push(item);
        const saved = await persistVideoToDb(item);
        if (saved === 'too_large') {
          largeCount += 1;
        }
      }

      setVideos((prev) => [...prev, ...added]);
      if (added.length === 1 && largeCount === 1) {
        showToast('Video over 250 MB: opened for this session only (not saved in library)');
      } else if (added.length > 1 && largeCount > 0) {
        showToast(`Added ${added.length} videos (${largeCount} over 250 MB won't be saved in library)`);
      } else {
        showToast(`Added ${added.length} ${added.length === 1 ? 'video' : 'videos'}`);
      }

      if (openFirstInCurrentMode && added.length > 0) {
        const first = added[0];
        setCurrentVideoId(first.id);
        setSyncPosSec(getResumePosition(first.id));
        if (pendingOpenTrim) {
          setPendingOpenTrim(false);
          setMode('trim');
        } else {
          setMode(preferredMode);
        }
      }
    },
    [pendingOpenTrim, preferredMode, showToast],
  );

  const openVideo = useCallback(
    (video: VideoItem) => {
      setCurrentVideoId(video.id);
      setSyncPosSec(getResumePosition(video.id));
      if (pendingOpenTrim) {
        setPendingOpenTrim(false);
        setMode('trim');
      } else {
        setMode(preferredMode);
      }
    },
    [pendingOpenTrim, preferredMode],
  );

  const handleRemoveVideo = useCallback(
    (id: string) => {
      setVideos((prev) => {
        const target = prev.find((v) => v.id === id);
        if (target) URL.revokeObjectURL(target.url);
        return prev.filter((v) => v.id !== id);
      });
      if (currentVideoId === id) {
        setCurrentVideoId(null);
      }
      deleteVideoFromDb(id).catch(() => {});
    },
    [currentVideoId],
  );

  const stepVideo = useCallback(
    (dir: 1 | -1) => {
      const targetIdx = stepLibraryOrder(videos, currentVideoId, dir);
      if (targetIdx < 0) {
        showToast(dir === 1 ? 'Last video' : 'First video');
        return;
      }
      const next = videos[targetIdx];
      setCurrentVideoId(next.id);
      setSyncPosSec(getResumePosition(next.id));
    },
    [videos, currentVideoId, showToast],
  );

  const handleResetSettings = useCallback(() => {
    resetAllSettingsPrefs();
    setControlMap({});
    setGradePreset(0);
    setCustomColor(null);
    setSpeedIndex(DEFAULT_SPEED_INDEX);
    setAutoNextEnabled(true);
    setSeekStepSec(10);
    showToast('Settings reset to defaults');
  }, [showToast]);

  return (
    <div className="min-h-screen w-full bg-[#0B0F14] text-white">
      {/* Hidden pickers for Photo Editor and Open New Video */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            setPhotoFiles(Array.from(e.target.files));
            setMode('photo');
            e.target.value = '';
          }
        }}
      />
      <input
        ref={newVideoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleAddFiles(e.target.files, true);
            e.target.value = '';
          }
        }}
      />

      {mode === 'home' && (
        <HomeScreen
          videoCount={videos.length}
          onSelectMode={(m, openTrim = false) => {
            setPreferredMode(m);
            setPendingOpenTrim(openTrim);
            setMode('library');
          }}
          onOpenLibrary={() => {
            setPendingOpenTrim(false);
            setMode('library');
          }}
          onOpenPhotoEditor={() => {
            setPhotoReturnMode('home');
            photoInputRef.current?.click();
          }}
          onOpenCustomize={openCustomizeModal}
        />
      )}

      {mode === 'library' && (
        <LibraryScreen
          videos={videos}
          preferredMode={preferredMode}
          pendingOpenTrim={pendingOpenTrim}
          onChangePreferredMode={(nextMode) => {
            setPendingOpenTrim(false);
            setPreferredMode(nextMode);
          }}
          onAddFiles={(files) => handleAddFiles(files, false)}
          onOpenVideo={openVideo}
          onRemoveVideo={handleRemoveVideo}
          onOpenPhotoPicker={() => {
            setPhotoReturnMode('library');
            photoInputRef.current?.click();
          }}
          onBackHome={() => {
            setPendingOpenTrim(false);
            setMode('home');
          }}
        />
      )}

      {mode === 'player' && currentVideo && (
        <MediaPlayerScreen
          video={currentVideo}
          videos={videos}
          initialPositionSec={syncPosSec}
          speedIndex={speedIndex}
          onSpeedChange={setSpeedIndex}
          gradePreset={gradePreset}
          onPresetChange={(p) => {
            setGradePreset(p);
            setCustomColor(null);
          }}
          customColor={customColor}
          onCustomColorChange={setCustomColor}
          onCustomColorReset={() => setCustomColor(null)}
          autoNextEnabled={autoNextEnabled}
          onToggleAutoNext={() => {
            setAutoNextEnabled((prev) => {
              const next = !prev;
              saveAutoNextPref(next);
              return next;
            });
          }}
          seekStepSec={seekStepSec}
          onSeekStepChange={(sec) => {
            setSeekStepSec(sec);
            saveSeekStepPref(sec);
          }}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrevVideo={() => stepVideo(-1)}
          onNextVideo={() => stepVideo(1)}
          onSwitchToFrame={(pos) => {
            setSyncPosSec(pos);
            saveResumePosition(currentVideo.id, pos);
            setMode('frame');
          }}
          onOpenTrim={(pos) => {
            setSyncPosSec(pos);
            setMode('trim');
          }}
          onOpenExtractor={() => setMode('extractor')}
          onOpenLibrary={() => {
            setPreferredMode('player');
            setMode('library');
          }}
          onOpenNewVideo={() => newVideoInputRef.current?.click()}
          onOpenCustomize={openCustomizeModal}
          onResetSettings={handleResetSettings}
          onBack={(pos) => {
            saveResumePosition(currentVideo.id, pos);
            setPreferredMode('player');
            setMode('library');
          }}
          onSavePosition={(pos) => saveResumePosition(currentVideo.id, pos)}
          controlEnabled={controlEnabled}
          onToast={showToast}
        />
      )}

      {mode === 'frame' && currentVideo && (
        <FrameModeScreen
          video={currentVideo}
          initialPositionSec={syncPosSec}
          gradePreset={gradePreset}
          onPresetChange={(p) => {
            setGradePreset(p);
            setCustomColor(null);
          }}
          customColor={customColor}
          onCustomColorChange={setCustomColor}
          onCustomColorReset={() => setCustomColor(null)}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrevVideo={() => stepVideo(-1)}
          onNextVideo={() => stepVideo(1)}
          onSwitchToPlayer={(pos) => {
            setSyncPosSec(pos);
            saveResumePosition(currentVideo.id, pos);
            setMode('player');
          }}
          onOpenTrim={(pos) => {
            setSyncPosSec(pos);
            setMode('trim');
          }}
          onOpenExtractor={() => setMode('extractor')}
          onOpenLibrary={() => {
            setPreferredMode('frame');
            setMode('library');
          }}
          onOpenNewVideo={() => newVideoInputRef.current?.click()}
          onOpenCustomize={openCustomizeModal}
          onResetSettings={handleResetSettings}
          onBack={(pos) => {
            saveResumePosition(currentVideo.id, pos);
            setPreferredMode('frame');
            setMode('library');
          }}
          controlEnabled={controlEnabled}
          onToast={showToast}
        />
      )}

      {mode === 'extractor' && currentVideo && (
        <ExtractorScreen
          video={currentVideo}
          gradePreset={gradePreset}
          customColor={customColor}
          onOpenPhotoPicker={() => {
            setPhotoReturnMode('library');
            photoInputRef.current?.click();
          }}
          onBackToLibrary={() => {
            setPreferredMode('extractor');
            setMode('library');
          }}
          controlEnabled={controlEnabled}
          onToast={showToast}
        />
      )}

      {mode === 'trim' && currentVideo && (
        <TrimScreen
          video={currentVideo}
          initialPositionSec={syncPosSec}
          onBack={() => setMode('player')}
          onToast={showToast}
        />
      )}

      {mode === 'photo' && photoFiles.length > 0 && (
        <PhotoEditorScreen
          files={photoFiles}
          onClose={() => setMode(photoReturnMode)}
          onToast={showToast}
        />
      )}

      <CustomizeControlsModal
        open={customizeOpen}
        controlMap={controlMap}
        onSave={(nextMap) => {
          setControlMap(nextMap);
          saveControlMap(nextMap);
          closeCustomizeModal();
          showToast('Controls updated');
        }}
        onClose={closeCustomizeModal}
      />

      {/* Offline status indicator */}
      <OfflineIndicator />

      {/* Toast notification */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-[#12171F]/95 border border-white/20 text-xs font-semibold text-white shadow-xl backdrop-blur-md pointer-events-none whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
