export function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  return Boolean(
    (document.fullscreenEnabled || (document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled) &&
    (el.requestFullscreen || el.webkitRequestFullscreen)
  );
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

export function requestGameFullscreen(): void {
  if (typeof document === 'undefined' || isCurrentlyFullscreen()) return;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (el.requestFullscreen) {
      const res = el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    }
  } catch {
    // Ignora silenciosamente se o navegador/iframe bloquear fullscreen
  }
}

export function exitGameFullscreen(): void {
  if (typeof document === 'undefined' || !isCurrentlyFullscreen()) return;
  const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> | void };
  try {
    if (doc.exitFullscreen) {
      const res = doc.exitFullscreen();
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } else if (doc.webkitExitFullscreen) {
      doc.webkitExitFullscreen();
    }
  } catch {}
}

export function toggleGameFullscreen(): void {
  if (isCurrentlyFullscreen()) exitGameFullscreen();
  else requestGameFullscreen();
}
