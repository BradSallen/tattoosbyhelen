import { db, getSetting } from './db.mjs';

const PLACEMENT_LABELS = {
  spine: 'Spine & Upper Back',
  'upper-arm': 'Upper Arm & Shoulder',
  'forearm-botanical': 'Outer Forearm (Botanical)',
  'forearm-keepsake': 'Inner Forearm (Keepsake)',
  wrist: 'Inner Wrist',
  thigh: 'Outer Thigh',
  'lower-leg': 'Lower Leg & Ankle',
  shoulder: 'Shoulder & Collarbone',
  ankle: 'Ankle',
  ribs: 'Ribcage',
  back: 'Back',
};

const PAYMENT_METHOD_LABELS = {
  bank_transfer: 'Bank Payment Link / Transfer',
  cash: 'Cash in Studio',
  card_in_studio: 'Card Reader in Studio',
  complimentary: 'Complimentary Gift',
  in_studio: 'In Studio',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatGbp(pence) {
  const pounds = Number(pence || 0) / 100;
  return Number.isInteger(pounds)
    ? `£${pounds.toLocaleString('en-GB')}`
    : `£${pounds.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatUkDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatPlacement(placement) {
  if (!placement) return 'Bespoke Placement';
  return PLACEMENT_LABELS[placement] || String(placement);
}

function formatPaymentMethod(method) {
  return PAYMENT_METHOD_LABELS[method] || String(method || 'Bank Link / Cash');
}

function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (clean.endsWith('.local')) return false;
  return true;
}

function safeOrigin(origin) {
  const fallback = (process.env.PUBLIC_ORIGIN || 'http://localhost:3001').replace(/\/$/, '');
  if (!origin || typeof origin !== 'string') return fallback;
  return origin.replace(/\/$/, '');
}

export function getEmailConfig() {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const cfEmailUrl = (process.env.CF_EMAIL_API_URL || '').trim();
  const cfApiToken = (process.env.CF_API_TOKEN || '').trim();

  let activeProvider = 'studio_outbox';
  if (resendKey) {
    activeProvider = 'resend';
  } else if (cfEmailUrl && cfApiToken) {
    activeProvider = 'cloudflare_rest';
  }

  return {
    activeProvider,
    liveDeliveryEnabled: activeProvider !== 'studio_outbox',
    fromName: getSetting('email_from_name', 'Tattoos by Helen'),
    fromEmail: getSetting('email_from_email', 'studio@tattoosbyhelen.co.uk'),
    replyTo: getSetting('email_reply_to', 'helen@tattoosbyhelen.co.uk'),
    studioNotifyEmail: getSetting('email_studio_notify', 'helen@tattoosbyhelen.co.uk'),
    autoVouchers: getSetting('email_auto_vouchers', 'true') === 'true',
    autoPassport: getSetting('email_auto_passport', 'true') === 'true',
    autoBookings: getSetting('email_auto_bookings', 'true') === 'true',
    notifyHelen: getSetting('email_notify_helen', 'true') === 'true',
  };
}

/**
 * Helper ready for Cloudflare Workers migration using a native `send_email` binding:
 *   env.EMAIL.send(msg)
 */
export async function deliverViaCloudflareBinding(emailBinding, msg) {
  return emailBinding.send({
    from: { email: msg.fromEmail, name: msg.fromName },
    to: msg.toEmail,
    replyTo: msg.replyTo,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
  });
}

function renderStudioEmail({
  eyebrow,
  title,
  greeting,
  intro,
  detailsRows = [],
  bodyParagraphs = [],
  callout = '',
  ctaLabel = '',
  ctaUrl = '',
  footnote = '',
}) {
  const rowsHtml = detailsRows.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:20px 0;border:1px solid #d9d0c7;border-radius:10px;background:#ffffff;border-collapse:separate;overflow:hidden;">
        ${detailsRows
          .map(
            (row, idx) => `<tr>
              <td style="padding:11px 16px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#847a73;width:38%;vertical-align:top;${idx > 0 ? 'border-top:1px solid #eee7e0;' : ''}">${escapeHtml(row.label)}</td>
              <td style="padding:11px 16px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:14px;color:#2c2926;font-weight:${row.mono ? '600' : '400'};${row.mono ? 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:0.06em;' : ''}${idx > 0 ? 'border-top:1px solid #eee7e0;' : ''}">${escapeHtml(row.value)}</td>
            </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const bodyHtml = bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.65;color:#4a433e;">${escapeHtml(p)}</p>`,
    )
    .join('');

  const calloutHtml = callout
    ? `<div style="margin:18px 0;padding:14px 16px;border-left:3px solid #9b3a47;background:#f7f1ed;border-radius:0 8px 8px 0;font-family:Georgia,'Cormorant Garamond',serif;font-style:italic;font-size:16px;line-height:1.55;color:#4a433e;">${escapeHtml(callout)}</div>`
    : '';

  const ctaHtml =
    ctaLabel && ctaUrl
      ? `<div style="text-align:center;margin:26px 0 12px;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 28px;border-radius:999px;background:#244b3c;color:#fffdfa;text-decoration:none;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:12px;letter-spacing:0.16em;text-transform:uppercase;font-weight:500;">${escapeHtml(ctaLabel)}</a>
        </div>`
      : '';

  const footnoteHtml = footnote
    ? `<p style="margin:18px 0 0;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:12px;line-height:1.55;color:#847a73;text-align:center;">${escapeHtml(footnote)}</p>`
    : '';

  return `<!doctype html>
<html lang="en-GB">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#f3f0eb;color:#2c2926;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#faf8f5;border:1px solid #d8cec4;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="padding:28px 32px 20px;text-align:center;border-bottom:1px solid #e7dfd7;background:linear-gradient(180deg,#fffdfa 0%,#faf8f5 100%);">
        <div style="font-family:Georgia,'Cormorant Garamond',serif;font-size:26px;font-weight:400;letter-spacing:0.02em;color:#2c2926;">
          Tattoos <span style="font-style:italic;color:#9b3a47;">by Helen</span>
        </div>
        <div style="margin-top:6px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#847a73;">
          Fine-Line &amp; Botanical Tattoo Atelier
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 32px 24px;">
        <div style="font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#9b3a47;margin-bottom:6px;">
          ${escapeHtml(eyebrow)}
        </div>
        <h1 style="margin:0 0 18px;font-family:Georgia,'Cormorant Garamond',serif;font-size:28px;font-weight:400;line-height:1.18;color:#2c2926;">
          ${escapeHtml(title)}
        </h1>
        <p style="margin:0 0 14px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.65;color:#2c2926;">
          ${escapeHtml(greeting)}
        </p>
        <p style="margin:0 0 16px;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.65;color:#4a433e;">
          ${escapeHtml(intro)}
        </p>
        ${rowsHtml}
        ${calloutHtml}
        ${bodyHtml}
        ${ctaHtml}
        ${footnoteHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:18px 28px;border-top:1px solid #e7dfd7;background:#f4efea;text-align:center;font-family:Jost,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:11px;line-height:1.6;color:#7a7069;">
        Tattoos by Helen · Bespoke Fine-Line, Botanical &amp; Keepsake Tattoo Studio<br />
        This is an automated studio update. Reply directly if you have any questions.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function renderPlainText({
  eyebrow,
  title,
  greeting,
  intro,
  detailsRows = [],
  callout = '',
  bodyParagraphs = [],
  ctaLabel = '',
  ctaUrl = '',
  footnote = '',
}) {
  const lines = [
    `TATTOOS BY HELEN — ${eyebrow}`,
    title,
    '='.repeat(Math.min(60, Math.max(24, title.length))),
    '',
    greeting,
    '',
    intro,
  ];
  if (detailsRows.length) {
    lines.push('');
    for (const row of detailsRows) {
      lines.push(`${row.label}: ${row.value}`);
    }
  }
  if (callout) {
    lines.push('', `"${callout}"`);
  }
  if (bodyParagraphs.length) {
    lines.push('');
    for (const p of bodyParagraphs) {
      lines.push(p, '');
    }
  }
  if (ctaLabel && ctaUrl) {
    lines.push('', `${ctaLabel}: ${ctaUrl}`);
  }
  if (footnote) {
    lines.push('', footnote);
  }
  lines.push('', '—', 'Tattoos by Helen · Fine-Line & Botanical Tattoo Atelier');
  return lines.join('\n').trim();
}

function isCategoryEnabled(category, config) {
  if (category === 'vouchers') return config.autoVouchers;
  if (category === 'passport') return config.autoPassport;
  if (category === 'bookings') return config.autoBookings;
  if (category === 'studio_alert') return config.notifyHelen;
  return true;
}

export async function sendStudioEmail({
  eventType,
  category,
  toEmail,
  toName = '',
  subject,
  html,
  text,
  relatedRef = '',
  ignoreCategoryToggle = false,
}) {
  const cleanTo = String(toEmail || '').trim().toLowerCase();
  if (!isValidEmail(cleanTo)) {
    return { skipped: true, reason: 'invalid_or_local_recipient' };
  }

  const config = getEmailConfig();
  if (!ignoreCategoryToggle && !isCategoryEnabled(category, config)) {
    return { skipped: true, reason: 'category_disabled' };
  }

  const nowIso = new Date().toISOString();
  let status = 'preview';
  let provider = config.activeProvider;
  let providerMessageId = '';
  let errorMessage = '';
  let sentAt = null;

  if (config.activeProvider === 'resend') {
    try {
      const apiKey = (process.env.RESEND_API_KEY || '').trim();
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${config.fromName} <${config.fromEmail}>`,
          to: [cleanTo],
          reply_to: config.replyTo || config.fromEmail,
          subject,
          html,
          text,
        }),
      });
      const payload = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        status = 'failed';
        errorMessage = payload?.message || payload?.error?.message || `Resend HTTP ${resp.status}`;
      } else {
        status = 'sent';
        providerMessageId = String(payload?.id || '');
        sentAt = new Date().toISOString();
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Network error sending via Resend';
    }
  } else if (config.activeProvider === 'cloudflare_rest') {
    try {
      const cfUrl = (process.env.CF_EMAIL_API_URL || '').trim();
      const cfToken = (process.env.CF_API_TOKEN || '').trim();
      const resp = await fetch(cfUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: { address: config.fromEmail, name: config.fromName },
          to: [cleanTo],
          reply_to: config.replyTo || config.fromEmail,
          subject,
          html,
          text,
        }),
      });
      const payload = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        status = 'failed';
        errorMessage = payload?.errors?.[0]?.message || payload?.error || `Cloudflare Email HTTP ${resp.status}`;
      } else {
        status = 'sent';
        providerMessageId = String(payload?.result?.id || payload?.id || '');
        sentAt = new Date().toISOString();
      }
    } catch (err) {
      status = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Network error sending via Cloudflare Email API';
    }
  } else {
    provider = 'studio_outbox';
    status = 'preview';
  }

  const result = db
    .prepare(`
      INSERT INTO email_logs
        (event_type, category, recipient_email, recipient_name, subject, html_body, text_body, provider, status, provider_message_id, error_message, related_ref, created_at, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      String(eventType || 'studio_email').slice(0, 60),
      String(category || 'studio_alert').slice(0, 40),
      cleanTo,
      String(toName || '').trim().slice(0, 80),
      String(subject || '').slice(0, 200),
      String(html || ''),
      String(text || ''),
      provider,
      status,
      providerMessageId.slice(0, 120),
      errorMessage.slice(0, 300),
      String(relatedRef || '').slice(0, 80),
      nowIso,
      sentAt,
    );

  return {
    id: Number(result.lastInsertRowid),
    eventType,
    category,
    recipientEmail: cleanTo,
    recipientName: String(toName || '').trim(),
    subject,
    provider,
    status,
    providerMessageId,
    errorMessage,
    relatedRef,
    createdAt: nowIso,
    sentAt,
  };
}

export async function resendEmailById(id) {
  const row = db.prepare('SELECT * FROM email_logs WHERE id = ?').get(Number(id));
  if (!row) return null;
  return sendStudioEmail({
    eventType: row.event_type,
    category: row.category,
    toEmail: row.recipient_email,
    toName: row.recipient_name,
    subject: row.subject,
    html: row.html_body,
    text: row.text_body,
    relatedRef: row.related_ref,
    ignoreCategoryToggle: true,
  });
}

// 1. Buyer confirmation when placing a voucher order
export async function sendVoucherOrderReceivedEmail(voucher, origin) {
  const base = safeOrigin(origin);
  const statusUrl = `${base}/voucher/${encodeURIComponent(voucher.code)}`;
  const isCash = voucher.paymentProvider === 'cash';
  const payload = {
    eyebrow: 'Gift Voucher Order Received',
    title: `We’ve received your ${formatGbp(voucher.amountPence)} voucher order`,
    greeting: `Hi ${voucher.senderName},`,
    intro: `Thank you for ordering a Tattoos by Helen gift voucher for ${voucher.recipientName}. Your order has been sent straight to Helen.`,
    detailsRows: [
      { label: 'Reference Code', value: voucher.code, mono: true },
      { label: 'Value', value: formatGbp(voucher.amountPence) },
      { label: 'Recipient', value: voucher.recipientName },
      { label: 'Preferred Payment', value: formatPaymentMethod(voucher.paymentProvider) },
      { label: 'Status', value: 'Awaiting payment confirmation' },
    ],
    callout: voucher.message || '',
    bodyParagraphs: [
      isCash
        ? 'You chose cash in studio — Helen will arrange a quick pop-in time with you to collect payment.'
        : 'Helen will send you a bank payment link shortly so you can settle the order securely.',
      'No printable QR code is active until Helen confirms receipt of payment at Studio Desk. As soon as she does, we’ll email you a fresh link with your unlocked printable certificate and a full 6-month validity window.',
    ],
    ctaLabel: 'View Order Status',
    ctaUrl: statusUrl,
    footnote: 'Terms reminder: Valid 6 months from payment confirmation · Single-use · Non-transferable · Strictly no resale · 18+ photo ID required.',
  };
  return sendStudioEmail({
    eventType: 'voucher_order_received',
    category: 'vouchers',
    toEmail: voucher.buyerEmail,
    toName: voucher.senderName,
    subject: `Voucher order received (${voucher.code}) — Tattoos by Helen`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: voucher.code,
  });
}

// 2. Alert to Helen when a buyer submits a voucher order
export async function sendVoucherOrderAlertToHelen(voucher, origin) {
  const config = getEmailConfig();
  const base = safeOrigin(origin);
  const deskUrl = `${base}/studio?code=${encodeURIComponent(voucher.code)}`;
  const payload = {
    eyebrow: 'Studio Desk Alert · New Voucher Order',
    title: `${formatGbp(voucher.amountPence)} order from ${voucher.senderName}`,
    greeting: 'Hi Helen,',
    intro: `A new gift voucher order is waiting in Studio Desk for payment confirmation.`,
    detailsRows: [
      { label: 'Reference Code', value: voucher.code, mono: true },
      { label: 'Value', value: formatGbp(voucher.amountPence) },
      { label: 'Recipient', value: voucher.recipientName },
      { label: 'Buyer', value: voucher.senderName },
      { label: 'Buyer Email', value: voucher.buyerEmail },
      ...(voucher.buyerPhone ? [{ label: 'Phone / WhatsApp', value: voucher.buyerPhone }] : []),
      { label: 'Requested Payment', value: formatPaymentMethod(voucher.paymentProvider) },
    ],
    callout: voucher.message || '',
    bodyParagraphs: [
      'Send your bank payment link or arrange cash collection, then tap "Confirm Payment Received" in Studio Desk to activate the voucher and automatically email the buyer their printable QR certificate.',
    ],
    ctaLabel: 'Open in Studio Desk',
    ctaUrl: deskUrl,
  };
  return sendStudioEmail({
    eventType: 'voucher_order_alert',
    category: 'studio_alert',
    toEmail: config.studioNotifyEmail,
    toName: 'Helen',
    subject: `New voucher order: ${formatGbp(voucher.amountPence)} (${voucher.code})`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: voucher.code,
  });
}

// 3. Buyer email when payment is confirmed / in-studio voucher issued
export async function sendVoucherActivatedEmail(voucher, origin) {
  const base = safeOrigin(origin);
  const printUrl = `${base}/voucher/${encodeURIComponent(voucher.code)}`;
  const payload = {
    eyebrow: 'Gift Voucher Ready to Print',
    title: `Your ${formatGbp(voucher.amountPence)} gift voucher is active!`,
    greeting: `Hi ${voucher.senderName},`,
    intro: `Lovely news — payment has been confirmed and your bespoke Tattoos by Helen gift voucher for ${voucher.recipientName} is now unlocked and ready to print.`,
    detailsRows: [
      { label: 'Voucher Code', value: voucher.code, mono: true },
      { label: 'Value', value: formatGbp(voucher.amountPence) },
      { label: 'Presented To', value: voucher.recipientName },
      { label: 'Payment Method', value: formatPaymentMethod(voucher.paymentProvider) },
      { label: 'Valid Until', value: formatUkDate(voucher.expiresAt) },
    ],
    callout: voucher.message || '',
    bodyParagraphs: [
      'Open the button below to view the certificate and print it cleanly onto A4 paper (or save as PDF). Bring the printed copy or QR code to the studio appointment — Helen scans it once at Studio Desk.',
    ],
    ctaLabel: 'Open & Print Gift Voucher',
    ctaUrl: printUrl,
    footnote: 'Single-use only · Strictly non-transferable (named recipient) · No resale or cash value · Valid 6 months · 18+ valid photo ID required.',
  };
  return sendStudioEmail({
    eventType: 'voucher_activated',
    category: 'vouchers',
    toEmail: voucher.buyerEmail,
    toName: voucher.senderName,
    subject: `Your Tattoos by Helen gift voucher is ready (${voucher.code})`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: voucher.code,
  });
}

// 4. Buyer receipt when a voucher is redeemed
export async function sendVoucherRedeemedEmail(voucher, origin) {
  const base = safeOrigin(origin);
  const passportUrl = `${base}/passport`;
  const payload = {
    eyebrow: 'Voucher Redemption Receipt',
    title: `Gift voucher ${voucher.code} has been redeemed`,
    greeting: `Hi ${voucher.senderName},`,
    intro: `This is a quick receipt confirming that the ${formatGbp(voucher.amountPence)} gift voucher for ${voucher.recipientName} was scanned and redeemed at Tattoos by Helen.`,
    detailsRows: [
      { label: 'Voucher Code', value: voucher.code, mono: true },
      { label: 'Value', value: formatGbp(voucher.amountPence) },
      { label: 'Recipient', value: voucher.recipientName },
      { label: 'Redeemed On', value: formatUkDate(voucher.redeemedAt || new Date().toISOString()) },
      { label: 'Status', value: 'Redeemed (Single-use complete)' },
    ],
    bodyParagraphs: [
      'The code is now permanently locked in our studio ledger and cannot be reused. Thank you so much for gifting a piece of art with Helen!',
    ],
    ctaLabel: 'Visit Ink Passport',
    ctaUrl: passportUrl,
  };
  return sendStudioEmail({
    eventType: 'voucher_redeemed',
    category: 'vouchers',
    toEmail: voucher.buyerEmail,
    toName: voucher.senderName,
    subject: `Voucher ${voucher.code} redeemed — Tattoos by Helen`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: voucher.code,
  });
}

// 5. Welcome email when creating an Ink Passport
export async function sendPassportWelcomeEmail(user, origin) {
  const base = safeOrigin(origin);
  const passportUrl = `${base}/passport`;
  const payload = {
    eyebrow: 'Welcome to Your Ink Passport',
    title: 'Your digital tattoo journal is ready',
    greeting: `Welcome, ${user.name}!`,
    intro: 'Your personal Tattoos by Helen Ink Passport is now open. Keep every piece, healed photo, placement wishlist idea, aftercare checklist, and gift voucher together in one serene place.',
    detailsRows: [
      { label: 'Collector Number', value: user.memberCode || `TBH-${String(user.id).padStart(4, '0')}`, mono: true },
      { label: 'Account Email', value: user.email },
      { label: 'First Milestone', value: 'First Mark (1 tattoo recorded)' },
    ],
    bodyParagraphs: [
      'Whenever you order a voucher using this email address, it automatically links to your Ink Passport. You can toggle Ink Passport update emails anytime inside Studio Preferences.',
    ],
    ctaLabel: 'Open My Ink Passport',
    ctaUrl: passportUrl,
  };
  return sendStudioEmail({
    eventType: 'passport_welcome',
    category: 'passport',
    toEmail: user.email,
    toName: user.name,
    subject: 'Welcome to your Ink Passport — Tattoos by Helen',
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: user.memberCode || `TBH-${String(user.id).padStart(4, '0')}`,
  });
}

// 6. Ink Passport tattoo logged or verified by Helen
export async function sendPassportTattooUpdateEmail(user, tattoo, { mode = 'verified' } = {}, origin) {
  const base = safeOrigin(origin);
  const passportUrl = `${base}/passport`;
  const isVerified = mode === 'verified';
  const payload = {
    eyebrow: isVerified ? 'Ink Passport · Verified by Helen' : 'Ink Passport · New Studio Entry',
    title: isVerified
      ? `Helen verified “${tattoo.title}”`
      : `“${tattoo.title}” added to your Ink Passport`,
    greeting: `Hi ${user.name},`,
    intro: isVerified
      ? 'Your tattoo record has been officially verified by Helen and now carries the studio verification seal inside your Ink Passport.'
      : 'Helen has recorded your latest tattoo session in your Ink Passport along with your guided 14-day aftercare checklist.',
    detailsRows: [
      { label: 'Piece', value: tattoo.title },
      { label: 'Placement', value: formatPlacement(tattoo.placement) },
      { label: 'Style', value: tattoo.style || 'Fine-Line' },
      { label: 'Session Date', value: formatUkDate(tattoo.tattooDate) },
    ],
    bodyParagraphs: [
      isVerified
        ? 'You can upload healed photos or update your personal journal notes anytime inside your Ink Passport.'
        : 'Tick off your aftercare checklist over the next 14 days and upload a healed photo whenever it has settled — Helen loves seeing how delicate fine lines heal.',
    ],
    ctaLabel: 'View My Ink Passport',
    ctaUrl: passportUrl,
    footnote: 'You can turn off Ink Passport tracking emails anytime under Studio Preferences in your account.',
  };
  return sendStudioEmail({
    eventType: 'passport_tattoo_update',
    category: 'passport',
    toEmail: user.email,
    toName: user.name,
    subject: isVerified
      ? `Verified by Helen: ${tattoo.title}`
      : `New piece logged in your Ink Passport: ${tattoo.title}`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `TATTOO-${tattoo.id}`,
  });
}

// 7. Ink Passport milestone unlocked email
export async function sendPassportMilestoneEmail(user, milestone, totalCount, origin) {
  const base = safeOrigin(origin);
  const passportUrl = `${base}/passport`;
  const payload = {
    eyebrow: 'Collector Milestone Unlocked',
    title: `${milestone.title} — ${totalCount} ${totalCount === 1 ? 'piece' : 'pieces'} recorded`,
    greeting: `Congratulations, ${user.name}!`,
    intro: `Your living gallery just reached a new milestone inside Tattoos by Helen: ${milestone.title}.`,
    detailsRows: [
      { label: 'Milestone', value: milestone.title },
      { label: 'Total Pieces', value: String(totalCount) },
      { label: 'Studio Perk', value: milestone.perk || 'Digital collector badge' },
    ],
    bodyParagraphs: [
      milestone.subtitle || 'Thank you for trusting Helen with every piece of your story.',
      'Open your Ink Passport to view your updated collector card and unlocked studio perks.',
    ],
    ctaLabel: 'Open My Collector Card',
    ctaUrl: passportUrl,
    footnote: 'You can turn off Ink Passport tracking emails anytime under Studio Preferences in your account.',
  };
  return sendStudioEmail({
    eventType: 'passport_milestone',
    category: 'passport',
    toEmail: user.email,
    toName: user.name,
    subject: `Milestone unlocked: ${milestone.title} — Tattoos by Helen`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `MILE-${milestone.count}`,
  });
}

// 8. Client confirmation for a placement enquiry
export async function sendEnquiryConfirmationEmail(enquiry, { awayEnabled = false, awayMessage = '' } = {}, origin) {
  const base = safeOrigin(origin);
  const payload = {
    eyebrow: 'Enquiry Received',
    title: 'Thank you for reaching out to Helen',
    greeting: `Hi ${enquiry.name},`,
    intro: 'Your tattoo enquiry has arrived safely in Helen’s studio inbox. She reads every message personally and will reply with thoughts on sizing, placement, and availability.',
    detailsRows: [
      { label: 'Placement', value: formatPlacement(enquiry.placement) },
      ...(enquiry.referencePiece ? [{ label: 'Reference Piece', value: enquiry.referencePiece }] : []),
      { label: 'Preferred Timing', value: enquiry.preferredTiming || 'Flexible' },
    ],
    callout: awayEnabled && awayMessage ? `Studio note: ${awayMessage}` : '',
    bodyParagraphs: [
      `Your idea: ${enquiry.idea}`,
      'If you’d like to track healed pieces, save inspiration photos, or keep vouchers handy while you wait, you’re always welcome to create a free Ink Passport.',
    ],
    ctaLabel: 'Explore the 3D Gallery',
    ctaUrl: base,
  };
  return sendStudioEmail({
    eventType: 'enquiry_received',
    category: 'bookings',
    toEmail: enquiry.email,
    toName: enquiry.name,
    subject: 'Enquiry received — Tattoos by Helen',
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `ENQ-${enquiry.id}`,
  });
}

// 9. Alert to Helen when a new placement enquiry arrives
export async function sendEnquiryAlertToHelen(enquiry, origin) {
  const config = getEmailConfig();
  const base = safeOrigin(origin);
  const payload = {
    eyebrow: 'Studio Desk Alert · New Enquiry',
    title: `New enquiry from ${enquiry.name}`,
    greeting: 'Hi Helen,',
    intro: 'A prospective client just submitted a placement enquiry through your website.',
    detailsRows: [
      { label: 'Client Name', value: enquiry.name },
      { label: 'Email', value: enquiry.email },
      { label: 'Placement', value: formatPlacement(enquiry.placement) },
      ...(enquiry.referencePiece ? [{ label: 'Reference Piece', value: enquiry.referencePiece }] : []),
      { label: 'Preferred Timing', value: enquiry.preferredTiming || 'Flexible' },
      { label: 'Inspiration Photo', value: enquiry.photoDataUrl ? 'Attached in Studio Desk' : 'None' },
    ],
    callout: enquiry.idea,
    bodyParagraphs: [
      'Open Studio Desk to view any attached inspiration photo, add a quote, reply, or book their appointment directly.',
    ],
    ctaLabel: 'Open Enquiries in Studio Desk',
    ctaUrl: `${base}/studio`,
  };
  return sendStudioEmail({
    eventType: 'enquiry_alert',
    category: 'studio_alert',
    toEmail: config.studioNotifyEmail,
    toName: 'Helen',
    subject: `New tattoo enquiry: ${enquiry.name} (${formatPlacement(enquiry.placement)})`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `ENQ-${enquiry.id}`,
  });
}

// 10. Client confirmation when Helen books an appointment
export async function sendAppointmentBookedEmail(appointment, origin) {
  const base = safeOrigin(origin);
  const payload = {
    eyebrow: 'Appointment Confirmed',
    title: `Your session with Helen is booked`,
    greeting: `Hi ${appointment.clientName},`,
    intro: `We can’t wait to welcome you to the studio! Here are the confirmed details for your upcoming session.`,
    detailsRows: [
      { label: 'Design / Piece', value: appointment.title },
      { label: 'Placement', value: formatPlacement(appointment.placement) },
      { label: 'Date', value: formatUkDate(appointment.appointmentDate) },
      { label: 'Time', value: appointment.appointmentTime },
      { label: 'Estimated Duration', value: `${appointment.durationMins} mins` },
      { label: 'Quoted Price', value: appointment.pricePence ? formatGbp(appointment.pricePence) : 'Confirmed in studio' },
      ...(appointment.depositPence
        ? [
            {
              label: 'Deposit',
              value: `${formatGbp(appointment.depositPence)} (${appointment.depositPaid ? 'Received' : 'Pending'})`,
            },
          ]
        : []),
    ],
    bodyParagraphs: [
      'Please bring valid, in-date photographic ID (18+ required by UK law — passport, photocard driving licence, or PASS card), eat well beforehand, and arrive a few minutes early.',
      'If you need to reschedule, please give at least 48 hours’ notice.',
    ],
    ctaLabel: 'Open Ink Passport',
    ctaUrl: `${base}/passport`,
  };
  return sendStudioEmail({
    eventType: 'appointment_booked',
    category: 'bookings',
    toEmail: appointment.clientEmail,
    toName: appointment.clientName,
    subject: `Appointment booked: ${formatUkDate(appointment.appointmentDate)} at ${appointment.appointmentTime} — Tattoos by Helen`,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `APPT-${appointment.id}`,
  });
}

// 11. Client update when an appointment is completed, cancelled, or rescheduled
export async function sendAppointmentUpdatedEmail(appointment, { changeType = 'rescheduled' } = {}, origin) {
  const base = safeOrigin(origin);
  const copy =
    changeType === 'completed'
      ? {
          eyebrow: 'Session Complete · Aftercare Reminder',
          title: 'Thank you for visiting Tattoos by Helen ♡',
          intro: `It was lovely having you in for “${appointment.title}”. Here’s a quick reminder of your gentle 14-day fine-line aftercare routine.`,
          subject: `Thank you & aftercare guide: ${appointment.title} — Tattoos by Helen`,
          body: [
            '1. Remove your studio wrap after 24 hours and wash gently with warm water and mild unscented soap.',
            '2. Pat dry with fresh kitchen towel — never rub delicate lines.',
            '3. Apply a whisper-thin layer of recommended balm 2–3 times daily, and avoid direct sun, baths, saunas, or swimming for 14 days.',
            'Let flaking ink shed naturally — never pick or scratch. Log your healed photo inside your Ink Passport once it settles!',
          ],
          ctaLabel: 'Track Healing in Ink Passport',
        }
      : changeType === 'cancelled'
        ? {
            eyebrow: 'Appointment Cancelled',
            title: 'Your studio appointment has been cancelled',
            intro: `Your booking for “${appointment.title}” on ${formatUkDate(appointment.appointmentDate)} at ${appointment.appointmentTime} has been cancelled in our diary.`,
            subject: `Appointment cancelled: ${formatUkDate(appointment.appointmentDate)} — Tattoos by Helen`,
            body: [
              'If you’d like to arrange a new date or have any questions, simply reply to this email or message Helen directly.',
            ],
            ctaLabel: 'Visit Tattoos by Helen',
          }
        : {
            eyebrow: 'Appointment Rescheduled',
            title: 'Your appointment time has been updated',
            intro: `Here are the new confirmed date and time for your upcoming session with Helen.`,
            subject: `Appointment updated: ${formatUkDate(appointment.appointmentDate)} at ${appointment.appointmentTime} — Tattoos by Helen`,
            body: [
              'Please remember to bring valid 18+ photo ID on the day. Reply directly if anything looks wrong.',
            ],
            ctaLabel: 'Open Ink Passport',
          };

  const payload = {
    eyebrow: copy.eyebrow,
    title: copy.title,
    greeting: `Hi ${appointment.clientName},`,
    intro: copy.intro,
    detailsRows: [
      { label: 'Design / Piece', value: appointment.title },
      { label: 'Placement', value: formatPlacement(appointment.placement) },
      { label: 'Date', value: formatUkDate(appointment.appointmentDate) },
      { label: 'Time', value: appointment.appointmentTime },
    ],
    bodyParagraphs: copy.body,
    ctaLabel: copy.ctaLabel,
    ctaUrl: changeType === 'cancelled' ? base : `${base}/passport`,
  };
  return sendStudioEmail({
    eventType: 'appointment_updated',
    category: 'bookings',
    toEmail: appointment.clientEmail,
    toName: appointment.clientName,
    subject: copy.subject,
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: `APPT-${appointment.id}`,
  });
}

// 12. Studio Desk test email
export async function sendTestStudioEmail(targetEmail, origin) {
  const config = getEmailConfig();
  const recipient = (targetEmail && String(targetEmail).trim()) || config.studioNotifyEmail;
  const base = safeOrigin(origin);
  const payload = {
    eyebrow: 'Studio Email Diagnostics',
    title: 'Your automated studio emails are working!',
    greeting: 'Hi Helen,',
    intro: 'This is a test notification sent from Studio Desk to preview the Tattoos by Helen branded email template and verify delivery settings.',
    detailsRows: [
      { label: 'Active Provider', value: config.activeProvider === 'studio_outbox' ? 'Studio Outbox Preview (local)' : config.activeProvider },
      { label: 'Sender', value: `${config.fromName} <${config.fromEmail}>` },
      { label: 'Reply-To', value: config.replyTo },
      { label: 'Voucher Emails', value: config.autoVouchers ? 'Enabled' : 'Paused' },
      { label: 'Ink Passport Emails', value: config.autoPassport ? 'Enabled' : 'Paused' },
      { label: 'Booking & Enquiry Emails', value: config.autoBookings ? 'Enabled' : 'Paused' },
    ],
    bodyParagraphs: [
      'When you deploy to Cloudflare, connecting Cloudflare Email Sending (send_email binding) or setting RESEND_API_KEY switches all outgoing messages to live inbox delivery automatically.',
    ],
    ctaLabel: 'Return to Studio Desk',
    ctaUrl: `${base}/studio`,
  };
  return sendStudioEmail({
    eventType: 'studio_test',
    category: 'studio_alert',
    toEmail: recipient,
    toName: 'Helen',
    subject: 'Test email — Tattoos by Helen Studio Desk',
    html: renderStudioEmail(payload),
    text: renderPlainText(payload),
    relatedRef: 'TEST',
    ignoreCategoryToggle: true,
  });
}
