import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import {
  ADMIN_COOKIE,
  CLIENT_COOKIE,
  clearCookie,
  constantTimeEqual,
  generateVoucherCode,
  hashPassword,
  maskEmail,
  normalizeVoucherCode,
  parseCookies,
  setCookie,
  signToken,
  verifyPassword,
  verifyToken,
} from './auth.mjs';
import { DEFAULT_AFTERCARE_ITEMS, addSixMonths, db, getSetting, setSetting } from './db.mjs';
import {
  getEmailConfig,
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
} from './mailer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT || 3001);
const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');
const STUDIO_ADMIN_PIN = (process.env.STUDIO_ADMIN_PIN || 'helen2026').trim();

const app = express();

function getOriginFromReq(req) {
  const origin = req.headers.origin;
  if (origin && typeof origin === 'string' && /^https?:\/\//.test(origin)) {
    return origin.replace(/\/$/, '');
  }
  return PUBLIC_ORIGIN;
}

function formatUserProfile(row) {
  if (!row) return null;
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

function getClientSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const payload = verifyToken(cookies[CLIENT_COOKIE]);
  if (!payload || payload.role !== 'client' || !payload.userId) return null;
  const user = db
    .prepare(
      'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
    )
    .get(Number(payload.userId));
  return user || null;
}

function isAdminSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const payload = verifyToken(cookies[ADMIN_COOKIE]);
  return Boolean(payload && payload.role === 'admin');
}

function requireClient(req, res, next) {
  const user = getClientSession(req);
  if (!user) {
    return res.status(401).json({ error: 'Please sign in to access your Ink Passport.' });
  }
  req.clientUser = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!isAdminSession(req)) {
    return res.status(401).json({ error: 'Studio Desk authorisation required.' });
  }
  next();
}

function createUniqueCode() {
  for (let i = 0; i < 12; i++) {
    const code = generateVoucherCode();
    const exists = db.prepare('SELECT 1 FROM vouchers WHERE code = ?').get(code);
    if (!exists) return code;
  }
  throw new Error('Could not generate a unique voucher code.');
}

async function generateVoucherQr(code, origin) {
  const verifyUrl = `${origin}/studio?code=${encodeURIComponent(code)}`;
  return QRCode.toDataURL(verifyUrl, {
    width: 280,
    margin: 2,
    color: {
      dark: '#2C2926',
      light: '#FAF8F5',
    },
  });
}

