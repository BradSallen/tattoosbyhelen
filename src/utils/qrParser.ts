const EXACT_TBH_PATTERN = /^TBH([A-Z0-9]{4})([A-Z0-9]{4})$/;
const GROUPED_TBH_PATTERN = /^TBH-[A-Z0-9]{2,8}(?:-[A-Z0-9]{2,8}){0,2}$/;
const EMBEDDED_TBH_PATTERN = /\bTBH[\s_-]?([A-Z0-9]{4})[\s_-]?([A-Z0-9]{4})\b/i;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeCandidate(candidate: string | null | undefined): string | null {
  if (!candidate) return null;
  const decoded = safeDecode(candidate).trim().toUpperCase();
  if (!decoded) return null;

  const compact = decoded.replace(/[\s_-]+/g, '');
  const exactMatch = EXACT_TBH_PATTERN.exec(compact);
  if (exactMatch) {
    return `TBH-${exactMatch[1]}-${exactMatch[2]}`;
  }

  const collapsed = decoded.replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '');
  const payloadLength = compact.startsWith('TBH') ? compact.length - 3 : 0;
  if (
    GROUPED_TBH_PATTERN.test(collapsed) &&
    payloadLength >= 4 &&
    payloadLength <= 12
  ) {
    return collapsed;
  }

  return null;
}

function extractFromSearchParams(params: URLSearchParams): string | null {
  for (const key of ['code', 'voucher']) {
    const val = params.get(key);
    const normalized = normalizeCandidate(val);
    if (normalized) return normalized;
  }
  return null;
}

function extractFromUrl(url: URL): string | null {
  const fromQuery = extractFromSearchParams(url.searchParams);
  if (fromQuery) return fromQuery;

  if (url.hash) {
    const hashBody = url.hash.slice(1);
    const queryIdx = hashBody.indexOf('?');
    if (queryIdx !== -1) {
      const fromHashQuery = extractFromSearchParams(
        new URLSearchParams(hashBody.slice(queryIdx + 1)),
      );
      if (fromHashQuery) return fromHashQuery;
    } else if (hashBody.includes('=')) {
      const fromHashParams = extractFromSearchParams(new URLSearchParams(hashBody));
      if (fromHashParams) return fromHashParams;
    }
  }

  const segments = url.pathname
    .split('/')
    .map((seg) => safeDecode(seg).trim())
    .filter(Boolean);

  for (let i = 0; i < segments.length - 1; i += 1) {
    const marker = segments[i].toLowerCase();
    if (marker === 'voucher' || marker === 'vouchers') {
      const fromPath = normalizeCandidate(segments[i + 1]);
      if (fromPath) return fromPath;
    }
  }

  if (segments.length > 0) {
    const fromLast = normalizeCandidate(segments[segments.length - 1]);
    if (fromLast) return fromLast;
  }

  return null;
}

/**
 * Extracts and normalizes a Tattoos by Helen voucher code from a raw QR payload.
 * Accepts full URLs (?code=... or /voucher/...), query strings, or raw TBH codes.
 */
export function extractVoucherCode(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isAbsoluteUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);

  if (isAbsoluteUrl) {
    try {
      return extractFromUrl(new URL(trimmed));
    } catch {
      return null;
    }
  }

  if (trimmed.startsWith('?') || /(?:^|&)(?:code|voucher)=/i.test(trimmed)) {
    const query = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed;
    const fromParams = extractFromSearchParams(new URLSearchParams(query));
    if (fromParams) return fromParams;
  }

  if (trimmed.includes('/') || trimmed.includes('?') || trimmed.includes('#')) {
    try {
      const fromRelative = extractFromUrl(new URL(trimmed, 'https://voucher.local'));
      if (fromRelative) return fromRelative;
    } catch {
      // Fall through to raw string parsing.
    }
  }

  const direct = normalizeCandidate(trimmed);
  if (direct) return direct;

  const embedded = EMBEDDED_TBH_PATTERN.exec(trimmed);
  if (embedded) {
    return `TBH-${embedded[1].toUpperCase()}-${embedded[2].toUpperCase()}`;
  }

  return null;
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;

  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioCtor();
    }
    if (sharedAudioContext.state === 'suspended') {
      void sharedAudioContext.resume().catch(() => {});
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  frequency: number,
  startTime: number,
  duration: number,
  peakGain: number,
  type: OscillatorType,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/**
 * Plays a soft, boutique chime for scan feedback. Fails silently if blocked or unavailable.
 */
export function playScanChime(kind: 'success' | 'error'): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    if (kind === 'success') {
      // Gentle warm fifth-ish chime (F5 -> A5) with a whisper of upper harmonic shimmer
      scheduleTone(ctx, 698.46, now, 0.3, 0.085, 'sine');
      scheduleTone(ctx, 880.0, now + 0.11, 0.42, 0.095, 'sine');
      scheduleTone(ctx, 1760.0, now + 0.11, 0.28, 0.02, 'triangle');
    } else {
      // Soft muted low double-tap
      scheduleTone(ctx, 220.0, now, 0.085, 0.075, 'sine');
      scheduleTone(ctx, 196.0, now + 0.125, 0.11, 0.07, 'sine');
    }
  } catch {
    // Ignore audio errors silently (autoplay restrictions, missing hardware, etc.)
  }
}
