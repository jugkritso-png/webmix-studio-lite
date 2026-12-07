// What changes when WebMix Lite runs as the Android app (Capacitor) instead of in a browser.
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

/** where phones and guests open their page: the app has no public address of its own */
export const PUBLIC_URL = 'https://jugkritso-png.github.io/webmix-studio-lite/';
export const publicBase = () => (isNative ? PUBLIC_URL : document.baseURI);

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(',')[1] ?? '');
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });
}

const CHUNK = 4 * 1024 * 1024;

/**
 * Save a recording or still into Documents/WebMix on the phone, a few MB at a time so a long
 * recording never has to fit in memory as one string. Returns the path shown to the operator.
 */
export async function saveNative(blob: Blob, name: string): Promise<string> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const path = `WebMix/${name}`;
  for (let at = 0; at < blob.size || at === 0; at += CHUNK) {
    const data = await toBase64(blob.slice(at, at + CHUNK));
    if (at === 0) await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true });
    else await Filesystem.appendFile({ path, data, directory: Directory.Documents });
    if (blob.size === 0) break;
  }
  return `Documents/${path}`;
}

/** Android back button: close what is open first, then send the app to the background (never quit mid-show) */
export async function onBack(handler: () => boolean): Promise<void> {
  if (!isNative) return;
  const { App } = await import('@capacitor/app');
  void App.addListener('backButton', () => {
    if (!handler()) void App.minimizeApp();
  });
}