function formatVoucher(row, { includeFullEmail = false } = {}) {
  if (!row) return null;
  const out = {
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
  return out;
}

function formatTattoo(row) {
  let aftercare = DEFAULT_AFTERCARE_ITEMS.map(() => false);
  try {
    const parsed = JSON.parse(row.aftercare_json || '[]');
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

function formatWishlistItem(row) {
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

function formatEnquiry(row) {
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

function formatAppointment(row) {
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

function computeMilestones(count) {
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

function findNewlyUnlockedMilestone(previousCount, nextCount) {
  const unlocked = computeMilestones(nextCount);
  return unlocked.find((m) => m.achieved && previousCount < m.count && nextCount >= m.count) || null;
}

function formatEmailLogSummary(row) {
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

function formatEmailLogDetail(row) {
  return {
    ...formatEmailLogSummary(row),
    htmlBody: row.html_body,
    textBody: row.text_body,
  };
}

app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, studio: 'Tattoos by Helen' });
});

const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'autumn']);
const VALID_PAYMENT_METHODS = new Set(['cash', 'card_in_studio', 'bank_transfer', 'complimentary', 'in_studio']);

// Public studio info
app.get('/api/studio/status', (_req, res) => {
  const storedSeason = getSetting('active_season', 'winter');
  res.json({
    awayBannerEnabled: getSetting('away_banner_enabled', 'false') === 'true',
    awayBannerMessage: getSetting(
      'away_banner_message',
      "I'm away for a couple of days. If I'm slow to message back I apologise, but I'll get to you as soon as I return. ♡",
    ),
    activeSeason: VALID_SEASONS.has(storedSeason) ? storedSeason : 'winter',
  });
});

// ========================
// GIFT VOUCHERS (PUBLIC)
// ========================
app.post('/api/vouchers/order', async (req, res) => {
  try {
    const {
      amountPence: rawAmount,
      recipientName,
      senderName,
      buyerEmail,
      buyerPhone = '',
      message = '',
      styleHint = 'Fine-Line & Botanical',
      preferredPaymentMethod = 'bank_transfer',
      acceptedTerms,
    } = req.body || {};

    if (acceptedTerms !== true) {
      return res.status(400).json({
        error:
          'Please confirm you accept the Gift Voucher Terms & Conditions (6-month expiry, 18+ age requirement, non-transferable, no resale).',
      });
    }

    const amountPence = Math.round(Number(rawAmount));
    if (!Number.isFinite(amountPence) || amountPence < 2500 || amountPence > 50000) {
      return res.status(400).json({ error: 'Please choose a voucher value between £25 and £500.' });
    }
    const cleanRecipient = String(recipientName || '').trim().slice(0, 80);
    const cleanSender = String(senderName || '').trim().slice(0, 80);
    const cleanEmail = String(buyerEmail || '').trim().toLowerCase().slice(0, 120);
    const cleanPhone = String(buyerPhone || '').trim().slice(0, 30);
    const cleanMessage = String(message || '').trim().slice(0, 180);
    const cleanStyle = String(styleHint || 'Fine-Line & Botanical').trim().slice(0, 60);
    const cleanMethod = preferredPaymentMethod === 'cash' ? 'cash' : 'bank_transfer';

    if (!cleanRecipient) {
      return res.status(400).json({ error: "Please enter the recipient's name." });
    }
    if (!cleanSender) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const code = createUniqueCode();
    const now = new Date();
    const nowIso = now.toISOString();
    const expires = addSixMonths(now);

    db.prepare(`
      INSERT INTO vouchers
        (code, amount_pence, currency, recipient_name, sender_name, buyer_email, buyer_phone, message, style_hint, status, payment_provider, created_at, expires_at, paid_at, terms_accepted_at, terms_version)
      VALUES (?, ?, 'gbp', ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, NULL, ?, '2026-v1')
    `).run(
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
    );

    const row = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
    const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
    const origin = getOriginFromReq(req);
    await sendVoucherOrderReceivedEmail(formattedVoucher, origin);
    await sendVoucherOrderAlertToHelen(formattedVoucher, origin);
    return res.status(201).json({
      voucher: formattedVoucher,
      qrDataUrl: null,
    });
  } catch (err) {
    console.error('Voucher order error:', err);
    return res.status(500).json({ error: 'Could not submit voucher order. Please try again.' });
  }
});

app.get('/api/vouchers/:code', async (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  if (!code) {
    return res.status(400).json({ error: 'Invalid voucher code.' });
  }
  const row = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  if (!row) {
    return res.status(404).json({ error: 'No voucher found with that code.' });
  }
  const clientUser = getClientSession(req);
  const admin = isAdminSession(req);
  const includeFullEmail = Boolean(
    admin || (clientUser && clientUser.email.toLowerCase() === row.buyer_email.toLowerCase()),
  );
  const qrDataUrl =
    row.status === 'pending_payment' ? null : await generateVoucherQr(row.code, getOriginFromReq(req));
  return res.json({
    voucher: formatVoucher(row, { includeFullEmail }),
    qrDataUrl,
  });
});

// ========================
// CLIENT AUTH & INK PASSPORT
// ========================
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 80);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 120);
  const cleanPassword = String(password || '');

  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'An Ink Passport with that email already exists.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare('INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(cleanName, cleanEmail, hashPassword(cleanPassword), now);

  const user = db
    .prepare(
      'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
    )
    .get(Number(result.lastInsertRowid));

  const profile = formatUserProfile(user);
  await sendPassportWelcomeEmail(profile, getOriginFromReq(req));

  const token = signToken({ role: 'client', userId: user.id });
  setCookie(res, CLIENT_COOKIE, token, 60 * 60 * 24 * 14);
  return res.status(201).json({
    user: profile,
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !cleanPassword) {
    return res.status(400).json({ error: 'Please enter your email and password.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  if (!user || !verifyPassword(cleanPassword, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }

  const token = signToken({ role: 'client', userId: user.id });
  setCookie(res, CLIENT_COOKIE, token, 60 * 60 * 24 * 14);
  return res.json({
    user: formatUserProfile(user),
  });
});

app.post('/api/auth/logout', (_req, res) => {
  clearCookie(res, CLIENT_COOKIE);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = getClientSession(req);
  if (!user) return res.json({ user: null });
  return res.json({
    user: formatUserProfile(user),
  });
});

app.get('/api/passport', requireClient, (req, res) => {
  const user = req.clientUser;
  const tattoos = db
    .prepare('SELECT * FROM client_tattoos WHERE user_id = ? ORDER BY tattoo_date DESC, id DESC')
    .all(user.id)
    .map(formatTattoo);

  const vouchers = db
    .prepare('SELECT * FROM vouchers WHERE LOWER(buyer_email) = LOWER(?) ORDER BY created_at DESC')
    .all(user.email)
    .map((v) => formatVoucher(v, { includeFullEmail: true }));

  const wishlist = db
    .prepare('SELECT * FROM client_wishlist WHERE user_id = ? ORDER BY created_at DESC, id DESC')
    .all(user.id)
    .map(formatWishlistItem);

  return res.json({
    user: formatUserProfile(user),
    tattoos,
    vouchers,
    wishlist,
    milestones: computeMilestones(tattoos.length),
    aftercareItems: DEFAULT_AFTERCARE_ITEMS,
  });
});

app.patch('/api/passport/profile', requireClient, (req, res) => {
  const { name, favouriteStyle, birthdayMonth, memberNote, emailOptIn } = req.body || {};
  const cleanName = typeof name === 'string' && name.trim().length >= 2
    ? name.trim().slice(0, 80)
    : req.clientUser.name;
  const cleanStyle = typeof favouriteStyle === 'string'
    ? favouriteStyle.trim().slice(0, 80)
    : req.clientUser.favourite_style || 'Fine-Line Botanical';
  const cleanMonth = typeof birthdayMonth === 'string'
    ? birthdayMonth.trim().slice(0, 24)
    : req.clientUser.birthday_month || '';
  const cleanNote = typeof memberNote === 'string'
    ? memberNote.trim().slice(0, 240)
    : req.clientUser.member_note || '';
  const nextEmailOptIn =
    typeof emailOptIn === 'boolean'
      ? emailOptIn
        ? 1
        : 0
      : req.clientUser.email_opt_in === undefined
        ? 1
        : req.clientUser.email_opt_in;

  db.prepare(
    'UPDATE users SET name = ?, favourite_style = ?, birthday_month = ?, member_note = ?, email_opt_in = ? WHERE id = ?',
  ).run(cleanName, cleanStyle, cleanMonth, cleanNote, nextEmailOptIn, req.clientUser.id);

  const updated = db
    .prepare(
      'SELECT id, name, email, favourite_style, birthday_month, member_note, email_opt_in, created_at FROM users WHERE id = ?',
    )
    .get(req.clientUser.id);
  return res.json({ user: formatUserProfile(updated) });
});

function sanitizePhotoDataUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return '';
  }
  // Cap at ~600 KB base64 payload (~450 KB binary)
  if (trimmed.length > 620_000) {
    return '';
  }
  return trimmed;
}

