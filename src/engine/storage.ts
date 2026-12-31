import { VideoItem } from '../types';

const PREF_CONTROLS = 'tn_control_custom';
const PREF_ORDERS = 'tn_control_orders';
const PREF_RESUME = 'tn_resume_positions';
const PREF_SEEK_STEP = 'tn_seek_step';
const PREF_AUTO_NEXT = 'tn_auto_next';

export function getControlMap(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PREF_CONTROLS);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function isControlEnabled(key: string): boolean {
  const map = getControlMap();
  return map[key] !== false;
}

export function saveControlMap(map: Record<string, boolean>): void {
  localStorage.setItem(PREF_CONTROLS, JSON.stringify(map));
}

export function getSeekStepPref(): 5 | 10 {
  const raw = localStorage.getItem(PREF_SEEK_STEP);
  return raw === '5' ? 5 : 10;
}

export function saveSeekStepPref(step: 5 | 10): void {
  localStorage.setItem(PREF_SEEK_STEP, String(step));
}

export function getAutoNextPref(): boolean {
  const raw = localStorage.getItem(PREF_AUTO_NEXT);
  return raw !== 'false';
}

export function saveAutoNextPref(enabled: boolean): void {
  localStorage.setItem(PREF_AUTO_NEXT, String(enabled));
}

export function getResumePosition(videoId: string): number {
  try {
    const raw = localStorage.getItem(PREF_RESUME);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    return map[videoId] ?? 0;
  } catch {
    return 0;
  }
}

export function saveResumePosition(videoId: string, sec: number): void {
  try {
    const raw = localStorage.getItem(PREF_RESUME);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[videoId] = Math.max(0, sec);
    localStorage.setItem(PREF_RESUME, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAllSettingsPrefs(): void {
  localStorage.removeItem(PREF_CONTROLS);
  localStorage.removeItem(PREF_ORDERS);
  localStorage.removeItem(PREF_SEEK_STEP);
  localStorage.removeItem(PREF_AUTO_NEXT);
  // Note: videos, library, and resume positions are intentionally NOT reset.
}

// ── IndexedDB Library Storage (purely offline in browser) ──
const DB_NAME = 'truenain_library_v1';
const STORE_NAME = 'videos';

interface StoredVideoRecord {
  id: string;
  name: string;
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
  blob: Blob;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export const MAX_PERSIST_VIDEO_BYTES = 250 * 1024 * 1024;

export async function persistVideoToDb(item: VideoItem): Promise<'saved' | 'too_large' | 'error'> {
  if (!item.file) return 'error';
  // Cap IndexedDB auto-persist at 250 MB per video so device storage stays safe
  if (item.size > MAX_PERSIST_VIDEO_BYTES) return 'too_large';
  const db = await openDb();
  if (!db) return 'error';
  const record: StoredVideoRecord = {
    id: item.id,
    name: item.name,
    size: item.size,
    type: item.type,
    durationSec: item.durationSec,
    width: item.width,
    height: item.height,
    fpsEstimate: item.fpsEstimate,
    fpsEstimated: item.fpsEstimated,
    fpsIsVfr: item.fpsIsVfr,
    thumbUrl: item.thumbUrl,
    addedAt: item.addedAt,
    blob: item.file,
  };
  const status = await new Promise<'saved' | 'error'>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve('saved');
      tx.onerror = () => resolve('error');
    } catch {
      resolve('error');
    }
  });
  db.close();
  return status;
}

export async function loadVideosFromDb(): Promise<VideoItem[]> {
  const db = await openDb();
  if (!db) return [];
  const records = await new Promise<StoredVideoRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as StoredVideoRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  db.close();
  return records
    .sort((a, b) => a.addedAt - b.addedAt)
    .map((r) => {
      const file = new File([r.blob], r.name, { type: r.type || 'video/mp4' });
      return {
        id: r.id,
        name: r.name,
        url: URL.createObjectURL(file),
        file,
        size: r.size,
        type: r.type,
        durationSec: r.durationSec,
        width: r.width,
        height: r.height,
        fpsEstimate: r.fpsEstimate || 30,
        fpsEstimated: r.fpsEstimated ?? true,
        fpsIsVfr: r.fpsIsVfr ?? false,
        thumbUrl: r.thumbUrl,
        addedAt: r.addedAt,
      };
    });
}

export async function deleteVideoFromDb(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}
