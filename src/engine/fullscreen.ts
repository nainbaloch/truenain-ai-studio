declare global {
  interface Window {
    TrueNainNative?: {
      setFullscreen?: (enabled: boolean) => void;
      startSaveFile?: (filename: string, mimeType: string) => string;
      appendSaveChunk?: (token: string, base64Chunk: string) => boolean;
      finishSaveFile?: (token: string) => string;
      abortSaveFile?: (token: string) => void;
    };
  }
}

interface FsDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FsElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function isDomFullscreen(): boolean {
  const doc = document as FsDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function setNativeFullscreen(enabled: boolean): void {
  try {
    window.TrueNainNative?.setFullscreen?.(enabled);
  } catch {
    // Ignore if running outside Android APK shell
  }
}

export async function enterFullscreen(el: HTMLElement | null): Promise<boolean> {
  setNativeFullscreen(true);
  if (el && !isDomFullscreen()) {
    const fsEl = el as FsElement;
    try {
      if (typeof fsEl.requestFullscreen === 'function') {
        await fsEl.requestFullscreen();
      } else if (typeof fsEl.webkitRequestFullscreen === 'function') {
        await fsEl.webkitRequestFullscreen();
      }
    } catch {
      // Android WebView often rejects requestFullscreen(); keep immersive in-app/native mode active.
    }
  }
  return true;
}

export async function exitFullscreen(): Promise<boolean> {
  setNativeFullscreen(false);
  const doc = document as FsDocument;
  if (isDomFullscreen()) {
    try {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore exit errors
    }
  }
  return false;
}

export function subscribeFullscreenChange(cb: (domFs: boolean) => void): () => void {
  const handler = () => cb(isDomFullscreen());
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
