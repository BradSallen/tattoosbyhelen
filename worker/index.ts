import { Hono, type Context } from 'hono';
import {
  ADMIN_COOKIE,
  CLIENT_COOKIE,
  buildClearCookie,
  buildSetCookie,
  constantTimeEqual,
  generateVoucherCode,
  hashPassword,
  maskEmail,
  normalizeVoucherCode,
  parseCookies,
  randomHex,
  signToken,
  verifyPassword,
  verifyToken,
} from './auth.ts';
import {
  getEmailConfig,
  getSetting,
  getSettingsMap,
  resendEmailById,
  sendAppointmentBookedEmail,
  sendAppointmentUpdatedEmail,
  sendEnquiryAlertToHelen,
  sendEnquiryConfirmationEmail,
  sendPassportMilestoneEmail,
  sendPassportTattooUpdateEmail,
  sendPassportWelcomeEmail,
  sendTestStudioEmail,
  sendVoucherActivatedEmail,
  sendVoucherOrderAlertToHelen,
  sendVoucherOrderReceivedEmail,
  sendVoucherRedeemedEmail,
  setSetting,
} from './mailer.ts';
import {
  copyWishlistPhotoToEnquiry,
  deletePhoto,
  parseImageDataUrl,
  uploadPhoto,
} from './media.ts';
import { generateQrDataUrl } from './qr.ts';
import { generateVoucherPdfBytes } from './pdf.ts';
import type {
  AppointmentRow,
  EmailLogRow,
  EnquiryRow,
  Env,
  TattooRow,
  UserRow,
  VoucherRow,
  WishlistRow,
} from './types.ts';

type AppVariables = {
  clientUser?: UserRow;
};

type AppContext = Context<{ Bindings: Env; Variables: AppVariables }>;

const DEFAULT_AFTERCARE_ITEMS = [
  'Remove studio wrap after 24 hours & gently wash with warm water and mild unscented soap',
  'Pat dry cleanly with fresh kitchen towel — never rub',
  'Apply a whisper-thin layer of recommended balm 2–3 times daily (days 2–7)',
  'Keep out of direct sun, baths, saunas, and swimming pools for 14 days',
  'Let flaking ink shed naturally — never pick or scratch delicate fine lines',
];

const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'autumn']);
const VALID_PAYMENT_METHODS = new Set([
  'cash',
  'card_in_studio',
  'bank_transfer',
  'complimentary',
  'in_studio',
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_JSON_BYTES = 2_200_000;

function addSixMonths(baseDate = new Date()): Date {
  const d = new Date(baseDate.getTime());
  const targetMonth = d.getMonth() + 6;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(targetMonth);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

function getOrigin(c: AppContext): string {
  return new URL(c.req.url).origin;
}

function isHttps(c: AppContext): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

function hasSessionSecret(env: Env): boolean {
  return Boolean(env.SESSION_SECRET && env.SESSION_SECRET.trim().length >= 16);
}

function hasAdminPin(env: Env): boolean {
  return Boolean(env.STUDIO_ADMIN_PIN && env.STUDIO_ADMIN_PIN.trim().length > 0);
}

async function readJsonBody<T = Record<string, unknown>>(c: AppContext): Promise<T | null> {
  const contentLen = Number(c.req.header('content-length') || 0);
  if (contentLen > MAX_JSON_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const text = await c.req.text();
  if (text.length > MAX_JSON_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function formatUserProfile(row: UserRow) {
  const memberCode = `TBH-${String(row.id).padStart(4, '0')}`;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    memberCode,
    favouriteStyle: row.favourite_style || 'Fine-Line Botanical',
    birthdayMonth: row.birthday_month || '',
    memberNote: row.member_note || '',
    emailOptIn: row.email_opt_in === undefined ? true : Boolean(row.email_opt_in),
    createdAt: row.created_at,
  };
}

function formatVoucher(row: VoucherRow, { includeFullEmail = false } = {}) {
  return {
    id: row.id,
    code: row.code,
    amountPence: row.amount_pence,
    currency: row.currency,
    recipientName: row.recipient_name,
    senderName: row.sender_name,
    buyerEmail: includeFullEmail ? row.buyer_email : maskEmail(row.buyer_email),
    buyerPhone: includeFullEmail ? row.buyer_phone || '' : '',
    message: row.message,
    styleHint: row.style_hint,
    status: row.status,
    paymentProvider: row.payment_provider,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    paidAt: row.paid_at || null,
    redeemedAt: row.redeemed_at,
    redemptionNote: row.redemption_note,
    isExpired: row.status === 'active' && new Date(row.expires_at).getTime() < Date.now(),
    termsAcceptedAt: row.terms_accepted_at || null,
    termsVersion: row.terms_version || '2026-v1',
  };
}

function formatTattoo(row: TattooRow) {
  let aftercare = DEFAULT_AFTERCARE_ITEMS.map(() => false);
  try {
    const parsed = JSON.parse(row.aftercare_json || '[]') as unknown;
    if (Array.isArray(parsed) && parsed.length === DEFAULT_AFTERCARE_ITEMS.length) {
      aftercare = parsed.map(Boolean);
    }
  } catch {
    // fallback default
  }
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    placement: row.placement,
    style: row.style,
    tattooDate: row.tattoo_date,
    notes: row.notes,
    verifiedByHelen: Boolean(row.verified_by_helen),
    aftercare,
    photoDataUrl: row.photo_data_url || '',
    createdAt: row.created_at,
  };
}

function formatWishlistItem(row: WishlistRow) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    placement: row.placement,
    style: row.style,
    notes: row.notes,
    photoDataUrl: row.photo_data_url || '',
    createdAt: row.created_at,
  };
}

function formatEnquiry(row: EnquiryRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    placement: row.placement,
    referencePiece: row.reference_piece,
    idea: row.idea,
    preferredTiming: row.preferred_timing,
    status: row.status,
    photoDataUrl: row.photo_data_url || '',
    adminNotes: row.admin_notes || '',
    quotedPence: Number(row.quoted_pence || 0),
    createdAt: row.created_at,
  };
}

function formatAppointment(row: AppointmentRow) {
  return {
    id: row.id,
    userId: row.user_id ?? null,
    enquiryId: row.enquiry_id ?? null,
    clientName: row.client_name,
    clientEmail: row.client_email || '',
    clientPhone: row.client_phone || '',
    title: row.title,
    placement: row.placement,
    appointmentDate: row.appointment_date,
    appointmentTime: row.appointment_time,
    durationMins: Number(row.duration_mins || 90),
    pricePence: Number(row.price_pence || 0),
    depositPence: Number(row.deposit_pence || 0),
    depositPaid: Boolean(row.deposit_paid),
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_at,
  };
}

function computeMilestones(count: number) {
  const tiers = [
    {
      count: 1,
      title: 'First Mark',
      subtitle: 'Your journey with Helen begins',
      perk: 'Digital Ink Passport & guided aftercare card',
    },
    {
      count: 3,
      title: 'Botanical Collector',
      subtitle: 'Three cherished pieces recorded',
      perk: 'Early notice on Helen’s seasonal flash drops',
    },
    {
      count: 5,
      title: 'Studio Muse',
      subtitle: 'A growing living gallery',
      perk: 'Priority weekday booking & touch-up check',
    },
    {
      count: 10,
      title: 'Living Gallery',
      subtitle: 'Ten timeless works of art',
      perk: 'Signed botanical thank-you print from the studio',
    },
  ];
  return tiers.map((tier) => ({
    ...tier,
    achieved: count >= tier.count,
  }));
}

function findNewlyUnlockedMilestone(previousCount: number, nextCount: number) {
  const unlocked = computeMilestones(nextCount);
  return unlocked.find((m) => m.achieved && previousCount < m.count && nextCount >= m.count) || null;
}

function formatEmailLogSummary(row: Omit<EmailLogRow, 'html_body' | 'text_body'>) {
  return {
    id: row.id,
    eventType: row.event_type,
    category: row.category,
    recipientEmail: row.recipient_email,
    recipientName: row.recipient_name || '',
    subject: row.subject,
    provider: row.provider,
    status: row.status,
    providerMessageId: row.provider_message_id || '',
    errorMessage: row.error_message || '',
    relatedRef: row.related_ref || '',
    createdAt: row.created_at,
    sentAt: row.sent_at || null,
  };
}

function formatEmailLogDetail(row: EmailLogRow) {
  return {
    ...formatEmailLogSummary(row),
    htmlBody: row.html_body,
    textBody: row.text_body,
  };
}

async function getClientSession(c: AppContext): Promise<UserRow | null> {
  if (!hasSessionSecret(c.env)) return null;
  const cookies = parseCookies(c.req.header('cookie'));
  const payload = await verifyToken(cookies[CLIENT_COOKIE], c.env.SESSION_SECRET);
  if (!payload || payload.role !== 'client' || !payload.userId) return null;
  const user = await c.env.DB.prepare(
    'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
  )
    .bind(Number(payload.userId))
    .first<UserRow>();
  return user || null;
}

async function isAdminSession(c: AppContext): Promise<boolean> {
  if (!hasSessionSecret(c.env)) return false;
  const cookies = parseCookies(c.req.header('cookie'));
  const payload = await verifyToken(cookies[ADMIN_COOKIE], c.env.SESSION_SECRET);
  return Boolean(payload && payload.role === 'admin');
}

async function createUniqueCode(db: D1Database): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = generateVoucherCode();
    const exists = await db.prepare('SELECT 1 FROM vouchers WHERE code = ?').bind(code).first();
    if (!exists) return code;
  }
  throw new Error('Could not generate a unique voucher code.');
}

