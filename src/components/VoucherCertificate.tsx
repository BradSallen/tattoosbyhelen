import { useEffect, useState } from 'react';
import { BotanicalSprig } from './BotanicalMotifs';
import { addSixMonths, formatGbp, formatUkDate } from '../types';

interface VoucherCertificateProps {
  amountPence: number;
  recipientName: string;
  senderName: string;
  message: string;
  styleHint: string;
  code?: string;
  status?: 'active' | 'redeemed' | 'void' | 'pending_payment' | 'preview';
  createdAt?: string;
  expiresAt?: string;
  redeemedAt?: string | null;
  isExpired?: boolean;
  qrDataUrl?: string | null;
}

export function VoucherCertificate({
  amountPence,
  recipientName,
  senderName,
  message,
  styleHint,
  code = 'TBH-••••-••••',
  status = 'preview',
  createdAt,
  expiresAt,
  redeemedAt,
  isExpired: isExpiredProp,
  qrDataUrl,
}: VoucherCertificateProps) {
  const derivedExpired =
    status === 'active' &&
    Boolean(isExpiredProp || (expiresAt && new Date(expiresAt).getTime() < Date.now()));
  const showWatermark =
    status === 'pending_payment' || status === 'redeemed' || status === 'void' || derivedExpired;
  const watermarkText =
    status === 'pending_payment'
      ? 'Awaiting Payment'
      : status === 'redeemed'
        ? 'Redeemed'
        : status === 'void'
          ? 'Voided'
          : 'Expired';
  // Set in the browser, so the page built in advance never shows its build date.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const today = formatUkDate(now?.toISOString());
  const defaultExpiry = formatUkDate(now && addSixMonths(now).toISOString());

  return (
    <div className="voucher-certificate">
      <div className="voucher-inner-border">
        {showWatermark && (
          <div className="voucher-watermark" aria-label={`Voucher ${watermarkText.toLowerCase()}`}>
            <span>{watermarkText}</span>
          </div>
        )}

        <div className="eyebrow" style={{ fontSize: '0.68rem', letterSpacing: '0.22em' }}>
          Fine-Line Tattoo Atelier
        </div>

        <h2
          className="font-serif"
          style={{
            margin: '8px 0 0',
            fontSize: 'clamp(2.1rem, 4vw, 2.9rem)',
            fontWeight: 300,
            lineHeight: 0.98,
          }}
        >
          Gift Voucher
        </h2>
        <div
          className="font-script"
          style={{
            fontSize: 'clamp(2.3rem, 4.4vw, 3.1rem)',
            lineHeight: 0.9,
            marginTop: -4,
          }}
        >
          Tattoos by Helen
        </div>

        <div style={{ margin: '14px 0' }}>
          <BotanicalSprig width={150} />
        </div>

        <div className="voucher-amount-display">{formatGbp(amountPence || 0)}</div>
        <div className="tiny-muted" style={{ letterSpacing: '0.1em', textTransform: 'uppercase', fontSize: '0.69rem' }}>
          {styleHint || 'Fine-Line & Botanical'} · Single-Use Voucher
        </div>

        <div className="voucher-details-grid">
          <div>
            <div className="chapter-stat-label">Presented To</div>
            <div className="font-serif" style={{ fontSize: '1.3rem', marginTop: 2 }}>
              {recipientName.trim() || 'Recipient Name'}
            </div>
          </div>
          <div>
            <div className="chapter-stat-label">With Love From</div>
            <div className="font-serif" style={{ fontSize: '1.3rem', marginTop: 2 }}>
              {senderName.trim() || 'Your Name'}
            </div>
          </div>
        </div>

        {message.trim() ? (
          <p
            className="font-serif"
            style={{
              fontStyle: 'italic',
              fontSize: '1.12rem',
              lineHeight: 1.55,
              color: 'var(--ink-secondary)',
              margin: '12px auto 0',
              maxWidth: 420,
            }}
          >
            “{message.trim()}”
          </p>
        ) : (
          <p
            className="font-serif"
            style={{
              fontStyle: 'italic',
              fontSize: '1.04rem',
              color: 'var(--ink-muted)',
              margin: '12px auto 0',
            }}
          >
            Redeemable toward a bespoke tattoo session with Helen. ♡
          </p>
        )}

        <div className="voucher-code-bar">
          <div>
            <div className="chapter-stat-label">Unique Redemption Code</div>
            <div className="voucher-code-mono" style={{ marginTop: 3 }}>
              {code}
            </div>
            <div className="tiny-muted" style={{ fontSize: '0.73rem', marginTop: 6 }}>
              {status === 'pending_payment' ? (
                <>
                  Ordered: {createdAt ? formatUkDate(createdAt) : today}
                  {' · '}
                  Valid 6 months once payment is confirmed
                </>
              ) : (
                <>
                  Issued: {createdAt ? formatUkDate(createdAt) : today}
                  {' · '}
                  Valid until: {expiresAt ? formatUkDate(expiresAt) : defaultExpiry}
                </>
              )}
            </div>
            {status === 'redeemed' && redeemedAt && (
              <div style={{ color: 'var(--crimson)', fontSize: '0.74rem', marginTop: 4 }}>
                Redeemed on {formatUkDate(redeemedAt)} — single use complete
              </div>
            )}
            {derivedExpired && (
              <div style={{ color: 'var(--crimson)', fontSize: '0.74rem', marginTop: 4 }}>
                Expired on {formatUkDate(expiresAt)} — 6-month redemption period elapsed
              </div>
            )}
            <div className="tiny-muted" style={{ fontSize: '0.67rem', marginTop: 5, lineHeight: 1.45 }}>
              Valid 6 months from issue · Single-use only · Non-transferable · Strictly no resale or cash alternative
              · 18+ valid photo ID required · Terms: /legal#vouchers
            </div>
          </div>

          {qrDataUrl ? (
            <img src={qrDataUrl} alt={`QR code for voucher ${code}`} className="voucher-qr" />
          ) : (
            <div
              className="voucher-qr"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '0.62rem',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--ink-muted)',
                textAlign: 'center',
                lineHeight: 1.3,
                padding: 8,
              }}
            >
              {status === 'pending_payment' ? 'QR unlocks once Helen confirms payment' : 'QR generated upon issue'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
