import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import type { VoucherRow } from './types.ts';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

const COLOR_PARCHMENT = rgb(250 / 255, 248 / 255, 245 / 255); // #FAF8F5
const COLOR_WHITE = rgb(1, 1, 1);
const COLOR_OUTER_BORDER = rgb(197 / 255, 185 / 255, 174 / 255); // #C5B9AE
const COLOR_BOX_BORDER = rgb(216 / 255, 206 / 255, 196 / 255); // #D8CEC4
const COLOR_INK = rgb(44 / 255, 41 / 255, 38 / 255); // #2C2926
const COLOR_INK_SOFT = rgb(74 / 255, 67 / 255, 62 / 255); // #4A433E
const COLOR_MUTED = rgb(132 / 255, 122 / 255, 115 / 255); // #847A73
const COLOR_ROSEWOOD = rgb(155 / 255, 58 / 255, 71 / 255); // #9B3A47
const COLOR_SAGE_DEEP = rgb(36 / 255, 75 / 255, 60 / 255); // #244B3C

const SPRIG_PATHS = [
  { d: 'M12 23C42 21 76 17 110 21C136 24 155 21 168 18', width: 1.05, opacity: 0.9 },
  { d: 'M46 19C49 10 62 7 71 9C66 17 56 21 46 19Z', width: 0.95, opacity: 0.9 },
  { d: 'M49 20C54 27 61 34 71 36C69 27 60 22 49 20Z', width: 0.95, opacity: 0.9 },
  { d: 'M52 17L65 12', width: 0.65, opacity: 0.6 },
  { d: 'M86 19C90 11 102 8 112 10C106 18 96 22 86 19Z', width: 0.95, opacity: 0.9 },
  { d: 'M92 20C99 28 110 34 121 34C116 26 105 21 92 20Z', width: 0.95, opacity: 0.9 },
  { d: 'M126 22C132 14 143 12 153 15C146 21 136 24 126 22Z', width: 0.95, opacity: 0.9 },
  { d: 'M134 22C140 28 148 31 157 30C152 24 143 21 134 22Z', width: 0.95, opacity: 0.9 },
];

const SPRIG_CIRCLES = [
  { cx: 38, cy: 11, r: 2.2 },
  { cx: 101, cy: 36, r: 2.0 },
  { cx: 163, cy: 12, r: 1.6 },
];

// Standard PDF WinAnsi (Windows-1252) safe character sanitizer
export function toWinAnsi(input: unknown): string {
  const replaced = String(input ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '\u00B7')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2661\u2665\u2764\uFE0F]/g, '')
    .replace(/[\r\n\t]+/g, ' ');

  let out = '';
  for (const ch of replaced) {
    const cp = ch.codePointAt(0) ?? 0;
    // Printable ASCII, Latin-1 supplement, and key CP1252 punctuation (includes £ = 0xA3, · = 0xB7, €, etc.)
    if (
      (cp >= 0x20 && cp <= 0x7e) ||
      (cp >= 0xa0 && cp <= 0xff) ||
      cp === 0x20ac || // €
      cp === 0x2013 ||
      cp === 0x2014 ||
      cp === 0x2018 ||
      cp === 0x2019 ||
      cp === 0x201c ||
      cp === 0x201d ||
      cp === 0x2022 ||
      cp === 0x2026
    ) {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function formatGbpPlain(pence: number): string {
  const pounds = Number(pence || 0) / 100;
  return Number.isInteger(pounds)
    ? `£${pounds.toLocaleString('en-GB')}`
    : `£${pounds.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatUkDatePlain(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return toWinAnsi(iso);
  return toWinAnsi(
    d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
  );
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number, maxLines = 6): string[] {
  const clean = toWinAnsi(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines) {
          const last = lines[maxLines - 1];
          lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, -3).trim()}...` : last;
          return lines;
        }
        current = word;
      } else {
        // Single extra-long word: slice safely
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) break;
          chunk += ch;
        }
        lines.push(chunk || word.slice(0, 1));
        if (lines.length === maxLines) return lines;
        current = word.slice(chunk.length);
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawTrackedCentered(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  letterSpacing: number,
) {
  const clean = toWinAnsi(text);
  if (!clean) return;
  let totalWidth = 0;
  for (let i = 0; i < clean.length; i++) {
    totalWidth += font.widthOfTextAtSize(clean[i], size);
    if (i < clean.length - 1) totalWidth += letterSpacing;
  }
  let x = centerX - totalWidth / 2;
  for (let i = 0; i < clean.length; i++) {
    page.drawText(clean[i], { x, y, size, font, color });
    x += font.widthOfTextAtSize(clean[i], size) + letterSpacing;
  }
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
) {
  const clean = toWinAnsi(text);
  if (!clean) return;
  const width = font.widthOfTextAtSize(clean, size);
  page.drawText(clean, { x: centerX - width / 2, y, size, font, color });
}

