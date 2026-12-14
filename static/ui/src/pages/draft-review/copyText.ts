/**
 * Copies text with the async Clipboard API. The Custom UI iframe may refuse it (Forge CSP and iframe
 * permissions), so a failure resolves `false` and the caller shows the text to select instead.
 */
export function copyText(text: string): Promise<boolean> {
  const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clip === undefined) return Promise.resolve(false);
  return clip.writeText(text).then(
    () => true,
    () => false,
  );
}

/**
 * Saves text as a file through a Blob URL and a temporary `<a download>`. Returns false when the
 * browser or the iframe sandbox gives no way to do it; the caller always offers the copy panel too,
 * because a blocked download fails silently.
 */
export function downloadText(fileName: string, text: string): boolean {
  if (typeof URL.createObjectURL !== 'function') return false;
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    return true;
  } catch {
    return false;
  }
}
