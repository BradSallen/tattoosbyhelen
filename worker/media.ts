export interface ParsedImage {
  bytes: Uint8Array;
  contentType: string;
  ext: string;
}

const DATA_URL_RE = /^data:(image\/(jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const MAX_DATA_URL_LENGTH = 620_000;

export function parseImageDataUrl(raw: unknown): ParsedImage | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_DATA_URL_LENGTH) return null;
  const match = DATA_URL_RE.exec(trimmed);
  if (!match) return null;

  const mimeRaw = match[1].toLowerCase();
  const subtype = match[2].toLowerCase();
  const base64 = match[3];
  const contentType = mimeRaw === 'image/jpg' ? 'image/jpeg' : mimeRaw;
  const ext = subtype === 'jpeg' || subtype === 'jpg' ? 'jpg' : subtype;

  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (bytes.byteLength === 0) return null;
    return { bytes, contentType, ext };
  } catch {
    return null;
  }
}

export async function uploadPhoto(
  bucket: R2Bucket,
  folder: string,
  raw: unknown,
): Promise<string> {
  const parsed = parseImageDataUrl(raw);
  if (!parsed) return '';
  const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
  const key = `${cleanFolder}/${crypto.randomUUID()}.${parsed.ext}`;
  await bucket.put(key, parsed.bytes, {
    httpMetadata: {
      contentType: parsed.contentType,
      cacheControl: 'private, max-age=31536000, immutable',
    },
  });
  return `/api/media/${key}`;
}

export async function copyWishlistPhotoToEnquiry(
  bucket: R2Bucket,
  photoRef: unknown,
  clientUserId: number,
): Promise<string> {
  if (!photoRef || typeof photoRef !== 'string') return '';
  const trimmed = photoRef.trim();
  const prefix = `/api/media/wish/${clientUserId}/`;
  if (!trimmed.startsWith(prefix)) return '';
  const sourceKey = trimmed.slice('/api/media/'.length);
  if (sourceKey.includes('..') || !sourceKey.startsWith(`wish/${clientUserId}/`)) {
    return '';
  }
  const obj = await bucket.get(sourceKey);
  if (!obj) return '';
  const body = await obj.arrayBuffer();
  const contentType = obj.httpMetadata?.contentType || 'image/jpeg';
  const extMatch = sourceKey.match(/\.(jpg|jpeg|png|webp)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  const destKey = `enq/${crypto.randomUUID()}.${ext}`;
  await bucket.put(destKey, body, {
    httpMetadata: {
      contentType,
      cacheControl: 'private, max-age=31536000, immutable',
    },
  });
  return `/api/media/${destKey}`;
}

export async function deletePhoto(
  bucket: R2Bucket,
  storedUrl: string | undefined,
): Promise<void> {
  if (!storedUrl || !storedUrl.startsWith('/api/media/')) return;
  const key = storedUrl.slice('/api/media/'.length);
  if (!key || key.includes('..')) return;
  await bucket.delete(key).catch(() => undefined);
}