async function generateVoucherQr(code: string, origin: string): Promise<string> {
  const verifyUrl = `${origin}/studio?code=${encodeURIComponent(code)}`;
  return generateQrDataUrl(verifyUrl, '#2C2926', '#FAF8F5');
}

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Security headers and no-store on API routes (except /api/media/* which sets its own private cache header)
app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!c.req.path.startsWith('/api/media/')) {
    c.header('Cache-Control', 'no-store');
  }
});

app.onError((err, c) => {
  if (err.message === 'PAYLOAD_TOO_LARGE') {
    return c.json({ error: 'Request payload is too large (max 2 MB).' }, 413);
  }
  console.error('Worker unhandled error:', err);
  return c.json({ error: 'Internal server error.' }, 500);
});

// ========================
// HEALTH & STUDIO STATUS
// ========================
app.get('/api/health', (c) => {
  return c.json({ ok: true, studio: 'Tattoos by Helen' });
});

app.get('/api/studio/status', async (c) => {
  const settings = await getSettingsMap(c.env.DB);
  const storedSeason = settings.active_season || 'winter';
  return c.json({
    awayBannerEnabled: settings.away_banner_enabled === 'true',
    awayBannerMessage:
      settings.away_banner_message ??
      "I'm away for a couple of days. If I'm slow to message back I apologise, but I'll get to you as soon as I return. ♡",
    activeSeason: VALID_SEASONS.has(storedSeason) ? storedSeason : 'winter',
  });
});

// ========================
// AUTHENTICATED R2 MEDIA
// ========================
app.get('/api/media/*', async (c) => {
  const key = c.req.path.slice('/api/media/'.length);
  if (!key || key.includes('..') || key.startsWith('/')) {
    return c.json({ error: 'Invalid media key.' }, 400);
  }
  const parts = key.split('/');
  const category = parts[0];

  if (category === 'enq') {
    const admin = await isAdminSession(c);
    if (!admin) {
      return c.json({ error: 'Studio Desk authorisation required.' }, 401);
    }
  } else if (category === 'tattoo' || category === 'wish') {
    if (parts.length < 3) return c.json({ error: 'Not found.' }, 404);
    const ownerId = Number(parts[1]);
    if (!Number.isInteger(ownerId) || ownerId <= 0) return c.json({ error: 'Not found.' }, 404);
    const admin = await isAdminSession(c);
    if (!admin) {
      const client = await getClientSession(c);
      if (!client) {
        return c.json({ error: 'Please sign in to view this photo.' }, 401);
      }
      if (client.id !== ownerId) {
        return c.json({ error: 'You do not have permission to view this photo.' }, 403);
      }
    }
  } else {
    return c.json({ error: 'Not found.' }, 404);
  }

  const obj = await c.env.MEDIA.get(key);
  if (!obj) {
    return c.json({ error: 'Photo not found.' }, 404);
  }
  const headers = new Headers();
  headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/jpeg');
  headers.set('Cache-Control', 'private, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(obj.body, { status: 200, headers });
});

// ========================
// GIFT VOUCHERS (PUBLIC)
// ========================
app.post('/api/vouchers/order', async (c) => {
  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  if (body.acceptedTerms !== true) {
    return c.json(
      {
        error:
          'Please confirm you accept the Gift Voucher Terms & Conditions (6-month expiry, 18+ age requirement, non-transferable, no resale).',
      },
      400,
    );
  }

  const amountPence = Math.round(Number(body.amountPence));
  if (!Number.isFinite(amountPence) || amountPence < 2500 || amountPence > 50000) {
    return c.json({ error: 'Please choose a voucher value between £25 and £500.' }, 400);
  }
  const cleanRecipient = String(body.recipientName || '').trim().slice(0, 80);
  const cleanSender = String(body.senderName || '').trim().slice(0, 80);
  const cleanEmail = String(body.buyerEmail || '').trim().toLowerCase().slice(0, 120);
  const cleanPhone = String(body.buyerPhone || '').trim().slice(0, 30);
  const cleanMessage = String(body.message || '').trim().slice(0, 180);
  const cleanStyle = String(body.styleHint || 'Fine-Line & Botanical').trim().slice(0, 60);
  const cleanMethod = body.preferredPaymentMethod === 'cash' ? 'cash' : 'bank_transfer';

  if (!cleanRecipient) return c.json({ error: "Please enter the recipient's name." }, 400);
  if (!cleanSender) return c.json({ error: 'Please enter your name.' }, 400);
  if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }

  const code = await createUniqueCode(c.env.DB);
  const now = new Date();
  const nowIso = now.toISOString();
  const expires = addSixMonths(now);

  await c.env.DB.prepare(
    `INSERT INTO vouchers
      (code, amount_pence, currency, recipient_name, sender_name, buyer_email, buyer_phone, message, style_hint, status, payment_provider, created_at, expires_at, paid_at, terms_accepted_at, terms_version)
     VALUES (?, ?, 'gbp', ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, NULL, ?, '2026-v1')`,
  )
    .bind(
      code,
      amountPence,
      cleanRecipient,
      cleanSender,
      cleanEmail,
      cleanPhone,
      cleanMessage,
      cleanStyle,
      cleanMethod,
      nowIso,
      expires.toISOString(),
      nowIso,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: 'Could not submit voucher order.' }, 500);

  const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
  const origin = getOrigin(c);
  await Promise.all([
    sendVoucherOrderReceivedEmail(c.env, formattedVoucher, origin),
    sendVoucherOrderAlertToHelen(c.env, formattedVoucher, origin),
  ]);

  return c.json({ voucher: formattedVoucher, qrDataUrl: null }, 201);
});

app.get('/api/vouchers/:code/pdf', async (c) => {
  const code = normalizeVoucherCode(c.req.param('code'));
  if (!code) return c.json({ error: 'Invalid voucher code.' }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: 'No voucher found with that code.' }, 404);

  if (row.status === 'pending_payment') {
    return c.json({ error: 'Voucher PDF unlocks once Helen confirms payment receipt.' }, 409);
  }

  const pdfBytes = await generateVoucherPdfBytes(row, getOrigin(c));
  const inline = c.req.query('inline') === '1';
  const safeCode = row.code.replace(/[^A-Za-z0-9-]/g, '');
  const filename = `Tattoos-by-Helen-Voucher-${safeCode || 'Gift'}.pdf`;

  return new Response(pdfBytes as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

app.get('/api/vouchers/:code', async (c) => {
  const code = normalizeVoucherCode(c.req.param('code'));
  if (!code) return c.json({ error: 'Invalid voucher code.' }, 400);

  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: 'No voucher found with that code.' }, 404);

  const [clientUser, admin] = await Promise.all([getClientSession(c), isAdminSession(c)]);
  const includeFullEmail = Boolean(
    admin || (clientUser && clientUser.email.toLowerCase() === row.buyer_email.toLowerCase()),
  );
  const qrDataUrl =
    row.status === 'pending_payment' ? null : await generateVoucherQr(row.code, getOrigin(c));
  return c.json({
    voucher: formatVoucher(row, { includeFullEmail }),
    qrDataUrl,
  });
});

// ========================
// CLIENT AUTH & INK PASSPORT
// ========================
app.post('/api/auth/register', async (c) => {
  if (!hasSessionSecret(c.env)) {
    return c.json({ error: 'Studio security configuration is incomplete.' }, 503);
  }
  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanName = String(body.name || '').trim().slice(0, 80);
  const cleanEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const cleanPassword = String(body.password || '');

  if (!cleanName || cleanName.length < 2) return c.json({ error: 'Please enter your name.' }, 400);
  if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (cleanPassword.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .bind(cleanEmail)
    .first();
  if (existing) {
    return c.json({ error: 'An Ink Passport with that email already exists.' }, 409);
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(cleanPassword);
  const result = await c.env.DB.prepare(
    'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind(cleanName, cleanEmail, passwordHash, now)
    .run();

  const user = await c.env.DB.prepare(
    'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
  )
    .bind(Number(result.meta.last_row_id))
    .first<UserRow>();
  if (!user) return c.json({ error: 'Could not create Ink Passport.' }, 500);

  const profile = formatUserProfile(user);
  await sendPassportWelcomeEmail(c.env, profile, getOrigin(c));

  const token = await signToken({ role: 'client', userId: user.id }, c.env.SESSION_SECRET);
  c.header('Set-Cookie', buildSetCookie(CLIENT_COOKIE, token, 60 * 60 * 24 * 14, isHttps(c)));
  return c.json({ user: profile }, 201);
});

app.post('/api/auth/login', async (c) => {
  if (!hasSessionSecret(c.env)) {
    return c.json({ error: 'Studio security configuration is incomplete.' }, 503);
  }
  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanEmail = String(body.email || '').trim().toLowerCase();
  const cleanPassword = String(body.password || '');
  if (!cleanEmail || !cleanPassword) {
    return c.json({ error: 'Please enter your email and password.' }, 400);
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
    .bind(cleanEmail)
    .first<UserRow>();
  const valid = user ? await verifyPassword(cleanPassword, user.password_hash) : false;
  if (!user || !valid) {
    return c.json({ error: 'Incorrect email or password.' }, 401);
  }

  const token = await signToken({ role: 'client', userId: user.id }, c.env.SESSION_SECRET);
  c.header('Set-Cookie', buildSetCookie(CLIENT_COOKIE, token, 60 * 60 * 24 * 14, isHttps(c)));
  return c.json({ user: formatUserProfile(user) });
});

app.post('/api/auth/logout', (c) => {
  c.header('Set-Cookie', buildClearCookie(CLIENT_COOKIE, isHttps(c)));
  return c.json({ ok: true });
});

app.get('/api/auth/me', async (c) => {
  const user = await getClientSession(c);
  return c.json({ user: user ? formatUserProfile(user) : null });
});

async function requireClientUser(c: AppContext): Promise<UserRow | null> {
  return getClientSession(c);
}

app.get('/api/passport', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const [tattoosRes, vouchersRes, wishlistRes] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM client_tattoos WHERE user_id = ? ORDER BY tattoo_date DESC, id DESC')
      .bind(user.id)
      .all<TattooRow>(),
    c.env.DB.prepare('SELECT * FROM vouchers WHERE LOWER(buyer_email) = LOWER(?) ORDER BY created_at DESC')
      .bind(user.email)
      .all<VoucherRow>(),
    c.env.DB.prepare('SELECT * FROM client_wishlist WHERE user_id = ? ORDER BY created_at DESC, id DESC')
      .bind(user.id)
      .all<WishlistRow>(),
  ]);

  const tattoos = (tattoosRes.results || []).map(formatTattoo);
  const vouchers = (vouchersRes.results || []).map((v) => formatVoucher(v, { includeFullEmail: true }));
  const wishlist = (wishlistRes.results || []).map(formatWishlistItem);

  return c.json({
    user: formatUserProfile(user),
    tattoos,
    vouchers,
    wishlist,
    milestones: computeMilestones(tattoos.length),
    aftercareItems: DEFAULT_AFTERCARE_ITEMS,
  });
});

app.patch('/api/passport/profile', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanName =
    typeof body.name === 'string' && body.name.trim().length >= 2
      ? body.name.trim().slice(0, 80)
      : user.name;
  const cleanStyle =
    typeof body.favouriteStyle === 'string'
      ? body.favouriteStyle.trim().slice(0, 80)
      : user.favourite_style || 'Fine-Line Botanical';
  const cleanMonth =
    typeof body.birthdayMonth === 'string'
      ? body.birthdayMonth.trim().slice(0, 24)
      : user.birthday_month || '';
  const cleanNote =
    typeof body.memberNote === 'string'
      ? body.memberNote.trim().slice(0, 240)
      : user.member_note || '';
  const nextEmailOptIn =
    typeof body.emailOptIn === 'boolean'
      ? body.emailOptIn
        ? 1
        : 0
      : user.email_opt_in === undefined
        ? 1
        : user.email_opt_in;

  await c.env.DB.prepare(
    'UPDATE users SET name = ?, favourite_style = ?, birthday_month = ?, member_note = ?, email_opt_in = ? WHERE id = ?',
  )
    .bind(cleanName, cleanStyle, cleanMonth, cleanNote, nextEmailOptIn, user.id)
    .run();

  const updated = await c.env.DB.prepare(
    'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
  )
    .bind(user.id)
    .first<UserRow>();
  return c.json({ user: updated ? formatUserProfile(updated) : formatUserProfile(user) });
});

app.post('/api/passport/tattoos', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanTitle = String(body.title || '').trim().slice(0, 100);
  const cleanPlacement = String(body.placement || '').trim().slice(0, 40);
  const cleanStyle = String(body.style || 'Fine-Line').trim().slice(0, 60);
  const cleanDate = String(body.tattooDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 20);
  const cleanNotes = String(body.notes || '').trim().slice(0, 400);

  if (!cleanTitle) return c.json({ error: 'Please give your tattoo a title.' }, 400);
  if (!cleanPlacement) return c.json({ error: 'Please choose a placement.' }, 400);

  const photoUrl = body.photoDataUrl
    ? await uploadPhoto(c.env.MEDIA, `tattoo/${user.id}`, body.photoDataUrl)
    : '';

  const prevRow = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM client_tattoos WHERE user_id = ?')
    .bind(user.id)
    .first<{ cnt: number }>();
  const prevCount = Number(prevRow?.cnt || 0);
  const now = new Date().toISOString();
  const initialAftercare = JSON.stringify(DEFAULT_AFTERCARE_ITEMS.map(() => false));

  const result = await c.env.DB.prepare(
    `INSERT INTO client_tattoos
      (user_id, title, placement, style, tattoo_date, notes, verified_by_helen, aftercare_json, photo_data_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
  )
    .bind(user.id, cleanTitle, cleanPlacement, cleanStyle, cleanDate, cleanNotes, initialAftercare, photoUrl, now)
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<TattooRow>();
  const nextCount = prevCount + 1;
  const unlockedMilestone = findNewlyUnlockedMilestone(prevCount, nextCount);
  if (unlockedMilestone && user.email_opt_in !== 0) {
    await sendPassportMilestoneEmail(c.env, user, unlockedMilestone, nextCount, getOrigin(c));
  }
  return c.json({ tattoo: row ? formatTattoo(row) : null }, 201);
});

app.patch('/api/passport/tattoos/:id', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<TattooRow>();
  if (!existing) return c.json({ error: 'Tattoo entry not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const nextNotes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : existing.notes;
  const nextStyle =
    !existing.verified_by_helen && typeof body.style === 'string' && body.style.trim()
      ? body.style.trim().slice(0, 60)
      : existing.style;

  let nextPhoto = existing.photo_data_url || '';
  if (body.removePhoto === true) {
    if (existing.photo_data_url) await deletePhoto(c.env.MEDIA, existing.photo_data_url);
    nextPhoto = '';
  } else if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.trim()) {
    const raw = body.photoDataUrl.trim();
    if (raw !== existing.photo_data_url) {
      if (!parseImageDataUrl(raw)) {
        return c.json({ error: 'Photo must be a compact JPEG, PNG, or WebP image.' }, 400);
      }
      const uploaded = await uploadPhoto(c.env.MEDIA, `tattoo/${user.id}`, raw);
      if (existing.photo_data_url) await deletePhoto(c.env.MEDIA, existing.photo_data_url);
      nextPhoto = uploaded;
    }
  }

  await c.env.DB.prepare(
    'UPDATE client_tattoos SET notes = ?, style = ?, photo_data_url = ? WHERE id = ? AND user_id = ?',
  )
    .bind(nextNotes, nextStyle, nextPhoto, id, user.id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(id)
    .first<TattooRow>();
  return c.json({ tattoo: updated ? formatTattoo(updated) : null });
});

app.post('/api/passport/wishlist', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanTitle = String(body.title || '').trim().slice(0, 100);
  const cleanPlacement = String(body.placement || '').trim().slice(0, 40);
  const cleanStyle = String(body.style || 'Fine-Line Botanical').trim().slice(0, 60);
  const cleanNotes = String(body.notes || '').trim().slice(0, 280);
  if (!cleanTitle) return c.json({ error: 'Please add a short title for your idea.' }, 400);
  if (!cleanPlacement) return c.json({ error: 'Please choose a placement for your idea.' }, 400);

  const photoUrl = body.photoDataUrl
    ? await uploadPhoto(c.env.MEDIA, `wish/${user.id}`, body.photoDataUrl)
    : '';

  const now = new Date().toISOString();
  const result = await c.env.DB.prepare(
    'INSERT INTO client_wishlist (user_id, title, placement, style, notes, photo_data_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(user.id, cleanTitle, cleanPlacement, cleanStyle, cleanNotes, photoUrl, now)
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM client_wishlist WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<WishlistRow>();
  return c.json({ item: row ? formatWishlistItem(row) : null }, 201);
});

app.patch('/api/passport/wishlist/:id', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare('SELECT * FROM client_wishlist WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<WishlistRow>();
  if (!existing) return c.json({ error: 'Saved idea not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const nextTitle =
    typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 100) : existing.title;
  const nextPlacement =
    typeof body.placement === 'string' && body.placement.trim()
      ? body.placement.trim().slice(0, 40)
      : existing.placement;
  const nextStyle =
    typeof body.style === 'string' && body.style.trim() ? body.style.trim().slice(0, 60) : existing.style;
  const nextNotes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 280) : existing.notes;

  let nextPhoto = existing.photo_data_url || '';
  if (body.removePhoto === true) {
    if (existing.photo_data_url) await deletePhoto(c.env.MEDIA, existing.photo_data_url);
    nextPhoto = '';
  } else if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.trim()) {
    const raw = body.photoDataUrl.trim();
    if (raw !== existing.photo_data_url) {
      if (!parseImageDataUrl(raw)) {
        return c.json({ error: 'Photo must be a compact JPEG, PNG, or WebP image.' }, 400);
      }
      const uploaded = await uploadPhoto(c.env.MEDIA, `wish/${user.id}`, raw);
      if (existing.photo_data_url) await deletePhoto(c.env.MEDIA, existing.photo_data_url);
      nextPhoto = uploaded;
    }
  }

  await c.env.DB.prepare(
    'UPDATE client_wishlist SET title = ?, placement = ?, style = ?, notes = ?, photo_data_url = ? WHERE id = ? AND user_id = ?',
  )
    .bind(nextTitle, nextPlacement, nextStyle, nextNotes, nextPhoto, id, user.id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM client_wishlist WHERE id = ?')
    .bind(id)
    .first<WishlistRow>();
  return c.json({ item: updated ? formatWishlistItem(updated) : null });
});

app.delete('/api/passport/wishlist/:id', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare(
    'SELECT id, photo_data_url FROM client_wishlist WHERE id = ? AND user_id = ?',
  )
    .bind(id, user.id)
    .first<{ id: number; photo_data_url: string }>();
  if (!existing) return c.json({ error: 'Saved idea not found.' }, 404);

  await c.env.DB.prepare('DELETE FROM client_wishlist WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  if (existing.photo_data_url) {
    await deletePhoto(c.env.MEDIA, existing.photo_data_url);
  }
  return c.json({ ok: true });
});

app.patch('/api/passport/tattoos/:id/aftercare', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const id = Number(c.req.param('id'));
  const body = await readJsonBody<{ aftercare?: unknown }>(c);
  if (!body || !Array.isArray(body.aftercare) || body.aftercare.length !== DEFAULT_AFTERCARE_ITEMS.length) {
    return c.json({ error: 'Invalid aftercare checklist payload.' }, 400);
  }
  const existing = await c.env.DB.prepare('SELECT id FROM client_tattoos WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first();
  if (!existing) return c.json({ error: 'Tattoo entry not found.' }, 404);

  const cleanList = body.aftercare.map(Boolean);
  await c.env.DB.prepare('UPDATE client_tattoos SET aftercare_json = ? WHERE id = ? AND user_id = ?')
    .bind(JSON.stringify(cleanList), id, user.id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(id)
    .first<TattooRow>();
  return c.json({ tattoo: updated ? formatTattoo(updated) : null });
});

app.delete('/api/passport/tattoos/:id', async (c) => {
  const user = await requireClientUser(c);
  if (!user) return c.json({ error: 'Please sign in to access your Ink Passport.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare(
    'SELECT id, verified_by_helen, photo_data_url FROM client_tattoos WHERE id = ? AND user_id = ?',
  )
    .bind(id, user.id)
    .first<{ id: number; verified_by_helen: number; photo_data_url: string }>();
  if (!existing) return c.json({ error: 'Tattoo entry not found.' }, 404);
  if (existing.verified_by_helen) {
    return c.json({ error: 'Verified studio records can only be removed by Helen.' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM client_tattoos WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .run();
  if (existing.photo_data_url) {
    await deletePhoto(c.env.MEDIA, existing.photo_data_url);
  }
  return c.json({ ok: true });
});

// ========================
// PLACEMENT ENQUIRIES (PUBLIC)
// ========================
app.post('/api/enquiries', async (c) => {
  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanName = String(body.name || '').trim().slice(0, 80);
  const cleanEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const cleanPlacement = String(body.placement || '').trim().slice(0, 60);
  const cleanRef = String(body.referencePiece || '').trim().slice(0, 100);
  const cleanIdea = String(body.idea || '').trim().slice(0, 600);
  const cleanTiming = String(body.preferredTiming || 'Flexible').trim().slice(0, 80);

  if (!cleanName) return c.json({ error: 'Please enter your name.' }, 400);
  if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (!cleanPlacement) return c.json({ error: 'Please choose a placement.' }, 400);
  if (!cleanIdea || cleanIdea.length < 8) {
    return c.json({ error: 'Please tell Helen a little about your tattoo idea.' }, 400);
  }

  let photoUrl = '';
  const rawPhoto = typeof body.photoDataUrl === 'string' ? body.photoDataUrl.trim() : '';
  if (rawPhoto.startsWith('data:image/')) {
    photoUrl = await uploadPhoto(c.env.MEDIA, 'enq', rawPhoto);
  } else if (rawPhoto.startsWith('/api/media/wish/')) {
    const client = await getClientSession(c);
    if (client) {
      photoUrl = await copyWishlistPhotoToEnquiry(c.env.MEDIA, rawPhoto, client.id);
    }
  }

  const now = new Date().toISOString();
  const result = await c.env.DB.prepare(
    `INSERT INTO enquiries (name, email, placement, reference_piece, idea, preferred_timing, status, photo_data_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
  )
    .bind(cleanName, cleanEmail, cleanPlacement, cleanRef, cleanIdea, cleanTiming, photoUrl, now)
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM enquiries WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<EnquiryRow>();
  if (!row) return c.json({ error: 'Could not save enquiry.' }, 500);

  const formattedEnquiry = formatEnquiry(row);
  const origin = getOrigin(c);
  const settings = await getSettingsMap(c.env.DB);
  await Promise.all([
    sendEnquiryConfirmationEmail(
      c.env,
      formattedEnquiry,
      {
        awayEnabled: settings.away_banner_enabled === 'true',
        awayMessage: settings.away_banner_message || '',
      },
      origin,
    ),
    sendEnquiryAlertToHelen(c.env, formattedEnquiry, origin),
  ]);

  return c.json({ enquiry: formattedEnquiry }, 201);
});

// ========================
// HELEN'S STUDIO DESK (ADMIN)
// ========================
app.post('/api/admin/login', async (c) => {
  if (!hasSessionSecret(c.env) || !hasAdminPin(c.env)) {
    return c.json({ error: 'Studio security configuration is incomplete.' }, 503);
  }
  const body = await readJsonBody<{ pin?: unknown }>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const suppliedPin = body.pin ? String(body.pin).trim() : '';
  const match = suppliedPin ? await constantTimeEqual(suppliedPin, c.env.STUDIO_ADMIN_PIN!.trim()) : false;
  if (!match) {
    return c.json({ error: 'Incorrect Studio Desk PIN.' }, 401);
  }
  const token = await signToken({ role: 'admin' }, c.env.SESSION_SECRET, 1000 * 60 * 60 * 24 * 7);
  c.header('Set-Cookie', buildSetCookie(ADMIN_COOKIE, token, 60 * 60 * 24 * 7, isHttps(c)));
  return c.json({ authenticated: true });
});

app.post('/api/admin/logout', (c) => {
  c.header('Set-Cookie', buildClearCookie(ADMIN_COOKIE, isHttps(c)));
  return c.json({ ok: true });
});

app.get('/api/admin/me', async (c) => {
  return c.json({ authenticated: await isAdminSession(c) });
});

app.get('/api/admin/vouchers', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const res = await c.env.DB.prepare('SELECT * FROM vouchers ORDER BY created_at DESC').all<VoucherRow>();
  const rows = res.results || [];
  const vouchers = rows.map((r) => formatVoucher(r, { includeFullEmail: true }));
  const summary = rows.reduce(
    (acc, r) => {
      if (r.status !== 'pending_payment' && r.status !== 'void') {
        acc.totalIssuedPence += r.amount_pence;
      }
      if (r.status === 'active') acc.activeCount += 1;
      if (r.status === 'pending_payment') {
        acc.pendingCount += 1;
        acc.pendingPence += r.amount_pence;
      }
      if (r.status === 'redeemed') acc.redeemedCount += 1;
      if (r.status === 'void') acc.voidCount += 1;
      return acc;
    },
    { totalIssuedPence: 0, activeCount: 0, pendingCount: 0, pendingPence: 0, redeemedCount: 0, voidCount: 0 },
  );
  return c.json({ vouchers, summary });
});

app.get('/api/admin/vouchers/:code', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const code = normalizeVoucherCode(c.req.param('code'));
  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: `No voucher found matching "${code}".` }, 404);

  const qrDataUrl =
    row.status === 'pending_payment' ? null : await generateVoucherQr(row.code, getOrigin(c));
  return c.json({ voucher: formatVoucher(row, { includeFullEmail: true }), qrDataUrl });
});

app.post('/api/admin/vouchers/:code/confirm-payment', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const code = normalizeVoucherCode(c.req.param('code'));
  const existing = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!existing) return c.json({ error: 'Voucher order not found.' }, 404);

  const body = (await readJsonBody<{ paymentMethod?: unknown }>(c)) || {};
  const requestedMethod = body.paymentMethod ? String(body.paymentMethod) : '';
  const paymentMethod = VALID_PAYMENT_METHODS.has(requestedMethod)
    ? requestedMethod
    : existing.payment_provider;

  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = addSixMonths(now).toISOString();

  const updateRes = await c.env.DB.prepare(
    "UPDATE vouchers SET status = 'active', payment_provider = ?, paid_at = ?, expires_at = ? WHERE code = ? AND status = 'pending_payment'",
  )
    .bind(paymentMethod, nowIso, expiresIso, code)
    .run();

  if (Number(updateRes.meta.changes || 0) === 0) {
    const latest = await c.env.DB.prepare('SELECT status FROM vouchers WHERE code = ?')
      .bind(code)
      .first<{ status: string }>();
    return c.json(
      { error: `Voucher is not awaiting payment (current status: ${latest ? latest.status : existing.status}).` },
      409,
    );
  }

  const updated = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!updated) return c.json({ error: 'Voucher order not found.' }, 404);

  const formattedVoucher = formatVoucher(updated, { includeFullEmail: true });
  const origin = getOrigin(c);
  const [qrDataUrl, emailNotice] = await Promise.all([
    generateVoucherQr(updated.code, origin),
    sendVoucherActivatedEmail(c.env, formattedVoucher, origin),
  ]);
  return c.json({ voucher: formattedVoucher, qrDataUrl, emailNotice });
});

app.post('/api/admin/vouchers/:code/redeem', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const code = normalizeVoucherCode(c.req.param('code'));
  const body = (await readJsonBody<{ note?: unknown }>(c)) || {};
  const note = String(body.note || '').trim().slice(0, 240);
  const now = new Date().toISOString();

  const updateRes = await c.env.DB.prepare(
    "UPDATE vouchers SET status = 'redeemed', redeemed_at = ?, redemption_note = ? WHERE code = ? AND status = 'active' AND expires_at > ?",
  )
    .bind(now, note, code, now)
    .run();

  if (Number(updateRes.meta.changes || 0) === 0) {
    const existing = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
    if (!existing) return c.json({ error: 'Voucher code not found.' }, 404);
    if (existing.status === 'active' && existing.expires_at <= now) {
      const ukDate = new Date(existing.expires_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      return c.json(
        {
          error: `Voucher expired on ${ukDate} (maximum 6-month redemption period) and can no longer be redeemed.`,
          voucher: formatVoucher(existing, { includeFullEmail: true }),
        },
        409,
      );
    }
    if (existing.status === 'redeemed') {
      return c.json(
        {
          error: 'Voucher has already been redeemed and cannot be reused.',
          voucher: formatVoucher(existing, { includeFullEmail: true }),
        },
        409,
      );
    }
    if (existing.status === 'pending_payment') {
      return c.json(
        {
          error: 'Payment has not been confirmed for this voucher yet. Confirm payment receipt first before redeeming.',
          voucher: formatVoucher(existing, { includeFullEmail: true }),
        },
        409,
      );
    }
    if (existing.status === 'void') {
      return c.json(
        {
          error: 'Voucher has been voided and cannot be redeemed.',
          voucher: formatVoucher(existing, { includeFullEmail: true }),
        },
        409,
      );
    }
    return c.json(
      {
        error: `Voucher cannot be redeemed (status: ${existing.status}).`,
        voucher: formatVoucher(existing, { includeFullEmail: true }),
      },
      409,
    );
  }

  const updated = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!updated) return c.json({ error: 'Voucher not found.' }, 404);
  const formattedVoucher = formatVoucher(updated, { includeFullEmail: true });
  await sendVoucherRedeemedEmail(c.env, formattedVoucher, getOrigin(c));
  return c.json({ voucher: formattedVoucher });
});

app.post('/api/admin/vouchers/:code/resend-email', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const code = normalizeVoucherCode(c.req.param('code'));
  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: 'Voucher not found.' }, 404);

  const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
  const origin = getOrigin(c);
  const email =
    row.status === 'pending_payment'
      ? await sendVoucherOrderReceivedEmail(c.env, formattedVoucher, origin)
      : row.status === 'redeemed'
        ? await sendVoucherRedeemedEmail(c.env, formattedVoucher, origin)
        : await sendVoucherActivatedEmail(c.env, formattedVoucher, origin);
  return c.json({ email });
});

app.post('/api/admin/vouchers/:code/void', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const code = normalizeVoucherCode(c.req.param('code'));
  const body = (await readJsonBody<{ note?: unknown }>(c)) || {};
  const note = String(body.note || 'Voided by studio').trim().slice(0, 240);

  const updateRes = await c.env.DB.prepare(
    "UPDATE vouchers SET status = 'void', redemption_note = ? WHERE code = ? AND status IN ('active', 'pending_payment')",
  )
    .bind(note, code)
    .run();

  if (Number(updateRes.meta.changes || 0) === 0) {
    const existing = await c.env.DB.prepare('SELECT status FROM vouchers WHERE code = ?')
      .bind(code)
      .first<{ status: string }>();
    if (!existing) return c.json({ error: 'Voucher not found.' }, 404);
    return c.json(
      { error: `Only pending or active vouchers can be voided (current status: ${existing.status}).` },
      409,
    );
  }

  const updated = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  return c.json({ voucher: updated ? formatVoucher(updated, { includeFullEmail: true }) : null });
});

app.post('/api/admin/vouchers/issue', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanPayment = VALID_PAYMENT_METHODS.has(String(body.paymentMethod || ''))
    ? String(body.paymentMethod)
    : 'cash';
  const amountPence = Math.round(Number(body.amountPence));
  if (!Number.isFinite(amountPence) || amountPence < 1000 || amountPence > 100000) {
    return c.json({ error: 'Enter a valid amount between £10 and £1,000.' }, 400);
  }
  const cleanRecipient = String(body.recipientName || '').trim().slice(0, 80);
  if (!cleanRecipient) return c.json({ error: 'Recipient name is required.' }, 400);

  const code = await createUniqueCode(c.env.DB);
  const now = new Date();
  const nowIso = now.toISOString();
  const expires = addSixMonths(now);

  await c.env.DB.prepare(
    `INSERT INTO vouchers
      (code, amount_pence, currency, recipient_name, sender_name, buyer_email, buyer_phone, message, style_hint, status, payment_provider, created_at, expires_at, paid_at, terms_accepted_at, terms_version)
     VALUES (?, ?, 'gbp', ?, ?, ?, '', ?, ?, 'active', ?, ?, ?, ?, ?, '2026-v1')`,
  )
    .bind(
      code,
      amountPence,
      cleanRecipient,
      String(body.senderName || 'Tattoos by Helen Studio').trim().slice(0, 80),
      String(body.buyerEmail || '').trim().toLowerCase().slice(0, 120),
      String(body.message || '').trim().slice(0, 180),
      String(body.styleHint || 'In-Studio Gift Voucher').trim().slice(0, 60),
      cleanPayment,
      nowIso,
      expires.toISOString(),
      nowIso,
      nowIso,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM vouchers WHERE code = ?').bind(code).first<VoucherRow>();
  if (!row) return c.json({ error: 'Could not issue voucher.' }, 500);

  const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
  const origin = getOrigin(c);
  const [qrDataUrl, emailNotice] = await Promise.all([
    generateVoucherQr(code, origin),
    sendVoucherActivatedEmail(c.env, formattedVoucher, origin),
  ]);
  return c.json({ voucher: formattedVoucher, qrDataUrl, emailNotice }, 201);
});

app.get('/api/admin/clients', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  const [usersRes, tattoosRes, wishlistRes, creditsRes, apptsRes] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, name, email, favourite_style, birthday_month, member_note, phone, instagram, client_tags, studio_notes, email_opt_in, created_at FROM users ORDER BY created_at DESC',
    ).all<UserRow>(),
    c.env.DB.prepare('SELECT * FROM client_tattoos ORDER BY tattoo_date DESC, id DESC').all<TattooRow>(),
    c.env.DB.prepare('SELECT * FROM client_wishlist ORDER BY created_at DESC, id DESC').all<WishlistRow>(),
    c.env.DB.prepare(
      "SELECT LOWER(buyer_email) AS email_key, COALESCE(SUM(amount_pence), 0) AS credit FROM vouchers WHERE status = 'active' AND expires_at > ? GROUP BY LOWER(buyer_email)",
    )
      .bind(nowIso)
      .all<{ email_key: string; credit: number }>(),
    c.env.DB.prepare(
      "SELECT user_id, LOWER(client_email) AS email_key FROM appointments WHERE status = 'scheduled' AND appointment_date >= ?",
    )
      .bind(todayStr)
      .all<{ user_id: number | null; email_key: string }>(),
  ]);

  const tattoosByUser = new Map<number, ReturnType<typeof formatTattoo>[]>();
  for (const t of tattoosRes.results || []) {
    const list = tattoosByUser.get(t.user_id) || [];
    list.push(formatTattoo(t));
    tattoosByUser.set(t.user_id, list);
  }

  const wishByUser = new Map<number, ReturnType<typeof formatWishlistItem>[]>();
  for (const w of wishlistRes.results || []) {
    const list = wishByUser.get(w.user_id) || [];
    list.push(formatWishlistItem(w));
    wishByUser.set(w.user_id, list);
  }

  const creditByEmail = new Map<string, number>();
  for (const row of creditsRes.results || []) {
    creditByEmail.set(row.email_key, Number(row.credit || 0));
  }

  const appts = apptsRes.results || [];
  const clients = (usersRes.results || []).map((u) => {
    const emailLower = u.email.toLowerCase();
    const tattoos = tattoosByUser.get(u.id) || [];
    const wishlist = wishByUser.get(u.id) || [];
    const upcomingAppointmentCount = appts.filter(
      (a) => a.user_id === u.id || (a.email_key && a.email_key === emailLower),
    ).length;
    const tags = String(u.client_tags || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      id: u.id,
      name: u.name,
      email: u.email,
      memberCode: `TBH-${String(u.id).padStart(4, '0')}`,
      phone: u.phone || '',
      instagram: u.instagram || '',
      clientTags: tags,
      studioNotes: u.studio_notes || '',
      favouriteStyle: u.favourite_style || 'Fine-Line Botanical',
      birthdayMonth: u.birthday_month || '',
      memberNote: u.member_note || '',
      createdAt: u.created_at,
      tattooCount: tattoos.length,
      activeVoucherCreditPence: creditByEmail.get(emailLower) || 0,
      upcomingAppointmentCount,
      tattoos,
      wishlist,
    };
  });

  return c.json({ clients });
});

app.post('/api/admin/clients', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanName = String(body.name || '').trim().slice(0, 80);
  const cleanEmail = String(body.email || '').trim().toLowerCase().slice(0, 120);
  if (!cleanName || cleanName.length < 2) return c.json({ error: 'Client name is required.' }, 400);
  if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .bind(cleanEmail)
    .first();
  if (existing) return c.json({ error: 'A client with that email already exists.' }, 409);

  const tagsStr = Array.isArray(body.clientTags)
    ? body.clientTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',')
    : String(body.clientTags || '').slice(0, 160);
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(randomHex(24));

  const result = await c.env.DB.prepare(
    'INSERT INTO users (name, email, password_hash, phone, instagram, client_tags, studio_notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      cleanName,
      cleanEmail,
      passwordHash,
      String(body.phone || '').trim().slice(0, 40),
      String(body.instagram || '').trim().slice(0, 60),
      tagsStr,
      String(body.studioNotes || '').trim().slice(0, 500),
      now,
    )
    .run();

  return c.json({ id: Number(result.meta.last_row_id) }, 201);
});

app.patch('/api/admin/clients/:userId', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const userId = Number(c.req.param('userId'));
  const existing = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRow>();
  if (!existing) return c.json({ error: 'Client not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const nextName =
    typeof body.name === 'string' && body.name.trim().length >= 2 ? body.name.trim().slice(0, 80) : existing.name;
  const nextPhone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : existing.phone || '';
  const nextIg =
    typeof body.instagram === 'string' ? body.instagram.trim().slice(0, 60) : existing.instagram || '';
  const nextTags = Array.isArray(body.clientTags)
    ? body.clientTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',')
    : typeof body.clientTags === 'string'
      ? body.clientTags.trim().slice(0, 160)
      : existing.client_tags || '';
  const nextNotes =
    typeof body.studioNotes === 'string' ? body.studioNotes.trim().slice(0, 600) : existing.studio_notes || '';

  await c.env.DB.prepare(
    'UPDATE users SET name = ?, phone = ?, instagram = ?, client_tags = ?, studio_notes = ? WHERE id = ?',
  )
    .bind(nextName, nextPhone, nextIg, nextTags, nextNotes, userId)
    .run();
  return c.json({ ok: true });
});

app.delete('/api/admin/clients/:userId', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const userId = Number(c.req.param('userId'));
  const [tattooPhotos, wishPhotos] = await Promise.all([
    c.env.DB.prepare("SELECT photo_data_url FROM client_tattoos WHERE user_id = ? AND photo_data_url != ''")
      .bind(userId)
      .all<{ photo_data_url: string }>(),
    c.env.DB.prepare("SELECT photo_data_url FROM client_wishlist WHERE user_id = ? AND photo_data_url != ''")
      .bind(userId)
      .all<{ photo_data_url: string }>(),
  ]);

  const r = await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
  if (Number(r.meta.changes || 0) === 0) return c.json({ error: 'Client not found.' }, 404);

  const urls = [
    ...(tattooPhotos.results || []).map((x) => x.photo_data_url),
    ...(wishPhotos.results || []).map((x) => x.photo_data_url),
  ];
  await Promise.all(urls.map((url) => deletePhoto(c.env.MEDIA, url)));
  return c.json({ ok: true });
});

app.get('/api/admin/appointments', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const res = await c.env.DB.prepare(
    'SELECT * FROM appointments ORDER BY appointment_date ASC, appointment_time ASC, id DESC',
  ).all<AppointmentRow>();
  return c.json({ appointments: (res.results || []).map(formatAppointment) });
});

app.post('/api/admin/appointments', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanName = String(body.clientName || '').trim().slice(0, 80);
  const cleanTitle = String(body.title || '').trim().slice(0, 100);
  const cleanDate = String(body.appointmentDate || '').trim().slice(0, 20);
  if (!cleanName || !cleanTitle || !cleanDate) {
    return c.json({ error: 'Client name, piece title, and date are required.' }, 400);
  }

  const clientEmail = String(body.clientEmail || '').trim().toLowerCase().slice(0, 120);
  let resolvedUserId = body.userId ? Number(body.userId) : null;
  if (!resolvedUserId && clientEmail) {
    const matched = await c.env.DB.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .bind(clientEmail)
      .first<{ id: number }>();
    if (matched) resolvedUserId = matched.id;
  }

  const enquiryId = body.enquiryId ? Number(body.enquiryId) : null;
  const now = new Date().toISOString();
  const result = await c.env.DB.prepare(
    `INSERT INTO appointments
      (user_id, enquiry_id, client_name, client_email, client_phone, title, placement, appointment_date, appointment_time, duration_mins, price_pence, deposit_pence, deposit_paid, status, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
  )
    .bind(
      resolvedUserId,
      enquiryId,
      cleanName,
      clientEmail,
      String(body.clientPhone || '').trim().slice(0, 40),
      cleanTitle,
      String(body.placement || 'forearm-botanical').trim().slice(0, 40),
      cleanDate,
      String(body.appointmentTime || '11:00').trim().slice(0, 10),
      Math.max(15, Math.min(600, Math.round(Number(body.durationMins) || 90))),
      Math.max(0, Math.round(Number(body.pricePence) || 0)),
      Math.max(0, Math.round(Number(body.depositPence) || 0)),
      body.depositPaid ? 1 : 0,
      String(body.notes || '').trim().slice(0, 400),
      now,
    )
    .run();

  if (enquiryId) {
    await c.env.DB.prepare("UPDATE enquiries SET status = 'booked' WHERE id = ?").bind(enquiryId).run();
  }

  const row = await c.env.DB.prepare('SELECT * FROM appointments WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<AppointmentRow>();
  if (!row) return c.json({ error: 'Could not create appointment.' }, 500);

  const formattedAppt = formatAppointment(row);
  if (formattedAppt.clientEmail) {
    await sendAppointmentBookedEmail(c.env, formattedAppt, getOrigin(c));
  }
  return c.json({ appointment: formattedAppt }, 201);
});

app.patch('/api/admin/appointments/:id', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare('SELECT * FROM appointments WHERE id = ?')
    .bind(id)
    .first<AppointmentRow>();
  if (!existing) return c.json({ error: 'Booking not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const validStatuses = new Set(['scheduled', 'completed', 'cancelled', 'no_show']);
  const nextStatus =
    typeof body.status === 'string' && validStatuses.has(body.status) ? body.status : existing.status;
  const nextDepPaid =
    typeof body.depositPaid === 'boolean' ? (body.depositPaid ? 1 : 0) : existing.deposit_paid;
  const nextDate =
    typeof body.appointmentDate === 'string' && body.appointmentDate.trim()
      ? body.appointmentDate.trim().slice(0, 20)
      : existing.appointment_date;
  const nextTime =
    typeof body.appointmentTime === 'string' && body.appointmentTime.trim()
      ? body.appointmentTime.trim().slice(0, 10)
      : existing.appointment_time;
  const nextDur =
    body.durationMins !== undefined
      ? Math.max(15, Math.min(600, Math.round(Number(body.durationMins) || 90)))
      : existing.duration_mins;
  const nextPrice =
    body.pricePence !== undefined
      ? Math.max(0, Math.round(Number(body.pricePence) || 0))
      : existing.price_pence;
  const nextDep =
    body.depositPence !== undefined
      ? Math.max(0, Math.round(Number(body.depositPence) || 0))
      : existing.deposit_pence;
  const nextNotes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : existing.notes;

  await c.env.DB.prepare(
    'UPDATE appointments SET status = ?, deposit_paid = ?, appointment_date = ?, appointment_time = ?, duration_mins = ?, price_pence = ?, deposit_pence = ?, notes = ? WHERE id = ?',
  )
    .bind(nextStatus, nextDepPaid, nextDate, nextTime, nextDur, nextPrice, nextDep, nextNotes, id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM appointments WHERE id = ?')
    .bind(id)
    .first<AppointmentRow>();
  if (!updated) return c.json({ error: 'Booking not found.' }, 404);

  const formattedAppt = formatAppointment(updated);
  if (formattedAppt.clientEmail) {
    const origin = getOrigin(c);
    if (existing.status !== 'completed' && nextStatus === 'completed') {
      await sendAppointmentUpdatedEmail(c.env, formattedAppt, { changeType: 'completed' }, origin);
    } else if (existing.status !== 'cancelled' && nextStatus === 'cancelled') {
      await sendAppointmentUpdatedEmail(c.env, formattedAppt, { changeType: 'cancelled' }, origin);
    } else if (
      nextStatus === 'scheduled' &&
      (existing.appointment_date !== nextDate || existing.appointment_time !== nextTime)
    ) {
      await sendAppointmentUpdatedEmail(c.env, formattedAppt, { changeType: 'rescheduled' }, origin);
    }
  }
  return c.json({ appointment: formattedAppt });
});

app.delete('/api/admin/appointments/:id', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const r = await c.env.DB.prepare('DELETE FROM appointments WHERE id = ?').bind(id).run();
  if (Number(r.meta.changes || 0) === 0) return c.json({ error: 'Booking not found.' }, 404);
  return c.json({ ok: true });
});

app.post('/api/admin/clients/:userId/tattoos', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const userId = Number(c.req.param('userId'));
  const user = await c.env.DB.prepare('SELECT id, name, email, email_opt_in FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: number; name: string; email: string; email_opt_in: number }>();
  if (!user) return c.json({ error: 'Client not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const cleanTitle = String(body.title || '').trim().slice(0, 100);
  const cleanPlacement = String(body.placement || '').trim().slice(0, 40);
  if (!cleanTitle || !cleanPlacement) {
    return c.json({ error: 'Title and placement are required.' }, 400);
  }

  const prevRow = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM client_tattoos WHERE user_id = ?')
    .bind(userId)
    .first<{ cnt: number }>();
  const prevCount = Number(prevRow?.cnt || 0);
  const now = new Date().toISOString();

  const result = await c.env.DB.prepare(
    `INSERT INTO client_tattoos
      (user_id, title, placement, style, tattoo_date, notes, verified_by_helen, aftercare_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  )
    .bind(
      userId,
      cleanTitle,
      cleanPlacement,
      String(body.style || 'Fine-Line').trim().slice(0, 60),
      String(body.tattooDate || now.slice(0, 10)).trim().slice(0, 20),
      String(body.notes || '').trim().slice(0, 400),
      JSON.stringify(DEFAULT_AFTERCARE_ITEMS.map(() => false)),
      now,
    )
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(Number(result.meta.last_row_id))
    .first<TattooRow>();
  if (!row) return c.json({ error: 'Could not log tattoo.' }, 500);

  const formattedTattoo = formatTattoo(row);
  if (user.email_opt_in !== 0) {
    const origin = getOrigin(c);
    await sendPassportTattooUpdateEmail(c.env, user, formattedTattoo, { mode: 'logged' }, origin);
    const nextCount = prevCount + 1;
    const unlockedMilestone = findNewlyUnlockedMilestone(prevCount, nextCount);
    if (unlockedMilestone) {
      await sendPassportMilestoneEmail(c.env, user, unlockedMilestone, nextCount, origin);
    }
  }
  return c.json({ tattoo: formattedTattoo }, 201);
});

app.patch('/api/admin/tattoos/:id/verify', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(id)
    .first<TattooRow>();
  if (!existing) return c.json({ error: 'Tattoo record not found.' }, 404);

  await c.env.DB.prepare('UPDATE client_tattoos SET verified_by_helen = 1 WHERE id = ?').bind(id).run();
  const updated = await c.env.DB.prepare('SELECT * FROM client_tattoos WHERE id = ?')
    .bind(id)
    .first<TattooRow>();
  if (!updated) return c.json({ error: 'Tattoo record not found.' }, 404);

  const formattedTattoo = formatTattoo(updated);
  if (!existing.verified_by_helen) {
    const client = await c.env.DB.prepare('SELECT id, name, email, email_opt_in FROM users WHERE id = ?')
      .bind(existing.user_id)
      .first<{ id: number; name: string; email: string; email_opt_in: number }>();
    if (client && client.email_opt_in !== 0) {
      await sendPassportTattooUpdateEmail(c.env, client, formattedTattoo, { mode: 'verified' }, getOrigin(c));
    }
  }
  return c.json({ tattoo: formattedTattoo });
});

app.get('/api/admin/enquiries', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const res = await c.env.DB.prepare('SELECT * FROM enquiries ORDER BY created_at DESC').all<EnquiryRow>();
  return c.json({ enquiries: (res.results || []).map(formatEnquiry) });
});

app.patch('/api/admin/enquiries/:id', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const existing = await c.env.DB.prepare('SELECT * FROM enquiries WHERE id = ?')
    .bind(id)
    .first<EnquiryRow>();
  if (!existing) return c.json({ error: 'Enquiry not found.' }, 404);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const nextStatus =
    typeof body.status === 'string' && ['new', 'replied', 'booked'].includes(body.status)
      ? body.status
      : existing.status;
  const nextNotes =
    typeof body.adminNotes === 'string' ? body.adminNotes.trim().slice(0, 500) : existing.admin_notes || '';
  const nextQuote =
    body.quotedPence !== undefined
      ? Math.max(0, Math.round(Number(body.quotedPence) || 0))
      : Number(existing.quoted_pence || 0);

  await c.env.DB.prepare('UPDATE enquiries SET status = ?, admin_notes = ?, quoted_pence = ? WHERE id = ?')
    .bind(nextStatus, nextNotes, nextQuote, id)
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM enquiries WHERE id = ?').bind(id).first<EnquiryRow>();
  return c.json({ enquiry: row ? formatEnquiry(row) : null });
});

app.put('/api/admin/settings', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const body = await readJsonBody<Record<string, unknown>>(c);
  if (!body) return c.json({ error: 'Invalid JSON request.' }, 400);

  const updates: Promise<void>[] = [];
  if (typeof body.awayBannerEnabled === 'boolean') {
    updates.push(setSetting(c.env.DB, 'away_banner_enabled', body.awayBannerEnabled ? 'true' : 'false'));
  }
  if (typeof body.awayBannerMessage === 'string') {
    updates.push(setSetting(c.env.DB, 'away_banner_message', body.awayBannerMessage.trim().slice(0, 260)));
  }
  if (typeof body.activeSeason === 'string') {
    const cleanSeason = body.activeSeason.trim().toLowerCase();
    if (!VALID_SEASONS.has(cleanSeason)) {
      return c.json({ error: 'Invalid season. Choose winter, spring, summer, or autumn.' }, 400);
    }
    updates.push(setSetting(c.env.DB, 'active_season', cleanSeason));
  }
  if (typeof body.emailFromName === 'string' && body.emailFromName.trim()) {
    updates.push(setSetting(c.env.DB, 'email_from_name', body.emailFromName.trim().slice(0, 80)));
  }
  if (typeof body.emailFromEmail === 'string' && EMAIL_RE.test(body.emailFromEmail.trim())) {
    updates.push(setSetting(c.env.DB, 'email_from_email', body.emailFromEmail.trim().toLowerCase().slice(0, 120)));
  }
  if (typeof body.emailReplyTo === 'string' && EMAIL_RE.test(body.emailReplyTo.trim())) {
    updates.push(setSetting(c.env.DB, 'email_reply_to', body.emailReplyTo.trim().toLowerCase().slice(0, 120)));
  }
  if (typeof body.emailStudioNotify === 'string' && EMAIL_RE.test(body.emailStudioNotify.trim())) {
    updates.push(setSetting(c.env.DB, 'email_studio_notify', body.emailStudioNotify.trim().toLowerCase().slice(0, 120)));
  }
  if (typeof body.emailAutoVouchers === 'boolean') {
    updates.push(setSetting(c.env.DB, 'email_auto_vouchers', body.emailAutoVouchers ? 'true' : 'false'));
  }
  if (typeof body.emailAutoPassport === 'boolean') {
    updates.push(setSetting(c.env.DB, 'email_auto_passport', body.emailAutoPassport ? 'true' : 'false'));
  }
  if (typeof body.emailAutoBookings === 'boolean') {
    updates.push(setSetting(c.env.DB, 'email_auto_bookings', body.emailAutoBookings ? 'true' : 'false'));
  }
  if (typeof body.emailNotifyHelen === 'boolean') {
    updates.push(setSetting(c.env.DB, 'email_notify_helen', body.emailNotifyHelen ? 'true' : 'false'));
  }

  await Promise.all(updates);

  const [awayEnabled, awayMessage, activeSeason, emailConfig] = await Promise.all([
    getSetting(c.env.DB, 'away_banner_enabled', 'false'),
    getSetting(c.env.DB, 'away_banner_message', ''),
    getSetting(c.env.DB, 'active_season', 'winter'),
    getEmailConfig(c.env),
  ]);

  return c.json({
    awayBannerEnabled: awayEnabled === 'true',
    awayBannerMessage: awayMessage,
    activeSeason,
    emailConfig,
  });
});

// ========================
// AUTOMATED EMAIL OUTBOX & LOGS (ADMIN)
// ========================
app.get('/api/admin/emails', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const [rowsRes, countsRes, config] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, event_type, category, recipient_email, recipient_name, subject, provider, status, provider_message_id, error_message, related_ref, created_at, sent_at FROM email_logs ORDER BY id DESC LIMIT 100',
    ).all<Omit<EmailLogRow, 'html_body' | 'text_body'>>(),
    c.env.DB.prepare('SELECT status, COUNT(*) AS cnt FROM email_logs GROUP BY status').all<{
      status: string;
      cnt: number;
    }>(),
    getEmailConfig(c.env),
  ]);

  const summary = { total: 0, sent: 0, preview: 0, failed: 0 };
  for (const r of countsRes.results || []) {
    const cnt = Number(r.cnt || 0);
    summary.total += cnt;
    if (r.status === 'sent') summary.sent += cnt;
    else if (r.status === 'preview') summary.preview += cnt;
    else if (r.status === 'failed') summary.failed += cnt;
  }

  return c.json({
    emails: (rowsRes.results || []).map(formatEmailLogSummary),
    summary,
    config,
  });
});

app.get('/api/admin/emails/:id', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const row = await c.env.DB.prepare('SELECT * FROM email_logs WHERE id = ?')
    .bind(id)
    .first<EmailLogRow>();
  if (!row) return c.json({ error: 'Email log not found.' }, 404);
  return c.json({ email: formatEmailLogDetail(row) });
});

app.post('/api/admin/emails/:id/resend', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const id = Number(c.req.param('id'));
  const result = await resendEmailById(c.env, id);
  if (!result) return c.json({ error: 'Email log not found.' }, 404);
  return c.json({ email: result });
});

app.post('/api/admin/emails/test', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const body = (await readJsonBody<{ toEmail?: unknown }>(c)) || {};
  const toEmail = typeof body.toEmail === 'string' ? body.toEmail.trim() : '';
  const result = await sendTestStudioEmail(c.env, toEmail, getOrigin(c));
  if (result.skipped) {
    return c.json({ error: 'Please enter a valid recipient email address (not ending in .local).' }, 400);
  }
  return c.json({ email: result }, 201);
});

app.get('/api/admin/network-info', async (c) => {
  if (!(await isAdminSession(c))) return c.json({ error: 'Studio Desk authorisation required.' }, 401);

  const origin = getOrigin(c);
  const studioUrl = `${origin}/studio`;
  const homeUrl = `${origin}/`;
  const qrDataUrl = await generateQrDataUrl(studioUrl, '#244B3C', '#FAF8F5');
  return c.json({
    lanIp: null,
    port: isHttps(c) ? 443 : 80,
    studioUrl,
    homeUrl,
    qrDataUrl,
  });
});

export default app;
