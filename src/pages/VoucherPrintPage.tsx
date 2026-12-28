import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Check, CheckCircle2, Clock, Copy, Download, Printer, RefreshCw, Share2 } from 'lucide-react';
import { VoucherCertificate } from '../components/VoucherCertificate';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import { downloadVoucherPdf, shareVoucherPdf } from '../utils/voucherPdf';
import { isVoucherExpired, type VoucherRecord } from '../types';

interface VoucherPrintPageProps {
  hasBanner: boolean;
}

export function VoucherPrintPage({ hasBanner }: VoucherPrintPageProps) {
  const { code } = useParams();
  const location = useLocation();
  const state = (location.state || {}) as {
    voucher?: VoucherRecord;
    qrDataUrl?: string | null;
    justIssued?: boolean;
    justOrdered?: boolean;
  };

  const [voucher, setVoucher] = useState<VoucherRecord | null>(state.voucher || null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(state.qrDataUrl || null);
  const [loading, setLoading] = useState(!state.voucher);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState<'download' | 'share' | null>(null);
  const [pdfError, setPdfError] = useState('');
  const [pdfNote, setPdfNote] = useState('');
  const [copied, setCopied] = useState(false);

  const refreshVoucher = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!code) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/vouchers/${encodeURIComponent(code)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Voucher not found.');
        setVoucher(data.voucher);
        setQrDataUrl(data.qrDataUrl ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load voucher.');
      } finally {
        if (silent) setRefreshing(false);
        else setLoading(false);
      }
    },
    [code],
  );

  useEffect(() => {
    if (state.voucher && state.voucher.code.toUpperCase() === String(code || '').toUpperCase()) return;
    void refreshVoucher();
  }, [code, state.voucher, refreshVoucher]);

  async function handleCopy() {
    if (!voucher) return;
    try {
      await navigator.clipboard.writeText(voucher.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleDownloadPdf() {
    if (!voucher || pdfBusy) return;
    setPdfBusy('download');
    setPdfError('');
    setPdfNote('');
    try {
      const outcome = await downloadVoucherPdf(voucher.code);
      if (outcome === 'downloaded') setPdfNote('PDF downloaded — ready to send or print.');
      else if (outcome === 'opened') setPdfNote('PDF opened — use the Share button to save or send.');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not save voucher PDF.');
    } finally {
      setPdfBusy(null);
    }
  }

  async function handleSharePdf() {
    if (!voucher || pdfBusy) return;
    setPdfBusy('share');
    setPdfError('');
    setPdfNote('');
    try {
      const outcome = await shareVoucherPdf(voucher.code, voucher.recipientName);
      if (outcome === 'downloaded') setPdfNote('PDF saved to your device — attach it to WhatsApp, Messages, or email.');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not share voucher PDF.');
    } finally {
      setPdfBusy(null);
    }
  }

  const isPending = voucher?.status === 'pending_payment';

  return (
    <div className={`page-shell print-container ${hasBanner ? 'with-banner' : ''}`}>
      <div className="no-print" style={{ maxWidth: 760, margin: '0 auto 28px', textAlign: 'center' }}>
        {loading ? (
          <p className="muted">Retrieving your voucher from Helen’s studio ledger…</p>
        ) : error ? (
          <div className="paper-card" style={{ padding: 36 }}>
            <h1 className="font-serif" style={{ fontSize: '2.2rem', fontWeight: 400, margin: 0 }}>
              Voucher Not Found
            </h1>
            <div style={{ margin: '12px 0' }}>
              <BotanicalSprig width={120} />
            </div>
            <p className="muted">{error}</p>
            <Link to="/vouchers" className="btn btn-primary" style={{ marginTop: 18 }}>
              Order a Gift Voucher
            </Link>
          </div>
        ) : (
          voucher && (
            <div className="paper-card" style={{ padding: '20px 24px' }}>
              {isPending ? (
                <div
                  className="alert"
                  style={{
                    justifyContent: 'center',
                    marginBottom: 16,
                    background: '#fdf3dc',
                    color: '#7a4d0e',
                    border: '1px solid #ead19a',
                    textAlign: 'left',
                  }}
                >
                  <Clock size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    {state.justOrdered ? (
                      <>
                        <strong>Order sent to Helen!</strong> Reference code <strong>{voucher.code}</strong> is saved.{' '}
                      </>
                    ) : (
                      <>
                        <strong>Awaiting payment confirmation</strong> for reference <strong>{voucher.code}</strong>.{' '}
                      </>
                    )}
                    {voucher.paymentProvider === 'cash'
                      ? 'Please arrange cash payment with Helen in studio.'
                      : 'Helen will send you a bank payment link shortly.'}{' '}
                    As soon as she confirms receipt of payment at Studio Desk, this page (and your Ink Passport) will
                    unlock the printable QR certificate with a full 6-month validity window.
                  </span>
                </div>
              ) : (
                state.justIssued && (
                  <div className="alert alert-success" style={{ justifyContent: 'center', marginBottom: 16 }}>
                    <CheckCircle2 size={18} />
                    <span>
                      Voucher issued &amp; locked to code <strong>{voucher.code}</strong> in the studio database. Ready
                      to print!
                    </span>
                  </div>
                )
              )}

              {pdfError && (
                <div className="alert alert-error" style={{ justifyContent: 'center', marginBottom: 14 }}>
                  {pdfError}
                </div>
              )}
              {pdfNote && (
                <div className="alert alert-success" style={{ justifyContent: 'center', marginBottom: 14 }}>
                  <CheckCircle2 size={16} />
                  <span>{pdfNote}</span>
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                {isPending ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={refreshing}
                    onClick={() => void refreshVoucher({ silent: true })}
                  >
                    <RefreshCw size={15} /> {refreshing ? 'Checking…' : 'Refresh Status'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={pdfBusy !== null}
                      onClick={() => void handleDownloadPdf()}
                    >
                      <Download size={15} /> {pdfBusy === 'download' ? 'Preparing PDF…' : 'Save PDF'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={pdfBusy !== null}
                      onClick={() => void handleSharePdf()}
                    >
                      <Share2 size={15} /> {pdfBusy === 'share' ? 'Opening…' : 'Send / Share PDF'}
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => window.print()}>
                      <Printer size={15} /> Print
                    </button>
                  </>
                )}
                <button type="button" className="btn btn-outline" onClick={handleCopy}>
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Code Copied' : isPending ? 'Copy Reference Code' : 'Copy Code'}
                </button>
                <Link to="/passport" className="btn btn-ghost">
                  Open Ink Passport
                </Link>
              </div>
              <p className="tiny-muted" style={{ margin: '12px 0 0' }}>
                Status:{' '}
                <strong
                  style={{
                    color:
                      isVoucherExpired(voucher) ||
                      voucher.status === 'redeemed' ||
                      voucher.status === 'void'
                        ? 'var(--crimson)'
                        : isPending
                          ? '#8c5a12'
                          : voucher.status === 'active'
                            ? '#1f4b30'
                            : 'var(--ink-secondary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.1em',
                  }}
                >
                  {isPending
                    ? 'AWAITING PAYMENT'
                    : isVoucherExpired(voucher)
                      ? 'EXPIRED'
                      : voucher.status.replace('_', ' ')}
                </strong>
                {' · '}
                {isPending
                  ? 'Bookmark this link — printing & QR unlock automatically once Helen confirms payment.'
                  : 'Helen scans the QR code or enters the code at Studio Desk to mark it redeemed once.'}{' '}
                <Link to="/legal#vouchers" className="terms-inline-link">
                  Gift Voucher Terms &amp; Conditions
                </Link>
              </p>
            </div>
          )
        )}
      </div>

      {voucher && (
        <div style={{ maxWidth: 740, margin: '0 auto' }}>
          <VoucherCertificate
            amountPence={voucher.amountPence}
            recipientName={voucher.recipientName}
            senderName={voucher.senderName}
            message={voucher.message}
            styleHint={voucher.styleHint}
            code={voucher.code}
            status={voucher.status}
            createdAt={voucher.createdAt}
            expiresAt={voucher.expiresAt}
            redeemedAt={voucher.redeemedAt}
            isExpired={isVoucherExpired(voucher)}
            qrDataUrl={isPending ? null : qrDataUrl}
          />
        </div>
      )}
    </div>
  );
}