app.post('/api/passport/tattoos', requireClient, async (req, res) => {
  const { title, placement, style = 'Fine-Line', tattooDate, notes = '', photoDataUrl = '' } = req.body || {};
  const cleanTitle = String(title || '').trim().slice(0, 100);
  const cleanPlacement = String(placement || '').trim().slice(0, 40);
  const cleanStyle = String(style || 'Fine-Line').trim().slice(0, 60);
  const cleanDate = String(tattooDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 20);
  const cleanNotes = String(notes || '').trim().slice(0, 400);
  const cleanPhoto = sanitizePhotoDataUrl(photoDataUrl);

  if (!cleanTitle) {
    return res.status(400).json({ error: 'Please give your tattoo a title.' });
  }
  if (!cleanPlacement) {
    return res.status(400).json({ error: 'Please choose a placement.' });
  }

  const prevCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM client_tattoos WHERE user_id = ?')
    .get(req.clientUser.id).cnt;
  const now = new Date().toISOString();
  const initialAftercare = JSON.stringify(DEFAULT_AFTERCARE_ITEMS.map(() => false));
  const result = db
    .prepare(`
      INSERT INTO client_tattoos
        (user_id, title, placement, style, tattoo_date, notes, verified_by_helen, aftercare_json, photo_data_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `)
    .run(
      req.clientUser.id,
      cleanTitle,
      cleanPlacement,
      cleanStyle,
      cleanDate,
      cleanNotes,
      initialAftercare,
      cleanPhoto,
      now,
    );

  const row = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(Number(result.lastInsertRowid));
  const nextCount = prevCount + 1;
  const unlockedMilestone = findNewlyUnlockedMilestone(prevCount, nextCount);
  if (unlockedMilestone && req.clientUser.email_opt_in !== 0) {
    await sendPassportMilestoneEmail(req.clientUser, unlockedMilestone, nextCount, getOriginFromReq(req));
  }
  return res.status(201).json({ tattoo: formatTattoo(row) });
});

app.patch('/api/passport/tattoos/:id', requireClient, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM client_tattoos WHERE id = ? AND user_id = ?')
    .get(id, req.clientUser.id);
  if (!existing) {
    return res.status(404).json({ error: 'Tattoo entry not found.' });
  }
  const { notes, style, photoDataUrl, removePhoto } = req.body || {};
  const nextNotes = typeof notes === 'string' ? notes.trim().slice(0, 400) : existing.notes;
  const nextStyle =
    !existing.verified_by_helen && typeof style === 'string' && style.trim()
      ? style.trim().slice(0, 60)
      : existing.style;
  let nextPhoto = existing.photo_data_url || '';
  if (removePhoto === true) {
    nextPhoto = '';
  } else if (typeof photoDataUrl === 'string' && photoDataUrl.trim()) {
    const safe = sanitizePhotoDataUrl(photoDataUrl);
    if (!safe) {
      return res.status(400).json({ error: 'Photo must be a compact JPEG, PNG, or WebP image.' });
    }
    nextPhoto = safe;
  }

  db.prepare('UPDATE client_tattoos SET notes = ?, style = ?, photo_data_url = ? WHERE id = ? AND user_id = ?').run(
    nextNotes,
    nextStyle,
    nextPhoto,
    id,
    req.clientUser.id,
  );
  const updated = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(id);
  return res.json({ tattoo: formatTattoo(updated) });
});

app.post('/api/passport/wishlist', requireClient, (req, res) => {
  const { title, placement, style = 'Fine-Line Botanical', notes = '', photoDataUrl = '' } = req.body || {};
  const cleanTitle = String(title || '').trim().slice(0, 100);
  const cleanPlacement = String(placement || '').trim().slice(0, 40);
  const cleanStyle = String(style || 'Fine-Line Botanical').trim().slice(0, 60);
  const cleanNotes = String(notes || '').trim().slice(0, 280);
  const cleanPhoto = sanitizePhotoDataUrl(photoDataUrl);
  if (!cleanTitle) {
    return res.status(400).json({ error: 'Please add a short title for your idea.' });
  }
  if (!cleanPlacement) {
    return res.status(400).json({ error: 'Please choose a placement for your idea.' });
  }
  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO client_wishlist (user_id, title, placement, style, notes, photo_data_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(req.clientUser.id, cleanTitle, cleanPlacement, cleanStyle, cleanNotes, cleanPhoto, now);
  const row = db.prepare('SELECT * FROM client_wishlist WHERE id = ?').get(Number(result.lastInsertRowid));
  return res.status(201).json({ item: formatWishlistItem(row) });
});

app.patch('/api/passport/wishlist/:id', requireClient, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM client_wishlist WHERE id = ? AND user_id = ?')
    .get(id, req.clientUser.id);
  if (!existing) {
    return res.status(404).json({ error: 'Saved idea not found.' });
  }
  const { title, placement, style, notes, photoDataUrl, removePhoto } = req.body || {};
  const nextTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 100) : existing.title;
  const nextPlacement = typeof placement === 'string' && placement.trim() ? placement.trim().slice(0, 40) : existing.placement;
  const nextStyle = typeof style === 'string' && style.trim() ? style.trim().slice(0, 60) : existing.style;
  const nextNotes = typeof notes === 'string' ? notes.trim().slice(0, 280) : existing.notes;
  let nextPhoto = existing.photo_data_url || '';
  if (removePhoto === true) {
    nextPhoto = '';
  } else if (typeof photoDataUrl === 'string' && photoDataUrl.trim()) {
    const safe = sanitizePhotoDataUrl(photoDataUrl);
    if (!safe) {
      return res.status(400).json({ error: 'Photo must be a compact JPEG, PNG, or WebP image.' });
    }
    nextPhoto = safe;
  }
  db.prepare(
    'UPDATE client_wishlist SET title = ?, placement = ?, style = ?, notes = ?, photo_data_url = ? WHERE id = ? AND user_id = ?',
  ).run(nextTitle, nextPlacement, nextStyle, nextNotes, nextPhoto, id, req.clientUser.id);
  const updated = db.prepare('SELECT * FROM client_wishlist WHERE id = ?').get(id);
  return res.json({ item: formatWishlistItem(updated) });
});

app.delete('/api/passport/wishlist/:id', requireClient, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id FROM client_wishlist WHERE id = ? AND user_id = ?')
    .get(id, req.clientUser.id);
  if (!existing) {
    return res.status(404).json({ error: 'Saved idea not found.' });
  }
  db.prepare('DELETE FROM client_wishlist WHERE id = ? AND user_id = ?').run(id, req.clientUser.id);
  return res.json({ ok: true });
});

