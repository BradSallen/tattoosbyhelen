import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Gift,
  Landmark,
  Plus,
  Printer,
  QrCode,
  Share2,
  X,
} from 'lucide-react';
import { BotanicalSprig } from './BotanicalMotifs';
import { downloadVoucherPdf, shareVoucherPdf } from '../utils/voucherPdf';
import { formatGbp, formatUkDate, type VoucherRecord } from '../types';

type PaymentMethod = 'cash' | 'card_in_studio' | 'bank_transfer' | 'complimentary';

interface PaymentOption {
  value: PaymentMethod;
  label: string;
  badgeText: string;
  icon: typeof Banknote;
}

const PAYMENT_OPTIONS: readonly PaymentOption[] = [
  { value: 'cash', label: 'Cash', badgeText: 'Paid via Cash', icon: Banknote },
  { value: 'card_in_studio', label: 'Card Reader', badgeText: 'Paid via Card Reader', icon: CreditCard },
  { value: 'bank_transfer', label: 'Bank Transfer', badgeText: 'Paid via Bank Transfer', icon: Landmark },
  { value: 'complimentary', label: 'Complimentary', badgeText: 'Complimentary Gift', icon: Gift },
];

const PAYMENT_BADGE_MAP: Record<string, string> = {
  cash: 'Paid via Cash',
  card_in_studio: 'Paid via Card Reader',
  bank_transfer: 'Paid via Bank Transfer',
  complimentary: 'Complimentary Gift',
};

const PRESET_AMOUNTS = [5000, 7500, 10000, 15000, 20000] as const;

const STYLE_HINTS = [
  'Fine-Line & Botanical',
  'Delicate Script & Initials',
  'Micro-Realism & Florals',
  'Ornamental & Dotwork',
  'Patchwork & Flash Pieces',
  'In-Studio Gift Voucher',
] as const;

export interface CashVoucherPanelProps {
  open: boolean;
  onClose: () => void;
  onIssued: (voucher: VoucherRecord, qrDataUrl: string) => void;
}

interface IssuedState {
  voucher: VoucherRecord;
  qrDataUrl: string;
  paymentMethod: PaymentMethod;
}

