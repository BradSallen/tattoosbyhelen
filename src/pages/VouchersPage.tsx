import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import { VoucherCertificate } from '../components/VoucherCertificate';
import { formatGbp } from '../types';

const PRESET_AMOUNTS = [5000, 7500, 10000, 15000, 20000];
const STYLE_HINTS = [
  'Fine-Line & Botanical',
  'Delicate Script & Initials',
  'Micro-Realism & Florals',
  'Ornamental & Dotwork',
  'Patchwork & Flash Pieces',
];

interface VouchersPageProps {
  hasBanner: boolean;
}

export function VouchersPage({ hasBanner }: VouchersPageProps) {
  const navigate = useNavigate();

  const [amountPence, setAmountPence] = useState(10000);
  const [isCustom, setIsCustom] = useState(false);
  const [customPounds, setCustomPounds] = useState('120');
  const [styleHint, setStyleHint] = useState(STYLE_HINTS[0]);
  const [recipientName, setRecipientName] = useState('');
  const [senderName, setSenderName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState<'bank_transfer' | 'cash'>('bank_transfer');
  const [message, setMessage] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);

  const effectivePence = isCustom
    ? Math.round((Number(customPounds) || 0) * 100)
    : amountPence;

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (effectivePence < 2500 || effectivePence > 50000) {
      setError('Please choose a voucher value between £25 and £500.');
      return;
    }
    if (!recipientName.trim() || !senderName.trim() || !buyerEmail.trim()) {
      setError('Please fill in recipient, sender, and email fields.');
      return;
    }
    if (!acceptedTerms) {
      setError(
        'Please confirm you accept the Gift Voucher Terms & Conditions (6-month expiry, 18+ age requirement, non-transferable, no resale).',
      );
      return;
    }

    setProcessing(true);
    try {
      const res = await fetch('/api/vouchers/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPence: effectivePence,
          recipientName,
          senderName,
          buyerEmail,
          buyerPhone,
          message,
          styleHint,
          preferredPaymentMethod,
          acceptedTerms,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Unable to submit voucher order.');
        return;
      }

      if (data.voucher && data.voucher.code) {
        navigate(`/voucher/${encodeURIComponent(data.voucher.code)}`, {
          state: { voucher: data.voucher, qrDataUrl: null, justOrdered: true },
        });
      }
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      <header className="page-header">
        <span className="eyebrow">Single-Use Printable Gift Certificates</span>
        <h1 className="page-title">
          Gift Vouchers
          <span className="page-script">thoughtfully given</span>
        </h1>
        <div style={{ margin: '12px 0' }}>
          <BotanicalSprig width={150} />
        </div>
        <p className="page-lead">
          Give a tattoo with Helen in Reading, Berkshire. Personalise your certificate below and send your order directly to Helen. Once she receives your bank
          transfer or cash payment and confirms it at Studio Desk, your unique printable QR voucher unlocks for a
          full 6 months.
        </p>
      </header>

      <div className="voucher-layout">
        {/* Form Builder */}
        <form className="paper-card" style={{ padding: 'clamp(24px, 3vw, 34px)' }} onSubmit={handleSubmitOrder}>
          <h2 className="font-serif" style={{ margin: '0 0 18px', fontSize: '1.75rem', fontWeight: 400 }}>
            Personalise Your Voucher
          </h2>

          {error && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              {error}
            </div>
          )}

          <div className="field" style={{ marginBottom: 18 }}>
            <label>Choose Value (£ GBP)</label>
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
                style={{ fontSize: '1.15rem', fontFamily: 'var(--font-serif)', fontWeight: 500 }}
                onClick={() => setIsCustom(true)}
              >
                Custom
              </button>
            </div>
            {isCustom && (
              <div style={{ marginTop: 10 }}>
                <input
                  type="number"
                  min={25}
                  max={500}
                  step={5}
                  className="input"
                  value={customPounds}
                  onChange={(e) => setCustomPounds(e.target.value)}
                  placeholder="Enter amount (£25–£500)"
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            <div className="field">
              <label htmlFor="v-style">Style Suggestion</label>
              <select
                id="v-style"
                className="select"
                value={styleHint}
                onChange={(e) => setStyleHint(e.target.value)}
              >
                {STYLE_HINTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="v-recipient">Recipient’s Name</label>
              <input
                id="v-recipient"
                className="input"
                required
                maxLength={80}
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Sophie"
              />
            </div>

            <div className="field">
              <label htmlFor="v-sender">From (Your Name)</label>
              <input
                id="v-sender"
                className="input"
                required
                maxLength={80}
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="e.g. Mum & Dad"
              />
            </div>

            <div className="field">
              <label htmlFor="v-email">Your Email (for Order Updates &amp; Ink Passport)</label>
              <input
                id="v-email"
                type="email"
                className="input"
                required
                value={buyerEmail}
                onChange={(e) => setBuyerEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="field">
              <label htmlFor="v-phone">
                Phone / WhatsApp <span className="tiny-muted">(Optional — for bank payment link)</span>
              </label>
              <input
                id="v-phone"
                type="tel"
                className="input"
                maxLength={30}
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="e.g. 07700 900123"
              />
            </div>

            <div className="field">
              <label>How would you like to pay Helen?</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  className={`amount-pill ${preferredPaymentMethod === 'bank_transfer' ? 'active' : ''}`}
                  style={{ fontSize: '0.96rem', fontFamily: 'var(--font-sans)', fontWeight: 400, padding: '11px 12px' }}
                  onClick={() => setPreferredPaymentMethod('bank_transfer')}
                >
                  Bank Payment Link
                </button>
                <button
                  type="button"
                  className={`amount-pill ${preferredPaymentMethod === 'cash' ? 'active' : ''}`}
                  style={{ fontSize: '0.96rem', fontFamily: 'var(--font-sans)', fontWeight: 400, padding: '11px 12px' }}
                  onClick={() => setPreferredPaymentMethod('cash')}
                >
                  Cash in Studio
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="v-msg">
                Personal Note <span className="tiny-muted">({message.length}/180)</span>
              </label>
              <textarea
                id="v-msg"
                className="textarea"
                maxLength={180}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Happy birthday! Treat yourself to something delicate with Helen…"
              />
            </div>

            <div className="terms-summary-box">
              <strong style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>Key Gift Voucher Terms:</strong>
              <ul>
                <li>
                  <strong>6-month maximum redemption</strong> from the date of issue (no extensions or refunds once
                  expired).
                </li>
                <li>
                  <strong>Strictly non-transferable</strong> (named recipient only) &amp;{' '}
                  <strong>no resale, auction, or commercial use</strong>.
                </li>
                <li>
                  <strong>Single-use only</strong> · no cash alternative or change.
                </li>
                <li>
                  <strong>18+ only</strong> with valid photo ID (UK law — <em>Tattooing of Minors Act 1969</em>).
                </li>
              </ul>
              <Link
                to="/legal#vouchers"
                target="_blank"
                rel="noopener noreferrer"
                className="terms-inline-link"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                Read full Gift Voucher Terms &amp; Conditions <ExternalLink size={12} />
              </Link>
            </div>

            <label className="terms-consent-row" htmlFor="v-accept-terms">
              <input
                id="v-accept-terms"
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                required
              />
              <span>
                I confirm the recipient will be aged 18+ with valid photo ID and I agree to the{' '}
                <Link
                  to="/legal#vouchers"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="terms-inline-link"
                >
                  Gift Voucher Terms &amp; Conditions
                </Link>{' '}
                (6-month expiry, non-transferable, strictly no resale, single-use).
              </span>
            </label>

            <div className="alert alert-info" style={{ fontSize: '0.82rem' }}>
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--sage)' }} />
              <span>
                No payment is taken on the website. Submitting sends your order straight to Helen — she’ll send a bank
                payment link or arrange cash in studio. As soon as she confirms receipt of payment at Studio Desk, your
                printable QR certificate activates for a full 6 months.
              </span>
            </div>

            <button type="submit" className="btn btn-primary" disabled={processing} style={{ marginTop: 4 }}>
              {processing
                ? 'Sending order to Helen…'
                : `Send Voucher Order to Helen (${formatGbp(effectivePence)})`}
            </button>
          </div>
        </form>

        {/* Live Certificate Preview */}
        <div className="voucher-sheet-wrap">
          <div style={{ textAlign: 'center', marginBottom: 12 }}>
            <span
              className="eyebrow"
              style={{
                display: 'inline-block',
                padding: '5px 14px',
                borderRadius: 999,
                background: 'rgba(255, 253, 250, 0.88)',
                border: '1px solid var(--hairline)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                color: 'var(--ink-secondary)',
              }}
            >
              Live Printable Preview
            </span>
          </div>
          <VoucherCertificate
            amountPence={effectivePence}
            recipientName={recipientName}
            senderName={senderName}
            message={message}
            styleHint={styleHint}
            status="preview"
          />
          <p className="tiny-muted" style={{ textAlign: 'center', marginTop: 14 }}>
            Valid for 6 months · Non-transferable · Strictly no resale · 18+ photo ID required ·{' '}
            <Link to="/legal#vouchers" target="_blank" rel="noopener noreferrer" className="terms-inline-link">
              Full terms
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