app.patch('/api/passport/tattoos/:id/aftercare', requireClient, (req, res) => {
  const id = Number(req.params.id);
  const { aftercare } = req.body || {};
  if (!Array.isArray(aftercare) || aftercare.length !== DEFAULT_AFTERCARE_ITEMS.length) {
    return res.status(400).json({ error: 'Invalid aftercare checklist payload.' });
  }
  const existing = db
    .prepare('SELECT * FROM client_tattoos WHERE id = ? AND user_id = ?')
    .get(id, req.clientUser.id);
  if (!existing) {
    return res.status(404).json({ error: 'Tattoo entry not found.' });
  }
  const cleanList = aftercare.map(Boolean);
  db.prepare('UPDATE client_tattoos SET aftercare_json = ? WHERE id = ? AND user_id = ?').run(
    JSON.stringify(cleanList),
    id,
    req.clientUser.id,
  );
  const updated = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(id);
  return res.json({ tattoo: formatTattoo(updated) });
});

app.delete('/api/passport/tattoos/:id', requireClient, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM client_tattoos WHERE id = ? AND user_id = ?')
    .get(id, req.clientUser.id);
  if (!existing) {
    return res.status(404).json({ error: 'Tattoo entry not found.' });
  }
  if (existing.verified_by_helen) {
    return res.status(403).json({ error: 'Verified studio records can only be removed by Helen.' });
  }
  db.prepare('DELETE FROM client_tattoos WHERE id = ? AND user_id = ?').run(id, req.clientUser.id);
  return res.json({ ok: true });
});