function drawSprig(page: PDFPage, centerX: number, topY: number, targetWidth: number) {
  const scale = targetWidth / 180;
  const originX = centerX - targetWidth / 2;

  for (const path of SPRIG_PATHS) {
    page.drawSvgPath(path.d, {
      x: originX,
      y: topY,
      scale,
      borderColor: COLOR_ROSEWOOD,
      borderWidth: path.width,
      borderOpacity: path.opacity,
    });
  }
  for (const c of SPRIG_CIRCLES) {
    page.drawCircle({
      x: originX + c.cx * scale,
      y: topY - c.cy * scale,
      size: c.r * scale,
      borderColor: COLOR_ROSEWOOD,
      borderWidth: 0.75,
      borderOpacity: 0.85,
    });
  }
}

function drawCornerTicks(page: PDFPage, x: number, y: number, w: number, h: number, len = 14) {
  const opt = { thickness: 0.9, color: COLOR_ROSEWOOD, opacity: 0.55 };
  // Top-left
  page.drawLine({ start: { x, y: y + h }, end: { x: x + len, y: y + h }, ...opt });
  page.drawLine({ start: { x, y: y + h }, end: { x, y: y + h - len }, ...opt });
  // Top-right
  page.drawLine({ start: { x: x + w, y: y + h }, end: { x: x + w - len, y: y + h }, ...opt });
  page.drawLine({ start: { x: x + w, y: y + h }, end: { x: x + w, y: y + h - len }, ...opt });
  // Bottom-left
  page.drawLine({ start: { x, y }, end: { x: x + len, y }, ...opt });
  page.drawLine({ start: { x, y }, end: { x, y: y + len }, ...opt });
  // Bottom-right
  page.drawLine({ start: { x: x + w, y }, end: { x: x + w - len, y }, ...opt });
  page.drawLine({ start: { x: x + w, y }, end: { x: x + w, y: y + len }, ...opt });
}

