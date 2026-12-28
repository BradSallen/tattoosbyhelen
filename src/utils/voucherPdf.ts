export function getVoucherPdfUrl(code: string, inline = false): string {
  return `/api/vouchers/${encodeURIComponent(code)}/pdf${inline ? '?inline=1' : ''}`;
}

export function getVoucherPdfFilename(code: string): string {
  const safe = code.replace(/[^A-Za-z0-9-]/g, '');
  return `Tattoos-by-Helen-Voucher-${safe || 'Gift'}.pdf`;
}

function isIosStandalonePwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standaloneMedia =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return nav.standalone === true || (isIos && standaloneMedia);
}

export function canNativeShareFiles(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  );
}

export async function fetchVoucherPdfFile(code: string): Promise<{
  blob: Blob;
  file: File;
  filename: string;
}> {
  const filename = getVoucherPdfFilename(code);
  const res = await fetch(getVoucherPdfUrl(code));
  if (!res.ok) {
    let msg = 'Could not generate voucher PDF.';
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // non-JSON response
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, file, filename };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Keep URL alive long enough for iOS/mobile Safari to finish saving the file
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function shareVoucherPdf(
  code: string,
  recipientName?: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { blob, file, filename } = await fetchVoucherPdfFile(code);
  if (canNativeShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: `Tattoos by Helen Gift Voucher (${code})`,
        text: recipientName
          ? `Gift voucher for ${recipientName} — Tattoos by Helen`
          : 'Tattoos by Helen Gift Voucher',
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      throw err;
    }
  }
  triggerBlobDownload(blob, filename);
  return 'downloaded';
}

export async function downloadVoucherPdf(code: string): Promise<'downloaded' | 'opened' | 'shared'> {
  const { blob, file, filename } = await fetchVoucherPdfFile(code);
  if (isIosStandalonePwa()) {
    if (canNativeShareFiles() && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `Tattoos by Helen Gift Voucher (${code})`,
          files: [file],
        });
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'shared';
        }
      }
    }
    // Fallback for older iOS Home Screen web apps: open inline PDF viewer with native Save/Share bar
    window.open(getVoucherPdfUrl(code, true), '_blank', 'noopener');
    return 'opened';
  }
  triggerBlobDownload(blob, filename);
  return 'downloaded';
}