// ========================
// PLACEMENT ENQUIRIES (PUBLIC)
// ========================
app.post('/api/enquiries', async (req, res) => {
  const { name, email, placement, referencePiece = '', idea, preferredTiming = 'Flexible', photoDataUrl = '' } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 80);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 120);
  const cleanPlacement = String(placement || '').trim().slice(0, 60);
  const cleanRef = String(referencePiece || '').trim().slice(0, 100);
  const cleanIdea = String(idea || '').trim().slice(0, 600);
  const cleanTiming = String(preferredTiming || 'Flexible').trim().slice(0, 80);
  const cleanPhoto = sanitizePhotoDataUrl(photoDataUrl);

  if (!cleanName) return res.status(400).json({ error: 'Please enter your name.' });
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (!cleanPlacement) return res.status(400).json({ error: 'Please choose a placement.' });
  if (!cleanIdea || cleanIdea.length < 8) {
    return res.status(400).json({ error: 'Please tell Helen a little about your tattoo idea.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO enquiries (name, email, placement, reference_piece, idea, preferred_timing, status, photo_data_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)
    `)
    .run(cleanName, cleanEmail, cleanPlacement, cleanRef, cleanIdea, cleanTiming, cleanPhoto, now);

  const row = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(Number(result.lastInsertRowid));
  const formattedEnquiry = formatEnquiry(row);
  const origin = getOriginFromReq(req);
  await sendEnquiryConfirmationEmail(
    formattedEnquiry,
    {
      awayEnabled: getSetting('away_banner_enabled', 'false') === 'true',
      awayMessage: getSetting('away_banner_message', ''),
    },
    origin,
  );
  await sendEnquiryAlertToHelen(formattedEnquiry, origin);
  return res.status(201).json({ enquiry: formattedEnquiry });
});

// ========================
// HELEN'S STUDIO DESK (ADMIN)
// ========================
app.post('/api/admin/login', (req, res) => {
  const { pin } = req.body || {};
  if (!pin || !constantTimeEqual(String(pin).trim(), STUDIO_ADMIN_PIN)) {
    return res.status(401).json({ error: 'Incorrect Studio Desk PIN.' });
  }
  const token = signToken({ role: 'admin' }, 1000 * 60 * 60 * 24 * 7);
  setCookie(res, ADMIN_COOKIE, token, 60 * 60 * 24 * 7);
  return res.json({ authenticated: true });
});

app.post('/api/admin/logout', (_req, res) => {
  clearCookie(res, ADMIN_COOKIE);
  res.json({ ok: true });
});

app.get('/api/admin/me', (req, res) => {
  res.json({ authenticated: isAdminSession(req) });
});

app.get('/api/admin/vouchers', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM vouchers ORDER BY created_at DESC').all();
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
  res.json({ vouchers, summary });
});

app.get('/api/admin/vouchers/:code', requireAdmin, async (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  const row = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  if (!row) {
    return res.status(404).json({ error: `No voucher found matching "${code}".` });
  }
  const qrDataUrl =
    row.status === 'pending_payment' ? null : await generateVoucherQr(row.code, getOriginFromReq(req));
  return res.json({ voucher: formatVoucher(row, { includeFullEmail: true }), qrDataUrl });
});

// CONFIRM RECEIPT OF PAYMENT (ACTIVATES ORDER & STARTS 6-MONTH EXPIRY CLOCK)
app.post('/api/admin/vouchers/:code/confirm-payment', requireAdmin, async (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  const existing = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  if (!existing) {
    return res.status(404).json({ error: 'Voucher order not found.' });
  }
  const requestedMethod = req.body && req.body.paymentMethod ? String(req.body.paymentMethod) : '';
  const paymentMethod = VALID_PAYMENT_METHODS.has(requestedMethod)
    ? requestedMethod
    : existing.payment_provider;

  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = addSixMonths(now).toISOString();

  const updateRes = db
    .prepare(
      "UPDATE vouchers SET status = 'active', payment_provider = ?, paid_at = ?, expires_at = ? WHERE code = ? AND status = 'pending_payment'",
    )
    .run(paymentMethod, nowIso, expiresIso, code);

  if (updateRes.changes === 0) {
    const latest = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
    return res.status(409).json({
      error: `Voucher is not awaiting payment (current status: ${latest ? latest.status : existing.status}).`,
    });
  }

  const updated = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  const formattedVoucher = formatVoucher(updated, { includeFullEmail: true });
  const origin = getOriginFromReq(req);
  const qrDataUrl = await generateVoucherQr(updated.code, origin);
  const emailNotice = await sendVoucherActivatedEmail(formattedVoucher, origin);
  return res.json({
    voucher: formattedVoucher,
    qrDataUrl,
    emailNotice,
  });
});

// ATOMIC SINGLE-USE & EXPIRY-ENFORCED REDEMPTION
app.post('/api/admin/vouchers/:code/redeem', requireAdmin, async (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  const note = String((req.body && req.body.note) || '').trim().slice(0, 240);
  const now = new Date().toISOString();

  const updateRes = db
    .prepare(
      "UPDATE vouchers SET status = 'redeemed', redeemed_at = ?, redemption_note = ? WHERE code = ? AND status = 'active' AND expires_at > ?",
    )
    .run(now, note, code, now);

  if (updateRes.changes === 0) {
    const existing = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
    if (!existing) {
      return res.status(404).json({ error: 'Voucher code not found.' });
    }
    if (existing.status === 'active' && existing.expires_at <= now) {
      const ukDate = new Date(existing.expires_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
      return res.status(409).json({
        error: `Voucher expired on ${ukDate} (maximum 6-month redemption period) and can no longer be redeemed.`,
        voucher: formatVoucher(existing, { includeFullEmail: true }),
      });
    }
    if (existing.status === 'redeemed') {
      return res.status(409).json({
        error: 'Voucher has already been redeemed and cannot be reused.',
        voucher: formatVoucher(existing, { includeFullEmail: true }),
      });
    }
    if (existing.status === 'pending_payment') {
      return res.status(409).json({
        error: 'Payment has not been confirmed for this voucher yet. Confirm payment receipt first before redeeming.',
        voucher: formatVoucher(existing, { includeFullEmail: true }),
      });
    }
    if (existing.status === 'void') {
      return res.status(409).json({
        error: 'Voucher has been voided and cannot be redeemed.',
        voucher: formatVoucher(existing, { includeFullEmail: true }),
      });
    }
    return res.status(409).json({
      error: `Voucher cannot be redeemed (status: ${existing.status}).`,
      voucher: formatVoucher(existing, { includeFullEmail: true }),
    });
  }

  const updated = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  const formattedVoucher = formatVoucher(updated, { includeFullEmail: true });
  await sendVoucherRedeemedEmail(formattedVoucher, getOriginFromReq(req));
  return res.json({ voucher: formattedVoucher });
});

app.post('/api/admin/vouchers/:code/resend-email', requireAdmin, async (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  const row = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  if (!row) return res.status(404).json({ error: 'Voucher not found.' });
  const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
  const origin = getOriginFromReq(req);
  const email =
    row.status === 'pending_payment'
      ? await sendVoucherOrderReceivedEmail(formattedVoucher, origin)
      : row.status === 'redeemed'
        ? await sendVoucherRedeemedEmail(formattedVoucher, origin)
        : await sendVoucherActivatedEmail(formattedVoucher, origin);
  return res.json({ email });
});

app.post('/api/admin/vouchers/:code/void', requireAdmin, (req, res) => {
  const code = normalizeVoucherCode(req.params.code);
  const note = String((req.body && req.body.note) || 'Voided by studio').trim().slice(0, 240);

  const updateRes = db
    .prepare(
      "UPDATE vouchers SET status = 'void', redemption_note = ? WHERE code = ? AND status IN ('active', 'pending_payment')",
    )
    .run(note, code);

  if (updateRes.changes === 0) {
    const existing = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
    if (!existing) return res.status(404).json({ error: 'Voucher not found.' });
    return res.status(409).json({
      error: `Only pending or active vouchers can be voided (current status: ${existing.status}).`,
    });
  }

  const updated = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  return res.json({ voucher: formatVoucher(updated, { includeFullEmail: true }) });
});

app.post('/api/admin/vouchers/issue', requireAdmin, async (req, res) => {
  const {
    amountPence: rawAmount,
    recipientName,
    senderName = 'Tattoos by Helen Studio',
    buyerEmail = 'studio@tattoosbyhelen.local',
    message = '',
    styleHint = 'In-Studio Gift Voucher',
    paymentMethod = 'cash',
  } = req.body || {};

  const cleanPayment = VALID_PAYMENT_METHODS.has(String(paymentMethod))
    ? String(paymentMethod)
    : 'cash';

  const amountPence = Math.round(Number(rawAmount));
  if (!Number.isFinite(amountPence) || amountPence < 1000 || amountPence > 100000) {
    return res.status(400).json({ error: 'Enter a valid amount between £10 and £1,000.' });
  }
  const cleanRecipient = String(recipientName || '').trim().slice(0, 80);
  if (!cleanRecipient) {
    return res.status(400).json({ error: 'Recipient name is required.' });
  }

  const code = createUniqueCode();
  const now = new Date();
  const nowIso = now.toISOString();
  const expires = addSixMonths(now);

  db.prepare(`
    INSERT INTO vouchers
      (code, amount_pence, currency, recipient_name, sender_name, buyer_email, buyer_phone, message, style_hint, status, payment_provider, created_at, expires_at, paid_at, terms_accepted_at, terms_version)
    VALUES (?, ?, 'gbp', ?, ?, ?, '', ?, ?, 'active', ?, ?, ?, ?, ?, '2026-v1')
  `).run(
    code,
    amountPence,
    cleanRecipient,
    String(senderName || 'Tattoos by Helen Studio').trim().slice(0, 80),
    String(buyerEmail || 'studio@tattoosbyhelen.local').trim().toLowerCase().slice(0, 120),
    String(message || '').trim().slice(0, 180),
    String(styleHint || 'In-Studio Gift Voucher').trim().slice(0, 60),
    cleanPayment,
    nowIso,
    expires.toISOString(),
    nowIso,
    nowIso,
  );

  const row = db.prepare('SELECT * FROM vouchers WHERE code = ?').get(code);
  const formattedVoucher = formatVoucher(row, { includeFullEmail: true });
  const origin = getOriginFromReq(req);
  const qrDataUrl = await generateVoucherQr(code, origin);
  const emailNotice = await sendVoucherActivatedEmail(formattedVoucher, origin);
  return res.status(201).json({
    voucher: formattedVoucher,
    qrDataUrl,
    emailNotice,
  });
});

app.get('/api/admin/clients', requireAdmin, (_req, res) => {
  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);
  const users = db
    .prepare(
      'SELECT id, name, email, favourite_style, birthday_month, member_note, phone, instagram, client_tags, studio_notes, created_at FROM users ORDER BY created_at DESC',
    )
    .all();
  const clients = users.map((u) => {
    const tattoos = db
      .prepare('SELECT * FROM client_tattoos WHERE user_id = ? ORDER BY tattoo_date DESC, id DESC')
      .all(u.id)
      .map(formatTattoo);
    const wishlist = db
      .prepare('SELECT * FROM client_wishlist WHERE user_id = ? ORDER BY created_at DESC, id DESC')
      .all(u.id)
      .map(formatWishlistItem);
    const creditRow = db
      .prepare(
        "SELECT COALESCE(SUM(amount_pence), 0) AS credit FROM vouchers WHERE LOWER(buyer_email) = LOWER(?) AND status = 'active' AND expires_at > ?",
      )
      .get(u.email, nowIso);
    const apptRow = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM appointments WHERE (user_id = ? OR LOWER(client_email) = LOWER(?)) AND status = 'scheduled' AND appointment_date >= ?",
      )
      .get(u.id, u.email, todayStr);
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
      activeVoucherCreditPence: Number(creditRow?.credit || 0),
      upcomingAppointmentCount: Number(apptRow?.cnt || 0),
      tattoos,
      wishlist,
    };
  });
  res.json({ clients });
});

app.post('/api/admin/clients', requireAdmin, (req, res) => {
  const { name, email, phone = '', instagram = '', clientTags = [], studioNotes = '' } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 80);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 120);
  if (!cleanName || cleanName.length < 2) {
    return res.status(400).json({ error: 'Client name is required.' });
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
  if (existing) {
    return res.status(409).json({ error: 'A client with that email already exists.' });
  }
  const tagsStr = Array.isArray(clientTags)
    ? clientTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',')
    : String(clientTags || '').slice(0, 160);
  const now = new Date().toISOString();
  const tempPass = crypto.randomBytes(24).toString('hex');
  const result = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, phone, instagram, client_tags, studio_notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      cleanName,
      cleanEmail,
      hashPassword(tempPass),
      String(phone || '').trim().slice(0, 40),
      String(instagram || '').trim().slice(0, 60),
      tagsStr,
      String(studioNotes || '').trim().slice(0, 500),
      now,
    );
  return res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.patch('/api/admin/clients/:userId', requireAdmin, (req, res) => {
  const userId = Number(req.params.userId);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!existing) return res.status(404).json({ error: 'Client not found.' });
  const { name, phone, instagram, clientTags, studioNotes } = req.body || {};
  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim().slice(0, 80) : existing.name;
  const nextPhone = typeof phone === 'string' ? phone.trim().slice(0, 40) : existing.phone || '';
  const nextIg = typeof instagram === 'string' ? instagram.trim().slice(0, 60) : existing.instagram || '';
  const nextTags = Array.isArray(clientTags)
    ? clientTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8).join(',')
    : typeof clientTags === 'string'
      ? clientTags.trim().slice(0, 160)
      : existing.client_tags || '';
  const nextNotes = typeof studioNotes === 'string' ? studioNotes.trim().slice(0, 600) : existing.studio_notes || '';

  db.prepare('UPDATE users SET name = ?, phone = ?, instagram = ?, client_tags = ?, studio_notes = ? WHERE id = ?').run(
    nextName,
    nextPhone,
    nextIg,
    nextTags,
    nextNotes,
    userId,
  );
  return res.json({ ok: true });
});

app.delete('/api/admin/clients/:userId', requireAdmin, (req, res) => {
  const userId = Number(req.params.userId);
  const r = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  if (r.changes === 0) return res.status(404).json({ error: 'Client not found.' });
  return res.json({ ok: true });
});

app.get('/api/admin/appointments', requireAdmin, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM appointments ORDER BY appointment_date ASC, appointment_time ASC, id DESC')
    .all();
  res.json({ appointments: rows.map(formatAppointment) });
});

app.post('/api/admin/appointments', requireAdmin, async (req, res) => {
  const {
    userId = null,
    enquiryId = null,
    clientName,
    clientEmail = '',
    clientPhone = '',
    title,
    placement = 'forearm-botanical',
    appointmentDate,
    appointmentTime = '11:00',
    durationMins = 90,
    pricePence = 0,
    depositPence = 0,
    depositPaid = false,
    notes = '',
  } = req.body || {};

  const cleanName = String(clientName || '').trim().slice(0, 80);
  const cleanTitle = String(title || '').trim().slice(0, 100);
  const cleanDate = String(appointmentDate || '').trim().slice(0, 20);
  if (!cleanName || !cleanTitle || !cleanDate) {
    return res.status(400).json({ error: 'Client name, piece title, and date are required.' });
  }

  let resolvedUserId = userId ? Number(userId) : null;
  if (!resolvedUserId && clientEmail) {
    const matched = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(String(clientEmail).trim());
    if (matched) resolvedUserId = matched.id;
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO appointments
        (user_id, enquiry_id, client_name, client_email, client_phone, title, placement, appointment_date, appointment_time, duration_mins, price_pence, deposit_pence, deposit_paid, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
    `)
    .run(
      resolvedUserId,
      enquiryId ? Number(enquiryId) : null,
      cleanName,
      String(clientEmail || '').trim().toLowerCase().slice(0, 120),
      String(clientPhone || '').trim().slice(0, 40),
      cleanTitle,
      String(placement || 'forearm-botanical').trim().slice(0, 40),
      cleanDate,
      String(appointmentTime || '11:00').trim().slice(0, 10),
      Math.max(15, Math.min(600, Math.round(Number(durationMins) || 90))),
      Math.max(0, Math.round(Number(pricePence) || 0)),
      Math.max(0, Math.round(Number(depositPence) || 0)),
      depositPaid ? 1 : 0,
      String(notes || '').trim().slice(0, 400),
      now,
    );

  if (enquiryId) {
    db.prepare("UPDATE enquiries SET status = 'booked' WHERE id = ?").run(Number(enquiryId));
  }

  const row = db.prepare('SELECT * FROM appointments WHERE id = ?').get(Number(result.lastInsertRowid));
  const formattedAppt = formatAppointment(row);
  if (formattedAppt.clientEmail) {
    await sendAppointmentBookedEmail(formattedAppt, getOriginFromReq(req));
  }
  return res.status(201).json({ appointment: formattedAppt });
});