export async function generateVoucherPdfBytes(voucher: VoucherRow, origin: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`Tattoos by Helen Gift Voucher - ${voucher.code}`));
  doc.setAuthor('Tattoos by Helen');
  doc.setSubject(toWinAnsi(`Single-use gift voucher for ${voucher.recipient_name} (${formatGbpPlain(voucher.amount_pence)})`));
  doc.setCreator('Tattoos by Helen Atelier');

  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  const centerX = A4_WIDTH / 2;

  const times = await doc.embedFont(StandardFonts.TimesRoman);
  const timesItalic = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const courierBold = await doc.embedFont(StandardFonts.CourierBold);

  // Outer pure white page background
  page.drawRectangle({ x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT, color: COLOR_WHITE });

  // Main parchment certificate card
  const cardW = 510;
  const cardH = 686;
  const cardX = (A4_WIDTH - cardW) / 2;
  const cardY = (A4_HEIGHT - cardH) / 2 + 12;
  const cardTop = cardY + cardH;

  page.drawRectangle({
    x: cardX,
    y: cardY,
    width: cardW,
    height: cardH,
    color: COLOR_PARCHMENT,
    borderColor: COLOR_OUTER_BORDER,
    borderWidth: 1,
  });

  // Inner rosewood frame
  const inset = 16;
  page.drawRectangle({
    x: cardX + inset,
    y: cardY + inset,
    width: cardW - inset * 2,
    height: cardH - inset * 2,
    borderColor: COLOR_ROSEWOOD,
    borderWidth: 0.85,
    borderOpacity: 0.45,
  });

  // Delicate outer-inner accent ticks
  drawCornerTicks(page, cardX + inset + 6, cardY + inset + 6, cardW - (inset + 6) * 2, cardH - (inset + 6) * 2, 14);

  // Top Header
  drawTrackedCentered(
    page,
    'FINE-LINE & BOTANICAL TATTOO ATELIER',
    centerX,
    cardTop - 68,
    helvetica,
    8.5,
    COLOR_MUTED,
    2.2,
  );

  drawCenteredText(page, 'Gift Voucher', centerX, cardTop - 122, times, 40, COLOR_INK);
  drawCenteredText(page, 'Tattoos by Helen', centerX, cardTop - 156, timesItalic, 27, COLOR_ROSEWOOD);

  // Botanical vector sprig divider
  drawSprig(page, centerX, cardTop - 178, 138);

  // Denomination
  drawCenteredText(page, formatGbpPlain(voucher.amount_pence), centerX, cardTop - 270, times, 56, COLOR_SAGE_DEEP);
  const styleLine = `${toWinAnsi(voucher.style_hint || 'Fine-Line & Botanical').toUpperCase()}  \u00B7  SINGLE-USE VOUCHER`;
  drawTrackedCentered(page, styleLine, centerX, cardTop - 294, helvetica, 8, COLOR_MUTED, 1.3);

  // Divider above recipient / sender columns
  const divLeft = cardX + 58;
  const divRight = cardX + cardW - 58;
  page.drawLine({
    start: { x: divLeft, y: cardTop - 320 },
    end: { x: divRight, y: cardTop - 320 },
    thickness: 0.7,
    color: COLOR_BOX_BORDER,
  });

  // Two-column Presented To / With Love From
  const colW = (divRight - divLeft - 28) / 2;
  const leftColCenter = divLeft + colW / 2;
  const rightColCenter = divRight - colW / 2;

  drawTrackedCentered(page, 'PRESENTED TO', leftColCenter, cardTop - 344, helvetica, 7.5, COLOR_MUTED, 1.6);
  const recipLines = wrapText(voucher.recipient_name || 'Recipient Name', times, 18, colW, 2);
  recipLines.forEach((line, i) => {
    drawCenteredText(page, line, leftColCenter, cardTop - 368 - i * 21, times, 18, COLOR_INK);
  });

  drawTrackedCentered(page, 'WITH LOVE FROM', rightColCenter, cardTop - 344, helvetica, 7.5, COLOR_MUTED, 1.6);
  const senderLines = wrapText(voucher.sender_name || 'With Love', times, 18, colW, 2);
  senderLines.forEach((line, i) => {
    drawCenteredText(page, line, rightColCenter, cardTop - 368 - i * 21, times, 18, COLOR_INK);
  });

  // Personal message (or fallback studio dedication)
  const rawMessage = toWinAnsi(voucher.message);
  const msgText = rawMessage
    ? `"${rawMessage}"`
    : 'Redeemable toward a bespoke tattoo session with Helen.';
  const msgLines = wrapText(msgText, timesItalic, 13.5, 360, 4);
  const msgStartY = cardTop - 428;
  msgLines.forEach((line, i) => {
    drawCenteredText(
      page,
      line,
      centerX,
      msgStartY - i * 19,
      timesItalic,
      13.5,
      rawMessage ? COLOR_INK_SOFT : COLOR_MUTED,
    );
  });

  // Bottom white inset redemption box
  const boxX = cardX + 38;
  const boxW = cardW - 76;
  const boxH = 152;
  const boxY = cardY + 38;

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: COLOR_WHITE,
    borderColor: COLOR_BOX_BORDER,
    borderWidth: 0.9,
  });

  // Vector QR code on right side of box
  const verifyUrl = `${origin.replace(/\/$/, '')}/studio?code=${encodeURIComponent(voucher.code)}`;
  const qr = QRCode.create(verifyUrl, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const quiet = 2;
  const qrInnerSize = 98;
  const qrFramePad = 6;
  const qrFrameSize = qrInnerSize + qrFramePad * 2;
  const qrFrameX = boxX + boxW - 18 - qrFrameSize;
  const qrFrameY = boxY + (boxH - qrFrameSize) / 2;

  page.drawRectangle({
    x: qrFrameX,
    y: qrFrameY,
    width: qrFrameSize,
    height: qrFrameSize,
    color: COLOR_PARCHMENT,
    borderColor: COLOR_ROSEWOOD,
    borderWidth: 0.65,
    borderOpacity: 0.55,
  });

  const cellSize = qrInnerSize / (moduleCount + quiet * 2);
  const qrLeft = qrFrameX + qrFramePad;
  const qrTop = qrFrameY + qrFramePad + qrInnerSize;

  for (let row = 0; row < moduleCount; row++) {
    for (let col = 0; col < moduleCount; col++) {
      if (qr.modules.get(row, col)) {
        page.drawRectangle({
          x: qrLeft + (col + quiet) * cellSize,
          y: qrTop - (row + quiet + 1) * cellSize,
          width: cellSize + 0.08,
          height: cellSize + 0.08,
          color: COLOR_INK,
        });
      }
    }
  }

  // Left side details inside redemption box
  const leftX = boxX + 22;
  const leftMaxW = qrFrameX - leftX - 18;

  page.drawText('UNIQUE REDEMPTION CODE', {
    x: leftX,
    y: boxY + boxH - 28,
    size: 7,
    font: helveticaBold,
    color: COLOR_MUTED,
  });

  page.drawText(toWinAnsi(voucher.code), {
    x: leftX,
    y: boxY + boxH - 52,
    size: 18,
    font: courierBold,
    color: COLOR_INK,
  });

  const issueDate = formatUkDatePlain(voucher.paid_at || voucher.created_at);
  const expiryDate = formatUkDatePlain(voucher.expires_at);
  page.drawText(toWinAnsi(`Issued: ${issueDate}  \u00B7  Valid until: ${expiryDate}`), {
    x: leftX,
    y: boxY + boxH - 72,
    size: 8.5,
    font: helvetica,
    color: COLOR_INK_SOFT,
  });

  const isExpired = voucher.status === 'active' && new Date(voucher.expires_at).getTime() < Date.now();
  let legalTopY = boxY + boxH - 93;

  if (voucher.status === 'redeemed' && voucher.redeemed_at) {
    page.drawText(toWinAnsi(`Redeemed on ${formatUkDatePlain(voucher.redeemed_at)} - single use complete`), {
      x: leftX,
      y: legalTopY,
      size: 7.5,
      font: helveticaBold,
      color: COLOR_ROSEWOOD,
    });
    legalTopY -= 13;
  } else if (isExpired) {
    page.drawText(toWinAnsi(`Expired on ${expiryDate} - 6-month period elapsed`), {
      x: leftX,
      y: legalTopY,
      size: 7.5,
      font: helveticaBold,
      color: COLOR_ROSEWOOD,
    });
    legalTopY -= 13;
  } else if (voucher.status === 'void') {
    page.drawText('Voucher voided - no longer redeemable', {
      x: leftX,
      y: legalTopY,
      size: 7.5,
      font: helveticaBold,
      color: COLOR_ROSEWOOD,
    });
    legalTopY -= 13;
  }

  const legalCopy =
    'Valid 6 months from issue \u00B7 Single-use only \u00B7 Non-transferable \u00B7 Strictly no resale or cash alternative \u00B7 18+ valid photo ID required \u00B7 Full terms: tattoosbyhelen.co.uk/legal#vouchers';
  const legalLines = wrapText(legalCopy, helvetica, 7, leftMaxW, 4);
  legalLines.forEach((line, i) => {
    page.drawText(line, {
      x: leftX,
      y: legalTopY - i * 10,
      size: 7,
      font: helvetica,
      color: COLOR_MUTED,
    });
  });

  // Subtle diagonal watermark for redeemed / void / expired vouchers
  const watermarkText =
    voucher.status === 'redeemed'
      ? 'REDEEMED'
      : voucher.status === 'void'
        ? 'VOIDED'
        : isExpired
          ? 'EXPIRED'
          : '';
  if (watermarkText) {
    const wmSize = 62;
    const wmW = helveticaBold.widthOfTextAtSize(watermarkText, wmSize);
    const angle = 32;
    const rad = (angle * Math.PI) / 180;
    page.drawText(watermarkText, {
      x: centerX - (wmW / 2) * Math.cos(rad) + (wmSize / 3) * Math.sin(rad),
      y: cardY + cardH / 2 - (wmW / 2) * Math.sin(rad) - (wmSize / 3) * Math.cos(rad),
      size: wmSize,
      font: helveticaBold,
      color: COLOR_ROSEWOOD,
      opacity: 0.14,
      rotate: degrees(angle),
    });
  }

  // Footer note on A4 margin below card
  drawCenteredText(
    page,
    'tattoosbyhelen.co.uk  \u00B7  Present this certificate (printed or on your phone) at your studio appointment',
    centerX,
    58,
    helvetica,
    8,
    COLOR_MUTED,
  );

  return doc.save();
}