export function CashVoucherPanel({ open, onClose, onIssued }: CashVoucherPanelProps) {
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountPence, setAmountPence] = useState<number>(10000);
  const [isCustom, setIsCustom] = useState<boolean>(false);
  const [customPounds, setCustomPounds] = useState<string>('120');
  const [recipientName, setRecipientName] = useState<string>('');
  const [senderName, setSenderName] = useState<string>('In-Studio Gift');
  const [buyerEmail, setBuyerEmail] = useState<string>('');
  const [styleHint, setStyleHint] = useState<string>(STYLE_HINTS[0]);
  const [message, setMessage] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [issued, setIssued] = useState<IssuedState | null>(null);
  const [confirmVisible, setConfirmVisible] = useState<boolean>(false);
  const [pdfBusy, setPdfBusy] = useState<'download' | 'share' | null>(null);
  const [pdfError, setPdfError] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const copyTimerRef = useRef<number | null>(null);

  const parsedCustom = Number(customPounds);
  const effectivePence = isCustom
    ? Number.isFinite(parsedCustom)
      ? Math.round(parsedCustom * 100)
      : 0
    : amountPence;

  function clearCopyTimer() {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  function resetForm() {
    clearCopyTimer();
    setPaymentMethod('cash');
    setAmountPence(10000);
    setIsCustom(false);
    setCustomPounds('120');
    setRecipientName('');
    setSenderName('In-Studio Gift');
    setBuyerEmail('');
    setStyleHint(STYLE_HINTS[0]);
    setMessage('');
    setError('');
    setIssued(null);
    setConfirmVisible(false);
    setPdfBusy(null);
    setPdfError('');
    setCopied(false);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    setError('');
    setCopied(false);

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, submitting, onClose]);

  useEffect(() => {
    if (!issued) {
      setConfirmVisible(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      setConfirmVisible(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [issued]);

  useEffect(() => {
    return () => clearCopyTimer();
  }, []);

  if (!open || typeof document === 'undefined') return null;

  function handleBackdropClose() {
    if (!submitting) {
      onClose();
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');

    if (!Number.isFinite(effectivePence) || effectivePence < 1000 || effectivePence > 100000) {
      setError('Please enter a voucher value between £10 and £1,000.');
      return;
    }

    const cleanRecipient = recipientName.trim();
    if (!cleanRecipient) {
      setError('Please enter the recipient’s name.');
      return;
    }

    const cleanEmail = buyerEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address, or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/vouchers/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPence: effectivePence,
          recipientName: cleanRecipient,
          senderName: senderName.trim() || 'In-Studio Gift',
          buyerEmail: cleanEmail,
          message: message.trim().slice(0, 180),
          styleHint,
          paymentMethod,
        }),
      });

      let data: { voucher?: VoucherRecord; qrDataUrl?: string; error?: string } = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }

      if (!res.ok) {
        setError(data.error || 'Could not issue voucher. Please try again.');
        return;
      }

      if (!data.voucher || !data.qrDataUrl) {
        setError('Server returned an incomplete voucher response. Please check the ledger.');
        return;
      }

      onIssued(data.voucher, data.qrDataUrl);
      setIssued({
        voucher: data.voucher,
        qrDataUrl: data.qrDataUrl,
        paymentMethod,
      });
    } catch {
      setError('Unable to reach the studio server. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyCode(code: string) {
    let success = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(code);
        success = true;
      } catch {
        success = false;
      }
    }
    if (!success) {
      try {
        const helper = document.createElement('textarea');
        helper.value = code;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        success = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      clearCopyTimer();
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2200);
    }
  }

  const paymentBadgeLabel = issued
    ? PAYMENT_BADGE_MAP[issued.voucher.paymentProvider] ||
      PAYMENT_BADGE_MAP[issued.paymentMethod] ||
      'Paid In Studio'
    : '';

  return createPortal(
    <div
      className="overlay-backdrop no-print"
      onClick={handleBackdropClose}
      style={{
        zIndex: 200,
        padding:
          'max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
      }}
    >
      <div
        className="modal-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cash-voucher-panel-title"
        style={{
          width: 'min(560px, 100%)',
          maxHeight: '88dvh',
          overflowY: 'auto',
          padding: 'clamp(16px, 3vw, 24px)',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div>
            <span className="eyebrow" style={{ fontSize: '0.68rem' }}>
              {issued ? 'Ready to Print & Hand Over' : 'In-Studio Voucher Counter'}
            </span>
            <h2
              id="cash-voucher-panel-title"
              className="font-serif"
              style={{
                margin: '4px 0 0',
                fontSize: 'clamp(1.6rem, 4vw, 1.95rem)',
                fontWeight: 400,
                lineHeight: 1.06,
              }}
            >
              {issued ? 'Voucher Issued' : 'Issue Cash / Studio Voucher'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: 6, minWidth: 36, minHeight: 36, flexShrink: 0 }}
            aria-label="Close cash voucher panel"
            disabled={submitting}
            onClick={handleBackdropClose}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ margin: '10px 0 14px' }}>
          <BotanicalSprig width={108} />
        </div>

        {issued ? (
          <div
            style={{
              opacity: confirmVisible ? 1 : 0,
              transform: confirmVisible ? 'translateY(0)' : 'translateY(8px)',
              transition: 'opacity 0.28s ease, transform 0.28s ease',
              display: 'flex',
              flexDirection: 'column',
              gap: 18,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span
                className="badge"
                style={{
                  background: 'rgba(110, 127, 107, 0.12)',
                  color: 'var(--sage)',
                  border: '1px solid rgba(110, 127, 107, 0.28)',
                }}
              >
                <CheckCircle2 size={13} />
                {paymentBadgeLabel}
              </span>
              <span className="tiny-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <QrCode size={13} />
                Active &amp; Scannable
              </span>
            </div>

            <div
              style={{
                background: 'var(--bg-cream)',
                border: '1px solid var(--hairline)',
                borderRadius: 'var(--radius-md)',
                padding: '22px 20px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 14,
              }}
            >
              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--rosewood)',
                  borderRadius: 10,
                  padding: 12,
                  boxShadow: '0 8px 24px rgba(44, 41, 38, 0.06)',
                }}
              >
                <img
                  src={issued.qrDataUrl}
                  alt={`QR code for voucher ${issued.voucher.code}`}
                  width={176}
                  height={176}
                  style={{
                    width: 'min(176px, 52vw)',
                    height: 'min(176px, 52vw)',
                    display: 'block',
                    imageRendering: 'pixelated',
                  }}
                />
              </div>

              <div>
                <div className="tiny-muted" style={{ letterSpacing: '0.16em', textTransform: 'uppercase', fontSize: '0.66rem' }}>
                  Unique Voucher Code
                </div>
                <div
                  className="voucher-code-mono"
                  style={{ marginTop: 4, fontSize: '1.38rem', letterSpacing: '0.14em' }}
                >
                  {issued.voucher.code}
                </div>
                <p className="tiny-muted" style={{ margin: '6px 0 0' }}>
                  Valid until <strong>{formatUkDate(issued.voucher.expiresAt)}</strong> (6 months) · Point a phone
                  camera here to test-scan before printing.
                </p>
              </div>

              <div
                style={{
                  width: '100%',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 12,
                  paddingTop: 14,
                  marginTop: 2,
                  borderTop: '1px solid var(--hairline)',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div className="tiny-muted" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
                    Recipient
                  </div>
                  <div style={{ marginTop: 2, fontWeight: 400, fontSize: '0.96rem' }}>
                    {issued.voucher.recipientName}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="tiny-muted" style={{ fontSize: '0.66rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>
                    Value
                  </div>
                  <div
                    className="font-serif"
                    style={{ marginTop: 1, fontSize: '1.45rem', lineHeight: 1.05, fontWeight: 500 }}
                  >
                    {formatGbp(issued.voucher.amountPence)}
                  </div>
                </div>
              </div>
            </div>

            {pdfError && (
              <div className="alert alert-error" role="alert">
                {pdfError}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={pdfBusy !== null}
                onClick={async () => {
                  setPdfBusy('share');
                  setPdfError('');
                  try {
                    await shareVoucherPdf(issued.voucher.code, issued.voucher.recipientName);
                  } catch (err) {
                    setPdfError(err instanceof Error ? err.message : 'Could not share PDF.');
                  } finally {
                    setPdfBusy(null);
                  }
                }}
              >
                <Share2 size={15} />
                {pdfBusy === 'share' ? 'Preparing PDF…' : 'Send / Share PDF'}
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={pdfBusy !== null}
                  onClick={async () => {
                    setPdfBusy('download');
                    setPdfError('');
                    try {
                      await downloadVoucherPdf(issued.voucher.code);
                    } catch (err) {
                      setPdfError(err instanceof Error ? err.message : 'Could not save PDF.');
                    } finally {
                      setPdfBusy(null);
                    }
                  }}
                >
                  <Download size={15} />
                  {pdfBusy === 'download' ? 'Saving…' : 'Save PDF'}
                </button>
                <Link
                  to={`/voucher/${encodeURIComponent(issued.voucher.code)}`}
                  className="btn btn-outline"
                  onClick={onClose}
                >
                  <Printer size={15} />
                  Open Certificate
                </Link>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ border: '1px solid var(--hairline)' }}
                  onClick={() => handleCopyCode(issued.voucher.code)}
                >
                  {copied ? <Check size={15} style={{ color: 'var(--sage)' }} /> : <Copy size={15} />}
                  {copied ? 'Code Copied' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ border: '1px solid var(--hairline)' }}
                  onClick={resetForm}
                >
                  <Plus size={15} />
                  Issue Another
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p className="tiny-muted" style={{ margin: 0, lineHeight: 1.55 }}>
              Record an in-studio cash, card reader, bank transfer, or complimentary voucher to immediately generate a
              unique single-use <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>TBH-XXXX-XXXX</span> code and printable QR certificate.
              <br />
              <strong>6-month maximum redemption · Non-transferable · Strictly no resale · 18+ ID required</strong>{' '}
              (
              <Link to="/legal#vouchers" target="_blank" rel="noopener noreferrer" className="terms-inline-link">
                Voucher Terms
              </Link>
              ).
            </p>

            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}

            <div className="field">
              <label>Payment Method</label>
              <div
                role="radiogroup"
                aria-label="Payment method"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                }}
              >
                {PAYMENT_OPTIONS.map((option) => {
                  const Icon = option.icon;
                  const active = paymentMethod === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setPaymentMethod(option.value)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        padding: '9px 8px',
                        borderRadius: 'var(--radius-pill)',
                        border: active ? '1px solid var(--rosewood-deep)' : '1px solid var(--hairline)',
                        background: active ? 'var(--rosewood-deep)' : 'var(--bg-cream)',
                        color: active ? '#fffdfa' : 'var(--ink-secondary)',
                        fontSize: '0.68rem',
                        fontWeight: 400,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      <Icon size={13} />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field">
              <label>Voucher Value (£ GBP)</label>
              <div className="amount-grid">
                {PRESET_AMOUNTS.map((pence) => (
                  <button
                    key={pence}
                    type="button"
                    className={`amount-pill ${!isCustom && amountPence === pence ? 'active' : ''}`}
                    onClick={() => {
                      setIsCustom(false);
                      setAmountPence(pence);
                    }}
                  >
                    {formatGbp(pence)}
                  </button>
                ))}
                <button
                  type="button"
                  className={`amount-pill ${isCustom ? 'active' : ''}`}
                  style={{ fontFamily: 'var(--font-serif)', fontSize: '1.15rem', fontWeight: 500 }}
                  onClick={() => setIsCustom(true)}
                >
                  Custom
                </button>
              </div>
              {isCustom && (
                <div style={{ marginTop: 8 }}>
                  <input
                    id="cash-v-custom"
                    type="number"
                    min={10}
                    max={1000}
                    step="0.01"
                    className="input font-serif"
                    style={{ fontSize: '1.25rem', padding: '9px 14px' }}
                    value={customPounds}
                    onChange={(e) => setCustomPounds(e.target.value)}
                    placeholder="Enter amount (£10–£1,000)"
                    aria-label="Custom voucher amount in pounds"
                  />
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
              <div className="field">
                <label htmlFor="cash-v-recipient">Recipient Name *</label>
                <input
                  id="cash-v-recipient"
                  className="input"
                  required
                  maxLength={80}
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Sophie Bennett"
                />
              </div>

              <div className="field">
                <label htmlFor="cash-v-sender">From / Gifted By</label>
                <input
                  id="cash-v-sender"
                  className="input"
                  maxLength={80}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="In-Studio Gift"
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
              <div className="field">
                <label htmlFor="cash-v-email">
                  Client Email <span className="tiny-muted">(optional)</span>
                </label>
                <input
                  id="cash-v-email"
                  type="email"
                  className="input"
                  maxLength={120}
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="client@example.com"
                />
              </div>

              <div className="field">
                <label htmlFor="cash-v-style">Style Hint</label>
                <select
                  id="cash-v-style"
                  className="select"
                  value={styleHint}
                  onChange={(e) => setStyleHint(e.target.value)}
                >
                  {STYLE_HINTS.map((hint) => (
                    <option key={hint} value={hint}>
                      {hint}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="cash-v-message">
                Personal Note <span className="tiny-muted">({message.length}/180 · optional)</span>
              </label>
              <textarea
                id="cash-v-message"
                className="textarea"
                maxLength={180}
                style={{ minHeight: 74 }}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Wishing you something delicate with Helen…"
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={submitting}
                onClick={handleBackdropClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: '1 1 210px' }}
                disabled={submitting}
              >
                <QrCode size={15} />
                {submitting
                  ? 'Minting QR Voucher…'
                  : `Issue ${effectivePence >= 1000 && effectivePence <= 100000 ? formatGbp(effectivePence) : ''} Voucher & QR`.replace(/\s+/g, ' ')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