app.patch('/api/admin/appointments/:id', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Booking not found.' });

  const { status, depositPaid, appointmentDate, appointmentTime, durationMins, pricePence, depositPence, notes } =
    req.body || {};
  const validStatuses = new Set(['scheduled', 'completed', 'cancelled', 'no_show']);
  const nextStatus = typeof status === 'string' && validStatuses.has(status) ? status : existing.status;
  const nextDepPaid = typeof depositPaid === 'boolean' ? (depositPaid ? 1 : 0) : existing.deposit_paid;
  const nextDate = typeof appointmentDate === 'string' && appointmentDate.trim() ? appointmentDate.trim().slice(0, 20) : existing.appointment_date;
  const nextTime = typeof appointmentTime === 'string' && appointmentTime.trim() ? appointmentTime.trim().slice(0, 10) : existing.appointment_time;
  const nextDur = durationMins !== undefined ? Math.max(15, Math.min(600, Math.round(Number(durationMins) || 90))) : existing.duration_mins;
  const nextPrice = pricePence !== undefined ? Math.max(0, Math.round(Number(pricePence) || 0)) : existing.price_pence;
  const nextDep = depositPence !== undefined ? Math.max(0, Math.round(Number(depositPence) || 0)) : existing.deposit_pence;
  const nextNotes = typeof notes === 'string' ? notes.trim().slice(0, 400) : existing.notes;

  db.prepare(
    'UPDATE appointments SET status = ?, deposit_paid = ?, appointment_date = ?, appointment_time = ?, duration_mins = ?, price_pence = ?, deposit_pence = ?, notes = ? WHERE id = ?',
  ).run(nextStatus, nextDepPaid, nextDate, nextTime, nextDur, nextPrice, nextDep, nextNotes, id);

  const updated = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id);
  const formattedAppt = formatAppointment(updated);
  if (formattedAppt.clientEmail) {
    const origin = getOriginFromReq(req);
    if (existing.status !== 'completed' && nextStatus === 'completed') {
      await sendAppointmentUpdatedEmail(formattedAppt, { changeType: 'completed' }, origin);
    } else if (existing.status !== 'cancelled' && nextStatus === 'cancelled') {
      await sendAppointmentUpdatedEmail(formattedAppt, { changeType: 'cancelled' }, origin);
    } else if (
      nextStatus === 'scheduled' &&
      (existing.appointment_date !== nextDate || existing.appointment_time !== nextTime)
    ) {
      await sendAppointmentUpdatedEmail(formattedAppt, { changeType: 'rescheduled' }, origin);
    }
  }
  return res.json({ appointment: formattedAppt });
});

app.delete('/api/admin/appointments/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const r = db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  if (r.changes === 0) return res.status(404).json({ error: 'Booking not found.' });
  return res.json({ ok: true });
});

app.post('/api/admin/clients/:userId/tattoos', requireAdmin, async (req, res) => {
  const userId = Number(req.params.userId);
  const user = db.prepare('SELECT id, name, email, email_opt_in FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Client not found.' });

  const { title, placement, style = 'Fine-Line', tattooDate, notes = '' } = req.body || {};
  const cleanTitle = String(title || '').trim().slice(0, 100);
  const cleanPlacement = String(placement || '').trim().slice(0, 40);
  if (!cleanTitle || !cleanPlacement) {
    return res.status(400).json({ error: 'Title and placement are required.' });
  }
  const prevCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM client_tattoos WHERE user_id = ?')
    .get(userId).cnt;
  const now = new Date().toISOString();
  const result = db
    .prepare(`
      INSERT INTO client_tattoos
        (user_id, title, placement, style, tattoo_date, notes, verified_by_helen, aftercare_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)
    .run(
      userId,
      cleanTitle,
      cleanPlacement,
      String(style || 'Fine-Line').trim().slice(0, 60),
      String(tattooDate || now.slice(0, 10)).trim().slice(0, 20),
      String(notes || '').trim().slice(0, 400),
      JSON.stringify(DEFAULT_AFTERCARE_ITEMS.map(() => false)),
      now,
    );

  const row = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(Number(result.lastInsertRowid));
  const formattedTattoo = formatTattoo(row);
  if (user.email_opt_in !== 0) {
    const origin = getOriginFromReq(req);
    await sendPassportTattooUpdateEmail(user, formattedTattoo, { mode: 'logged' }, origin);
    const nextCount = prevCount + 1;
    const unlockedMilestone = findNewlyUnlockedMilestone(prevCount, nextCount);
    if (unlockedMilestone) {
      await sendPassportMilestoneEmail(user, unlockedMilestone, nextCount, origin);
    }
  }
  return res.status(201).json({ tattoo: formattedTattoo });
});

app.patch('/api/admin/tattoos/:id/verify', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tattoo record not found.' });
  db.prepare('UPDATE client_tattoos SET verified_by_helen = 1 WHERE id = ?').run(id);
  const updated = db.prepare('SELECT * FROM client_tattoos WHERE id = ?').get(id);
  const formattedTattoo = formatTattoo(updated);
  if (!existing.verified_by_helen) {
    const client = db
      .prepare('SELECT id, name, email, email_opt_in FROM users WHERE id = ?')
      .get(existing.user_id);
    if (client && client.email_opt_in !== 0) {
      await sendPassportTattooUpdateEmail(client, formattedTattoo, { mode: 'verified' }, getOriginFromReq(req));
    }
  }
  return res.json({ tattoo: formattedTattoo });
});

app.get('/api/admin/enquiries', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM enquiries ORDER BY created_at DESC').all();
  res.json({ enquiries: rows.map(formatEnquiry) });
});

app.patch('/api/admin/enquiries/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Enquiry not found.' });
  const { status, adminNotes, quotedPence } = req.body || {};
  const nextStatus = typeof status === 'string' && ['new', 'replied', 'booked'].includes(status) ? status : existing.status;
  const nextNotes = typeof adminNotes === 'string' ? adminNotes.trim().slice(0, 500) : existing.admin_notes || '';
  const nextQuote = quotedPence !== undefined ? Math.max(0, Math.round(Number(quotedPence) || 0)) : Number(existing.quoted_pence || 0);
  db.prepare('UPDATE enquiries SET status = ?, admin_notes = ?, quoted_pence = ? WHERE id = ?').run(
    nextStatus,
    nextNotes,
    nextQuote,
    id,
  );
  const row = db.prepare('SELECT * FROM enquiries WHERE id = ?').get(id);
  return res.json({ enquiry: formatEnquiry(row) });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const {
    awayBannerEnabled,
    awayBannerMessage,
    activeSeason,
    emailFromName,
    emailFromEmail,
    emailReplyTo,
    emailStudioNotify,
    emailAutoVouchers,
    emailAutoPassport,
    emailAutoBookings,
    emailNotifyHelen,
  } = req.body || {};
  if (typeof awayBannerEnabled === 'boolean') {
    setSetting('away_banner_enabled', awayBannerEnabled ? 'true' : 'false');
  }
  if (typeof awayBannerMessage === 'string') {
    setSetting('away_banner_message', awayBannerMessage.trim().slice(0, 260));
  }
  if (typeof activeSeason === 'string') {
    const cleanSeason = activeSeason.trim().toLowerCase();
    if (!VALID_SEASONS.has(cleanSeason)) {
      return res.status(400).json({ error: 'Invalid season. Choose winter, spring, summer, or autumn.' });
    }
    setSetting('active_season', cleanSeason);
  }
  if (typeof emailFromName === 'string' && emailFromName.trim()) {
    setSetting('email_from_name', emailFromName.trim().slice(0, 80));
  }
  if (typeof emailFromEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFromEmail.trim())) {
    setSetting('email_from_email', emailFromEmail.trim().toLowerCase().slice(0, 120));
  }
  if (typeof emailReplyTo === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailReplyTo.trim())) {
    setSetting('email_reply_to', emailReplyTo.trim().toLowerCase().slice(0, 120));
  }
  if (typeof emailStudioNotify === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailStudioNotify.trim())) {
    setSetting('email_studio_notify', emailStudioNotify.trim().toLowerCase().slice(0, 120));
  }
  if (typeof emailAutoVouchers === 'boolean') {
    setSetting('email_auto_vouchers', emailAutoVouchers ? 'true' : 'false');
  }
  if (typeof emailAutoPassport === 'boolean') {
    setSetting('email_auto_passport', emailAutoPassport ? 'true' : 'false');
  }
  if (typeof emailAutoBookings === 'boolean') {
    setSetting('email_auto_bookings', emailAutoBookings ? 'true' : 'false');
  }
  if (typeof emailNotifyHelen === 'boolean') {
    setSetting('email_notify_helen', emailNotifyHelen ? 'true' : 'false');
  }
  return res.json({
    awayBannerEnabled: getSetting('away_banner_enabled', 'false') === 'true',
    awayBannerMessage: getSetting('away_banner_message', ''),
    activeSeason: getSetting('active_season', 'winter'),
    emailConfig: getEmailConfig(),
  });
});

// ========================
// AUTOMATED EMAIL OUTBOX & LOGS (ADMIN)
// ========================
app.get('/api/admin/emails', requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, event_type, category, recipient_email, recipient_name, subject, provider, status, provider_message_id, error_message, related_ref, created_at, sent_at FROM email_logs ORDER BY id DESC LIMIT 100',
    )
    .all();
  const countRows = db.prepare('SELECT status, COUNT(*) AS cnt FROM email_logs GROUP BY status').all();
  const summary = { total: 0, sent: 0, preview: 0, failed: 0 };
  for (const r of countRows) {
    const c = Number(r.cnt || 0);
    summary.total += c;
    if (r.status === 'sent') summary.sent += c;
    else if (r.status === 'preview') summary.preview += c;
    else if (r.status === 'failed') summary.failed += c;
  }
  return res.json({
    emails: rows.map(formatEmailLogSummary),
    summary,
    config: getEmailConfig(),
  });
});

app.get('/api/admin/emails/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM email_logs WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Email log not found.' });
  return res.json({ email: formatEmailLogDetail(row) });
});

app.post('/api/admin/emails/:id/resend', requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const result = await resendEmailById(id);
  if (!result) return res.status(404).json({ error: 'Email log not found.' });
  return res.json({ email: result });
});

app.post('/api/admin/emails/test', requireAdmin, async (req, res) => {
  const toEmail = req.body && typeof req.body.toEmail === 'string' ? req.body.toEmail.trim() : '';
  const result = await sendTestStudioEmail(toEmail, getOriginFromReq(req));
  if (result?.skipped) {
    return res.status(400).json({ error: 'Please enter a valid recipient email address (not ending in .local).' });
  }
  return res.status(201).json({ email: result });
});

function detectLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const info of nets[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        candidates.push({ name, address: info.address });
      }
    }
  }
  const preferred =
    candidates.find((c) => /^en0$/i.test(c.name)) ||
    candidates.find((c) => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(c.address)) ||
    candidates[0];
  return preferred ? preferred.address : null;
}

app.get('/api/admin/network-info', requireAdmin, async (req, res) => {
  try {
    const lanIp = detectLanIp();
    const studioUrl = lanIp ? `http://${lanIp}:${PORT}/studio` : `${getOriginFromReq(req)}/studio`;
    const homeUrl = lanIp ? `http://${lanIp}:${PORT}/` : `${getOriginFromReq(req)}/`;
    const qrDataUrl = await QRCode.toDataURL(studioUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#244B3C', light: '#FAF8F5' },
    });
    return res.json({ lanIp, port: PORT, studioUrl, homeUrl, qrDataUrl });
  } catch (err) {
    console.error('network-info error:', err);
    return res.status(500).json({ error: 'Could not generate phone link QR.' });
  }
});

// Serve built frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      dotfiles: 'allow',
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (
          normalized.endsWith('/index.html') ||
          normalized.endsWith('/sw.js') ||
          normalized.includes('/models/')
        ) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'), { dotfiles: 'allow' });
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const lanIp = detectLanIp();
  console.log(`Tattoos by Helen server running at http://localhost:${PORT}`);
  if (lanIp) {
    console.log(`Phone Wi-Fi access: http://${lanIp}:${PORT}/studio`);
  }
  console.log('Vouchers: Direct Order Requests (Helen confirms bank/cash payment in Studio Desk)');
});
