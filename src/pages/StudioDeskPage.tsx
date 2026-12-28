import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  Inbox,
  Instagram,
  Lock,
  LogOut,
  Mail,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import { CashVoucherPanel } from '../components/CashVoucherPanel';
import { QrScannerModal } from '../components/QrScannerModal';
import { downloadVoucherPdf, shareVoucherPdf } from '../utils/voucherPdf';
import { SEASONS, type SeasonId } from '../data/seasons';
import { PLACEMENT_LABEL_MAP, PLACEMENT_OPTIONS } from '../data/tattoos';
import {
  formatGbp,
  formatUkDate,
  isVoucherExpired,
  type AppointmentRecord,
  type EmailConfig,
  type EmailLogDetail,
  type EmailLogItem,
  type EnquiryRecord,
  type StudioClientCrm,
  type VoucherRecord,
} from '../types';
import { extractVoucherCode, playScanChime } from '../utils/qrParser';

type DeskTab = 'vouchers' | 'clients' | 'bookings' | 'enquiries' | 'emails' | 'studio';

interface StudioDeskPageProps {
  hasBanner: boolean;
  onSettingsUpdated: () => void;
}

const PAYMENT_LABEL: Record<string, string> = {
  cash: 'Cash',
  card_in_studio: 'Card Reader',
  bank_transfer: 'Bank Link / Transfer',
  complimentary: 'Complimentary',
  in_studio: 'In Studio',
};

const CRM_TAG_PRESETS = ['Regular', 'VIP', 'Botanical', 'Script', 'Sensitive Skin', 'Needs Touch-Up'];

export function StudioDeskPage({ hasBanner, onSettingsUpdated }: StudioDeskPageProps) {
  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get('code') || '';
  const initialAutoRedeem = searchParams.get('autoRedeem') === '1';

  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [tab, setTab] = useState<DeskTab>('vouchers');

  // Verify, QR Scanner & Redeem
  const [lookupCode, setLookupCode] = useState(initialCode);
  const [lookupResult, setLookupResult] = useState<VoucherRecord | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [redemptionNote, setRedemptionNote] = useState('');
  const [redeemFeedback, setRedeemFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [working, setWorking] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);

  // Mobile Phone Companion
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [networkInfo, setNetworkInfo] = useState<{
    lanIp: string | null;
    port: number;
    studioUrl: string;
    homeUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [deferredInstall, setDeferredInstall] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  } | null>(null);

  // Core CRM Data
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [summary, setSummary] = useState({
    totalIssuedPence: 0,
    activeCount: 0,
    pendingCount: 0,
    pendingPence: 0,
    redeemedCount: 0,
    voidCount: 0,
  });
  const [ledgerFilter, setLedgerFilter] = useState('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [confirmMethodByCode, setConfirmMethodByCode] = useState<Record<string, string>>({});
  const [paymentConfirmNotice, setPaymentConfirmNotice] = useState<{
    code: string;
    recipientName: string;
    amountPence: number;
    link: string;
    emailText: string;
  } | null>(null);
  const [copiedLinkCode, setCopiedLinkCode] = useState<string | null>(null);

  const [clients, setClients] = useState<StudioClientCrm[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [clientFilter, setClientFilter] = useState<'all' | 'regular' | 'wishlist' | 'credit'>('all');
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [editClientPhone, setEditClientPhone] = useState('');
  const [editClientIg, setEditClientIg] = useState('');
  const [editClientTags, setEditClientTags] = useState<string[]>([]);
  const [editClientNotes, setEditClientNotes] = useState('');
  const [savingClient, setSavingClient] = useState(false);
  const [clientSavedMsg, setClientSavedMsg] = useState('');

  // Add Client Modal
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [ncName, setNcName] = useState('');
  const [ncEmail, setNcEmail] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncIg, setNcIg] = useState('');
  const [ncNotes, setNcNotes] = useState('');
  const [ncError, setNcError] = useState('');

  // Add Verified Tattoo Modal
  const [addTattooClient, setAddTattooClient] = useState<StudioClientCrm | null>(null);
  const [tTitle, setTTitle] = useState('');
  const [tPlacement, setTPlacement] = useState('forearm-botanical');
  const [tStyle, setTStyle] = useState('Fine-Line Botanical');
  const [tNotes, setTNotes] = useState('');

  // Bookings (Appointments)
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [bookingFilter, setBookingFilter] = useState<'upcoming' | 'completed' | 'all'>('upcoming');
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bkEnquiryId, setBkEnquiryId] = useState<number | null>(null);
  const [bkUserId, setBkUserId] = useState<number | null>(null);
  const [bkName, setBkName] = useState('');
  const [bkEmail, setBkEmail] = useState('');
  const [bkPhone, setBkPhone] = useState('');
  const [bkTitle, setBkTitle] = useState('');
  const [bkPlacement, setBkPlacement] = useState('forearm-botanical');
  const [bkDate, setBkDate] = useState(new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));
  const [bkTime, setBkTime] = useState('11:00');
  const [bkDur, setBkDur] = useState('90');
  const [bkPrice, setBkPrice] = useState('120');
  const [bkDeposit, setBkDeposit] = useState('40');
  const [bkDepPaid, setBkDepPaid] = useState(false);
  const [bkNotes, setBkNotes] = useState('');
  const [bkError, setBkError] = useState('');

  // Enquiries
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>([]);
  const [enqFilter, setEnqFilter] = useState<'all' | 'new' | 'replied' | 'booked'>('all');
  const [enqDrafts, setEnqDrafts] = useState<Record<number, { note: string; quote: string }>>({});
  const [enqSavedId, setEnqSavedId] = useState<number | null>(null);

  // Automated Emails & Outbox
  const [emailLogs, setEmailLogs] = useState<EmailLogItem[]>([]);
  const [emailSummary, setEmailSummary] = useState({ total: 0, sent: 0, preview: 0, failed: 0 });
  const [emailConfig, setEmailConfig] = useState<EmailConfig | null>(null);
  const [emailFromName, setEmailFromName] = useState('Tattoos by Helen');
  const [emailFromEmail, setEmailFromEmail] = useState('studio@tattoosbyhelen.co.uk');
  const [emailReplyTo, setEmailReplyTo] = useState('helen@tattoosbyhelen.co.uk');
  const [emailStudioNotify, setEmailStudioNotify] = useState('helen@tattoosbyhelen.co.uk');
  const [emailAutoVouchers, setEmailAutoVouchers] = useState(true);
  const [emailAutoPassport, setEmailAutoPassport] = useState(true);
  const [emailAutoBookings, setEmailAutoBookings] = useState(true);
  const [emailNotifyHelen, setEmailNotifyHelen] = useState(true);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailSavedMsg, setEmailSavedMsg] = useState('');
  const [testEmailMsg, setTestEmailMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [emailCategoryFilter, setEmailCategoryFilter] = useState('all');
  const [emailSearch, setEmailSearch] = useState('');
  const [previewEmail, setPreviewEmail] = useState<EmailLogDetail | null>(null);
  const [previewMode, setPreviewMode] = useState<'html' | 'text'>('html');
  const [resendingEmailId, setResendingEmailId] = useState<number | null>(null);
  const [resendingVoucherCode, setResendingVoucherCode] = useState<string | null>(null);

  // Studio Settings
  const [awayEnabled, setAwayEnabled] = useState(false);
  const [awayMessage, setAwayMessage] = useState('');
  const [activeSeason, setActiveSeason] = useState<SeasonId>('winter');
  const [savingSeason, setSavingSeason] = useState(false);
  const [seasonSavedMsg, setSeasonSavedMsg] = useState('');
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Photo Lightbox
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string } | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: string }>;
        },
      );
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const loadAllDeskData = useCallback(async () => {
    const [vRes, cRes, eRes, aRes, sRes, mRes] = await Promise.all([
      fetch('/api/admin/vouchers'),
      fetch('/api/admin/clients'),
      fetch('/api/admin/enquiries'),
      fetch('/api/admin/appointments'),
      fetch('/api/studio/status'),
      fetch('/api/admin/emails'),
    ]);
    if (vRes.ok) {
      const vd = await vRes.json();
      setVouchers(vd.vouchers || []);
      setSummary(
        vd.summary || {
          totalIssuedPence: 0,
          activeCount: 0,
          pendingCount: 0,
          pendingPence: 0,
          redeemedCount: 0,
          voidCount: 0,
        },
      );
    }
    if (cRes.ok) {
      const cd = await cRes.json();
      setClients(cd.clients || []);
    }
    if (eRes.ok) {
      const ed = await eRes.json();
      const list: EnquiryRecord[] = ed.enquiries || [];
      setEnquiries(list);
      setEnqDrafts((prev) => {
        const next = { ...prev };
        for (const enq of list) {
          if (!next[enq.id]) {
            next[enq.id] = {
              note: enq.adminNotes || '',
              quote: enq.quotedPence ? String(Math.round(enq.quotedPence / 100)) : '',
            };
          }
        }
        return next;
      });
    }
    if (aRes.ok) {
      const ad = await aRes.json();
      setAppointments(ad.appointments || []);
    }
    if (sRes.ok) {
      const sd = await sRes.json();
      setAwayEnabled(Boolean(sd.awayBannerEnabled));
      setAwayMessage(sd.awayBannerMessage || '');
      if (sd.activeSeason) setActiveSeason(sd.activeSeason as SeasonId);
    }
    if (mRes.ok) {
      const md = await mRes.json();
      setEmailLogs(md.emails || []);
      setEmailSummary(md.summary || { total: 0, sent: 0, preview: 0, failed: 0 });
      if (md.config) {
        setEmailConfig(md.config);
        setEmailFromName(md.config.fromName || 'Tattoos by Helen');
        setEmailFromEmail(md.config.fromEmail || 'studio@tattoosbyhelen.co.uk');
        setEmailReplyTo(md.config.replyTo || 'helen@tattoosbyhelen.co.uk');
        setEmailStudioNotify(md.config.studioNotifyEmail || 'helen@tattoosbyhelen.co.uk');
        setEmailAutoVouchers(Boolean(md.config.autoVouchers));
        setEmailAutoPassport(Boolean(md.config.autoPassport));
        setEmailAutoBookings(Boolean(md.config.autoBookings));
        setEmailNotifyHelen(Boolean(md.config.notifyHelen));
      }
    }
  }, []);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId],
  );

  function openClientCard(c: StudioClientCrm) {
    setSelectedClientId(c.id);
    setEditClientPhone(c.phone || '');
    setEditClientIg(c.instagram || '');
    setEditClientTags(c.clientTags || []);
    setEditClientNotes(c.studioNotes || '');
    setClientSavedMsg('');
  }

  function openBookingModalPrefilled(opts: {
    userId?: number | null;
    enquiryId?: number | null;
    name?: string;
    email?: string;
    phone?: string;
    title?: string;
    placement?: string;
    pricePounds?: string;
    notes?: string;
  }) {
    setBkUserId(opts.userId ?? null);
    setBkEnquiryId(opts.enquiryId ?? null);
    setBkName(opts.name || '');
    setBkEmail(opts.email || '');
    setBkPhone(opts.phone || '');
    setBkTitle(opts.title || '');
    setBkPlacement(opts.placement || 'forearm-botanical');
    setBkPrice(opts.pricePounds || '120');
    setBkDeposit('40');
    setBkDepPaid(false);
    setBkNotes(opts.notes || '');
    setBkError('');
    setBookingModalOpen(true);
  }

  const handleRedeem = useCallback(
    async (code: string, customNote?: string) => {
      const cleaned = extractVoucherCode(code) || code.trim().toUpperCase();
      setWorking(true);
      setLookupError('');
      setRedeemFeedback(null);
      try {
        const res = await fetch(`/api/admin/vouchers/${encodeURIComponent(cleaned)}/redeem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: customNote ?? redemptionNote }),
        });
        const data = await res.json();
        if (!res.ok) {
          playScanChime('error');
          setRedeemFeedback({ kind: 'error', text: data.error || 'Could not redeem voucher.' });
          if (data.voucher) setLookupResult(data.voucher);
          return;
        }
        playScanChime('success');
        setLookupResult(data.voucher);
        setRedemptionNote('');
        setRedeemFeedback({
          kind: 'success',
          text: `Accepted & redeemed! Voucher ${data.voucher.code} (${formatGbp(data.voucher.amountPence)}) is now permanently locked.`,
        });
        await loadAllDeskData();
      } finally {
        setWorking(false);
      }
    },
    [redemptionNote, loadAllDeskData],
  );

  const handleLookup = useCallback(async (codeToCheck: string) => {
    const cleaned = extractVoucherCode(codeToCheck) || codeToCheck.trim().toUpperCase();
    if (!cleaned) return;
    setLookupCode(cleaned);
    setLookupError('');
    setRedeemFeedback(null);
    setLookupResult(null);
    setWorking(true);
    try {
      const res = await fetch(`/api/admin/vouchers/${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || 'Voucher not found.');
        return;
      }
      setLookupResult(data.voucher);
    } finally {
      setWorking(false);
    }
  }, []);

  const handleQrScanned = useCallback(
    async (code: string, autoAccept: boolean) => {
      setScannerOpen(false);
      setTab('vouchers');
      setLookupCode(code);
      if (autoAccept) {
        await handleRedeem(code, 'Scanned & auto-accepted via QR code');
      } else {
        await handleLookup(code);
      }
    },
    [handleRedeem, handleLookup],
  );

  useEffect(() => {
    fetch('/api/admin/me')
      .then((r) => r.json())
      .then(async (data) => {
        if (data.authenticated) {
          setAuthenticated(true);
          await loadAllDeskData();
          if (initialCode) {
            if (initialAutoRedeem) await handleRedeem(initialCode, 'Opened via QR camera link');
            else await handleLookup(initialCode);
          }
        }
      })
      .finally(() => setChecking(false));
  }, [loadAllDeskData, initialCode, initialAutoRedeem, handleLookup, handleRedeem]);

  async function handlePinLogin(e: React.FormEvent) {
    e.preventDefault();
    setPinError('');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPinError(data.error || 'Incorrect PIN.');
      return;
    }
    setAuthenticated(true);
    setPin('');
    await loadAllDeskData();
    if (initialCode) {
      if (initialAutoRedeem) await handleRedeem(initialCode, 'Opened via QR camera link');
      else await handleLookup(initialCode);
    }
  }

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setAuthenticated(false);
  }

  async function openPhoneModal() {
    setPhoneModalOpen(true);
    try {
      const res = await fetch('/api/admin/network-info');
      if (res.ok) setNetworkInfo(await res.json());
    } catch {
      // ignore
    }
  }

  async function handleConfirmPayment(code: string, method: string) {
    setWorking(true);
    setLookupError('');
    setRedeemFeedback(null);
    try {
      const res = await fetch(`/api/admin/vouchers/${encodeURIComponent(code)}/confirm-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod: method }),
      });
      const data = await res.json();
      if (!res.ok) {
        playScanChime('error');
        setRedeemFeedback({ kind: 'error', text: data.error || 'Could not confirm payment.' });
        return;
      }
      playScanChime('success');
      if (lookupResult && lookupResult.code === code) {
        setLookupResult(data.voucher);
      }
      const link = `${window.location.origin}/voucher/${encodeURIComponent(data.voucher.code)}`;
      const emailNotice = data.emailNotice;
      const emailText =
        emailNotice && !emailNotice.skipped
          ? emailNotice.status === 'sent'
            ? `Email sent to ${emailNotice.recipientEmail}.`
            : emailNotice.status === 'failed'
              ? `Email delivery failed — check the Emails tab to resend.`
              : `Email queued to Studio Outbox (${emailNotice.recipientEmail}).`
          : '';
      setPaymentConfirmNotice({
        code: data.voucher.code,
        recipientName: data.voucher.recipientName,
        amountPence: data.voucher.amountPence,
        link,
        emailText,
      });
      setCopiedLinkCode(null);
      await loadAllDeskData();
    } finally {
      setWorking(false);
    }
  }

  async function handleCopyVoucherLink(code: string, link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLinkCode(code);
      setTimeout(() => setCopiedLinkCode((prev) => (prev === code ? null : prev)), 2200);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleResendVoucherEmail(code: string) {
    setResendingVoucherCode(code);
    try {
      const res = await fetch(`/api/admin/vouchers/${encodeURIComponent(code)}/resend-email`, {
        method: 'POST',
      });
      const data = await res.json();
      if (res.ok) {
        setRedeemFeedback({
          kind: 'success',
          text:
            data.email?.status === 'sent'
              ? `Voucher email re-sent to ${data.email.recipientEmail}.`
              : `Voucher email logged to Studio Outbox for ${data.email?.recipientEmail || 'buyer'}.`,
        });
        await loadAllDeskData();
      } else {
        setRedeemFeedback({ kind: 'error', text: data.error || 'Could not resend voucher email.' });
      }
    } finally {
      setResendingVoucherCode(null);
    }
  }

  async function handleSaveEmailSettings(e: React.FormEvent) {
    e.preventDefault();
    setEmailSaving(true);
    setEmailSavedMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailFromName,
          emailFromEmail,
          emailReplyTo,
          emailStudioNotify,
          emailAutoVouchers,
          emailAutoPassport,
          emailAutoBookings,
          emailNotifyHelen,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.emailConfig) setEmailConfig(data.emailConfig);
        setEmailSavedMsg('Email settings saved ✓');
        setTimeout(() => setEmailSavedMsg(''), 2800);
      }
    } finally {
      setEmailSaving(false);
    }
  }

  async function handleSendTestEmail() {
    setSendingTestEmail(true);
    setTestEmailMsg(null);
    try {
      const res = await fetch('/api/admin/emails/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail: emailStudioNotify }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTestEmailMsg({ kind: 'error', text: data.error || 'Could not send test email.' });
        return;
      }
      setTestEmailMsg({
        kind: 'success',
        text:
          data.email?.status === 'sent'
            ? `Test email delivered to ${data.email.recipientEmail}!`
            : `Test email rendered in Studio Outbox (${data.email?.recipientEmail}) — click Preview below.`,
      });
      await loadAllDeskData();
    } finally {
      setSendingTestEmail(false);
    }
  }

  async function handleOpenEmailPreview(id: number) {
    const res = await fetch(`/api/admin/emails/${id}`);
    if (res.ok) {
      const data = await res.json();
      setPreviewMode('html');
      setPreviewEmail(data.email);
    }
  }

  async function handleResendEmail(id: number) {
    setResendingEmailId(id);
    try {
      const res = await fetch(`/api/admin/emails/${id}/resend`, { method: 'POST' });
      if (res.ok) {
        await loadAllDeskData();
      }
    } finally {
      setResendingEmailId(null);
    }
  }

  async function handleVoid(code: string) {
    const isPending = vouchers.some((v) => v.code === code && v.status === 'pending_payment');
    const promptText = isPending
      ? `Cancel unpaid voucher order ${code}? It will be marked void.`
      : `Void voucher ${code}? It will no longer be redeemable.`;
    if (!window.confirm(promptText)) return;
    const res = await fetch(`/api/admin/vouchers/${encodeURIComponent(code)}/void`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: isPending ? 'Unpaid order cancelled from Studio Desk' : 'Voided from Studio Desk' }),
    });
    if (res.ok) {
      const data = await res.json();
      if (lookupResult && lookupResult.code === code) setLookupResult(data.voucher);
      await loadAllDeskData();
    }
  }

  async function handleSaveClientCrm() {
    if (!selectedClient) return;
    setSavingClient(true);
    setClientSavedMsg('');
    try {
      const res = await fetch(`/api/admin/clients/${selectedClient.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: editClientPhone,
          instagram: editClientIg,
          clientTags: editClientTags,
          studioNotes: editClientNotes,
        }),
      });
      if (res.ok) {
        setClientSavedMsg('Saved ✓');
        await loadAllDeskData();
        setTimeout(() => setClientSavedMsg(''), 2400);
      }
    } finally {
      setSavingClient(false);
    }
  }

  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    setNcError('');
    const res = await fetch('/api/admin/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: ncName,
        email: ncEmail,
        phone: ncPhone,
        instagram: ncIg,
        studioNotes: ncNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNcError(data.error || 'Could not add client.');
      return;
    }
    setAddClientOpen(false);
    setNcName('');
    setNcEmail('');
    setNcPhone('');
    setNcIg('');
    setNcNotes('');
    await loadAllDeskData();
  }

  async function handleVerifyTattoo(tattooId: number) {
    const res = await fetch(`/api/admin/tattoos/${tattooId}/verify`, { method: 'PATCH' });
    if (res.ok) await loadAllDeskData();
  }

  async function handleAddVerifiedTattoo(e: React.FormEvent) {
    e.preventDefault();
    if (!addTattooClient) return;
    const res = await fetch(`/api/admin/clients/${addTattooClient.id}/tattoos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: tTitle, placement: tPlacement, style: tStyle, notes: tNotes }),
    });
    if (res.ok) {
      setAddTattooClient(null);
      setTTitle('');
      setTNotes('');
      await loadAllDeskData();
    }
  }

  async function handleCreateBooking(e: React.FormEvent) {
    e.preventDefault();
    setBkError('');
    const res = await fetch('/api/admin/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: bkUserId,
        enquiryId: bkEnquiryId,
        clientName: bkName,
        clientEmail: bkEmail,
        clientPhone: bkPhone,
        title: bkTitle,
        placement: bkPlacement,
        appointmentDate: bkDate,
        appointmentTime: bkTime,
        durationMins: Number(bkDur) || 90,
        pricePence: Math.round((Number(bkPrice) || 0) * 100),
        depositPence: Math.round((Number(bkDeposit) || 0) * 100),
        depositPaid: bkDepPaid,
        notes: bkNotes,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setBkError(data.error || 'Could not create booking.');
      return;
    }
    setBookingModalOpen(false);
    setTab('bookings');
    await loadAllDeskData();
  }

  async function handleUpdateBooking(id: number, patch: Record<string, unknown>) {
    const res = await fetch(`/api/admin/appointments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) await loadAllDeskData();
  }

  async function handleDeleteBooking(id: number) {
    if (!window.confirm('Remove this booking from your diary?')) return;
    const res = await fetch(`/api/admin/appointments/${id}`, { method: 'DELETE' });
    if (res.ok) await loadAllDeskData();
  }

  async function handleEnquiryUpdate(id: number, patch: Record<string, unknown>) {
    const res = await fetch(`/api/admin/enquiries/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setEnqSavedId(id);
      await loadAllDeskData();
      setTimeout(() => setEnqSavedId((prev) => (prev === id ? null : prev)), 2200);
    }
  }

  async function handleSelectSeason(season: SeasonId) {
    setActiveSeason(season);
    setSavingSeason(true);
    setSeasonSavedMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activeSeason: season }),
      });
      if (res.ok) {
        setSeasonSavedMsg(`Studio theme updated to ${season.charAt(0).toUpperCase() + season.slice(1)} ✓`);
        onSettingsUpdated();
        setTimeout(() => setSeasonSavedMsg(''), 3000);
      }
    } finally {
      setSavingSeason(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSettingsSaved(false);
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ awayBannerEnabled: awayEnabled, awayBannerMessage: awayMessage, activeSeason }),
    });
    if (res.ok) {
      setSettingsSaved(true);
      onSettingsUpdated();
      setTimeout(() => setSettingsSaved(false), 3000);
    }
  }

  const upcomingCount = useMemo(
    () => appointments.filter((a) => a.status === 'scheduled').length,
    [appointments],
  );
  const newEnqCount = useMemo(() => enquiries.filter((e) => e.status === 'new').length, [enquiries]);

  const pendingVouchers = useMemo(
    () => vouchers.filter((v) => v.status === 'pending_payment'),
    [vouchers],
  );

  const filteredLedger = vouchers.filter((v) => {
    const matchesStatus = ledgerFilter === 'all' || v.status === ledgerFilter;
    const q = ledgerSearch.trim().toLowerCase();
    const matchesQ =
      !q ||
      v.code.toLowerCase().includes(q) ||
      v.recipientName.toLowerCase().includes(q) ||
      v.senderName.toLowerCase().includes(q) ||
      v.buyerEmail.toLowerCase().includes(q);
    return matchesStatus && matchesQ;
  });

  const filteredClients = clients.filter((c) => {
    const q = clientSearch.trim().toLowerCase();
    const matchesQ =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.instagram.toLowerCase().includes(q) ||
      c.clientTags.some((t) => t.toLowerCase().includes(q));
    if (!matchesQ) return false;
    if (clientFilter === 'regular') {
      return c.clientTags.some((t) => /regular|vip/i.test(t)) || c.tattooCount >= 3;
    }
    if (clientFilter === 'wishlist') return c.wishlist.length > 0;
    if (clientFilter === 'credit') return c.activeVoucherCreditPence > 0;
    return true;
  });

  const filteredBookings = appointments.filter((a) => {
    if (bookingFilter === 'upcoming') return a.status === 'scheduled';
    if (bookingFilter === 'completed') return a.status === 'completed';
    return true;
  });

  const filteredEnquiries = enquiries.filter((e) => enqFilter === 'all' || e.status === enqFilter);

  if (checking) {
    return (
      <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`} style={{ textAlign: 'center' }}>
        <p className="muted">Checking studio access…</p>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
        <header className="page-header">
          <span className="eyebrow">Private Studio CRM</span>
          <h1 className="page-title">
            Studio Desk
            <span className="page-script">Helen’s workspace</span>
          </h1>
          <div style={{ margin: '12px 0' }}>
            <BotanicalSprig width={135} />
          </div>
        </header>

        <form
          onSubmit={handlePinLogin}
          className="paper-card"
          style={{ maxWidth: 400, margin: '0 auto', padding: '32px', textAlign: 'center' }}
        >
          <Lock size={24} color="#856E67" style={{ margin: '0 auto 12px' }} />
          <h2 className="font-serif" style={{ margin: '0 0 8px', fontSize: '1.75rem', fontWeight: 400 }}>
            Enter Studio PIN
          </h2>
          <p className="tiny-muted" style={{ margin: '0 0 18px' }}>
            Scan QR vouchers, manage clients, track bookings &amp; deposits, review enquiry photos, and switch seasons.
          </p>
          {pinError && (
            <div className="alert alert-error" style={{ marginBottom: 14, textAlign: 'left' }}>
              {pinError}
            </div>
          )}
          <div className="field" style={{ textAlign: 'left', marginBottom: 16 }}>
            <label htmlFor="studio-pin">Studio PIN</label>
            <input
              id="studio-pin"
              type="password"
              className="input"
              required
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter PIN…"
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Unlock Studio Desk
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={`page-shell studio-page-shell ${hasBanner ? 'with-banner' : ''}`}>
      {/* Clean Header Bar */}
      <div
        className="paper-card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 14,
          marginBottom: 20,
          padding: '18px 24px',
        }}
      >
        <div>
          <span className="eyebrow">Tattoos by Helen · Studio CRM</span>
          <h1
            className="font-serif"
            style={{ fontSize: 'clamp(2rem, 3.8vw, 2.9rem)', fontWeight: 300, margin: '2px 0 0', lineHeight: 1.02 }}
          >
            Studio Desk
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setScannerOpen(true)}>
            <QrCode size={14} /> Scan QR
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setIssueOpen(true)}>
            <Plus size={14} /> Cash Voucher
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => openBookingModalPrefilled({})}>
            <CalendarPlus size={14} /> New Booking
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={openPhoneModal}>
            <Smartphone size={14} /> Phone App
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
            <LogOut size={14} /> Lock
          </button>
        </div>
      </div>

      {/* Simple 4-KPI Overview */}
      <div className="kpi-grid">
        <button type="button" className="paper-card kpi-card kpi-btn" onClick={() => setTab('bookings')}>
          <div className="eyebrow" style={{ fontSize: '0.64rem', color: 'var(--sage)' }}>Upcoming Bookings</div>
          <div className="kpi-value">{upcomingCount}</div>
        </button>
        <button type="button" className="paper-card kpi-card kpi-btn" onClick={() => setTab('enquiries')}>
          <div className="eyebrow" style={{ fontSize: '0.64rem', color: 'var(--rosewood-deep)' }}>New Enquiries</div>
          <div className="kpi-value">{newEnqCount}</div>
        </button>
        <button type="button" className="paper-card kpi-card kpi-btn" onClick={() => setTab('vouchers')}>
          <div className="eyebrow" style={{ fontSize: '0.64rem', color: 'var(--ink-muted)' }}>Active Vouchers</div>
          <div className="kpi-value">
            {summary.activeCount}{' '}
            <span className="tiny-muted" style={{ fontFamily: 'Jost, sans-serif', fontSize: '0.78rem' }}>
              ({formatGbp(summary.totalIssuedPence)} issued
              {summary.pendingCount > 0 && (
                <span style={{ color: '#8c5a12', fontWeight: 500 }}>
                  {' '}· {summary.pendingCount} awaiting payment
                </span>
              )}
              )
            </span>
          </div>
        </button>
        <button type="button" className="paper-card kpi-card kpi-btn" onClick={() => setTab('clients')}>
          <div className="eyebrow" style={{ fontSize: '0.64rem', color: 'var(--ink-muted)' }}>Studio Clients</div>
          <div className="kpi-value">{clients.length}</div>
        </button>
      </div>

      {/* 6 Clear Tabs */}
      <div className="desk-tabs">
        <button type="button" className={`desk-tab ${tab === 'vouchers' ? 'active' : ''}`} onClick={() => setTab('vouchers')}>
          Scan &amp; Vouchers ({vouchers.length}
          {summary.pendingCount > 0 ? ` · ${summary.pendingCount} awaiting` : ''})
        </button>
        <button type="button" className={`desk-tab ${tab === 'clients' ? 'active' : ''}`} onClick={() => setTab('clients')}>
          Clients ({clients.length})
        </button>
        <button type="button" className={`desk-tab ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
          Bookings ({upcomingCount})
        </button>
        <button type="button" className={`desk-tab ${tab === 'enquiries' ? 'active' : ''}`} onClick={() => setTab('enquiries')}>
          Enquiries ({newEnqCount} new)
        </button>
        <button type="button" className={`desk-tab ${tab === 'emails' ? 'active' : ''}`} onClick={() => setTab('emails')}>
          Emails ({emailSummary.total})
        </button>
        <button type="button" className={`desk-tab ${tab === 'studio' ? 'active' : ''}`} onClick={() => setTab('studio')}>
          Studio
        </button>
      </div>

      {/* TAB 1: SCAN, REDEEM & VOUCHER LEDGER */}
      {tab === 'vouchers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {paymentConfirmNotice && (
            <div
              className="alert alert-success"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                padding: '14px 18px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 320px' }}>
                <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                <span>
                  Payment confirmed for <strong>{paymentConfirmNotice.code}</strong> (
                  {formatGbp(paymentConfirmNotice.amountPence)} · {paymentConfirmNotice.recipientName})! The 6-month
                  printable QR voucher is now active.
                  {paymentConfirmNotice.emailText ? ` ${paymentConfirmNotice.emailText}` : ''}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    void shareVoucherPdf(paymentConfirmNotice.code, paymentConfirmNotice.recipientName).catch(() => {
                      setRedeemFeedback({ kind: 'error', text: 'Could not prepare voucher PDF.' });
                    });
                  }}
                >
                  <Share2 size={14} /> Send / Save PDF
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void handleCopyVoucherLink(paymentConfirmNotice.code, paymentConfirmNotice.link)}
                >
                  {copiedLinkCode === paymentConfirmNotice.code ? <Check size={14} /> : <Copy size={14} />}
                  {copiedLinkCode === paymentConfirmNotice.code ? 'Link Copied' : 'Copy Link'}
                </button>
                <Link
                  to={`/voucher/${encodeURIComponent(paymentConfirmNotice.code)}`}
                  className="btn btn-outline btn-sm"
                >
                  <Printer size={14} /> Open
                </Link>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '4px 6px' }}
                  aria-label="Dismiss payment confirmation notice"
                  onClick={() => setPaymentConfirmNotice(null)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}

          {pendingVouchers.length > 0 && (
            <section
              className="paper-card"
              style={{
                padding: 'clamp(22px, 3vw, 28px)',
                borderColor: '#ead19a',
                background: 'linear-gradient(180deg, rgba(253, 243, 220, 0.45), rgba(255, 253, 250, 0.92))',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  marginBottom: 16,
                }}
              >
                <div>
                  <span className="eyebrow" style={{ color: '#8c5a12' }}>
                    {pendingVouchers.length} Order{pendingVouchers.length === 1 ? '' : 's'} ·{' '}
                    {formatGbp(summary.pendingPence)} Pending
                  </span>
                  <h2 className="font-serif" style={{ margin: '2px 0 4px', fontSize: '1.8rem', fontWeight: 400 }}>
                    Pending Voucher Orders (Awaiting Payment)
                  </h2>
                  <p className="tiny-muted" style={{ margin: 0, maxWidth: 580 }}>
                    Send the buyer your bank payment link or arrange cash in studio. Once received, confirm payment
                    below to activate the voucher, unlock its QR code, and start the 6-month expiry clock.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {pendingVouchers.map((v) => {
                  const chosenMethod = confirmMethodByCode[v.code] || v.paymentProvider || 'bank_transfer';
                  return (
                    <div
                      key={v.code}
                      style={{
                        padding: '16px 18px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid #ead19a',
                        background: 'rgba(255, 253, 250, 0.95)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 12,
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span className="voucher-code-mono" style={{ fontSize: '1.05rem' }}>
                              {v.code}
                            </span>
                            <span className="badge badge-pending_payment">Awaiting Payment</span>
                            <span className="badge badge-neutral">
                              {PAYMENT_LABEL[v.paymentProvider] || v.paymentProvider}
                            </span>
                            <span className="tiny-muted">Ordered {formatUkDate(v.createdAt)}</span>
                          </div>
                          <div style={{ marginTop: 6, fontSize: '0.94rem' }}>
                            <strong>For: {v.recipientName}</strong>
                            <span className="muted"> · {v.styleHint}</span>
                          </div>
                          {v.message && (
                            <div
                              className="font-serif tiny-muted"
                              style={{ fontStyle: 'italic', marginTop: 4, fontSize: '0.95rem' }}
                            >
                              “{v.message}”
                            </div>
                          )}
                          <div
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: 12,
                              alignItems: 'center',
                              marginTop: 8,
                              fontSize: '0.84rem',
                            }}
                          >
                            <span className="muted">
                              From: <strong style={{ color: 'var(--ink-primary)' }}>{v.senderName}</strong>
                            </span>
                            <a
                              href={`mailto:${v.buyerEmail}`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                color: 'var(--sage)',
                                textDecoration: 'none',
                              }}
                            >
                              <Mail size={13} /> {v.buyerEmail}
                            </a>
                            {v.buyerPhone && (
                              <a
                                href={`tel:${v.buyerPhone}`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  color: 'var(--sage)',
                                  textDecoration: 'none',
                                }}
                              >
                                <Phone size={13} /> {v.buyerPhone}
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="font-serif" style={{ fontSize: '2rem', lineHeight: 1 }}>
                          {formatGbp(v.amountPence)}
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 8,
                          alignItems: 'center',
                          paddingTop: 10,
                          borderTop: '1px solid var(--hairline)',
                        }}
                      >
                        <select
                          className="select"
                          aria-label={`Payment method received for ${v.code}`}
                          style={{ width: 195, padding: '7px 10px', fontSize: '0.84rem' }}
                          value={chosenMethod}
                          onChange={(e) =>
                            setConfirmMethodByCode((prev) => ({ ...prev, [v.code]: e.target.value }))
                          }
                        >
                          <option value="bank_transfer">Bank Link / Transfer</option>
                          <option value="cash">Cash</option>
                          <option value="card_in_studio">Card Reader</option>
                          <option value="complimentary">Complimentary</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={working}
                          onClick={() => void handleConfirmPayment(v.code, chosenMethod)}
                        >
                          <CheckCircle2 size={14} /> Confirm Payment Received
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={working}
                          onClick={() => void handleVoid(v.code)}
                        >
                          Cancel Order
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="paper-card" style={{ padding: 'clamp(22px, 3vw, 30px)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
              <div>
                <h2 className="font-serif" style={{ margin: '0 0 6px', fontSize: '1.85rem', fontWeight: 400 }}>
                  Scan or Check a Voucher
                </h2>
                <p className="tiny-muted" style={{ margin: '0 0 16px', maxWidth: 540 }}>
                  Scan the client’s QR code to automatically accept once. Check valid 18+ photo ID — non-transferable,
                  6-month expiry.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setScannerOpen(true)}>
                <QrCode size={16} /> Open QR Scanner
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLookup(lookupCode);
              }}
              style={{ display: 'flex', gap: 10, maxWidth: 520, flexWrap: 'wrap' }}
            >
              <input
                className="input"
                style={{ flex: 1, minWidth: 210, fontFamily: 'ui-monospace, monospace', letterSpacing: '0.08em' }}
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                placeholder="TBH-XXXX-XXXX"
              />
              <button type="submit" className="btn btn-outline" disabled={working}>
                <Search size={14} /> Check Code
              </button>
            </form>

            {lookupError && (
              <div className="alert alert-error" style={{ marginTop: 16 }}>
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{lookupError}</span>
              </div>
            )}

            {redeemFeedback && (
              <div
                className={`alert ${redeemFeedback.kind === 'success' ? 'alert-success' : 'alert-error'}`}
                style={{ marginTop: 16 }}
              >
                {redeemFeedback.kind === 'success' ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
                <span>{redeemFeedback.text}</span>
              </div>
            )}

            {lookupResult && (() => {
              const expired = isVoucherExpired(lookupResult);
              const isPending = lookupResult.status === 'pending_payment';
              const canRedeem = lookupResult.status === 'active' && !expired;
              return (
                <div
                  style={{
                    marginTop: 18,
                    padding: '20px',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid ${canRedeem ? 'var(--sage)' : isPending ? '#d5a84b' : 'var(--crimson)'}`,
                    background: 'rgba(255, 253, 250, 0.9)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span className={`badge badge-${expired ? 'expired' : lookupResult.status}`}>
                          {expired
                            ? 'Expired'
                            : isPending
                              ? 'Awaiting Payment'
                              : lookupResult.status === 'active'
                                ? 'Valid · Unused'
                                : lookupResult.status}
                        </span>
                        <span className="badge badge-neutral">
                          {PAYMENT_LABEL[lookupResult.paymentProvider] || lookupResult.paymentProvider}
                        </span>
                      </div>
                      <div className="voucher-code-mono" style={{ fontSize: '1.35rem', marginTop: 6 }}>
                        {lookupResult.code}
                      </div>
                      <div className="tiny-muted" style={{ marginTop: 3 }}>
                        For {lookupResult.recipientName}
                        {isPending
                          ? ` · Ordered ${formatUkDate(lookupResult.createdAt)}`
                          : ` · Expires ${formatUkDate(lookupResult.expiresAt)}`}
                      </div>
                    </div>
                    <div className="font-serif" style={{ fontSize: '2.2rem', lineHeight: 1 }}>
                      {formatGbp(lookupResult.amountPence)}
                    </div>
                  </div>
                  {isPending && (
                    <div style={{ marginTop: 14 }}>
                      <p className="tiny-muted" style={{ margin: '0 0 10px', color: '#7a4d0e' }}>
                        Awaiting payment confirmation — confirm receipt before redeeming.
                      </p>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={working}
                          onClick={() => void handleConfirmPayment(lookupResult.code, 'bank_transfer')}
                        >
                          <CheckCircle2 size={14} /> Confirm Paid (Bank)
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={working}
                          onClick={() => void handleConfirmPayment(lookupResult.code, 'cash')}
                        >
                          <CheckCircle2 size={14} /> Confirm Paid (Cash)
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          disabled={working}
                          onClick={() => void handleVoid(lookupResult.code)}
                        >
                          Cancel Order
                        </button>
                      </div>
                    </div>
                  )}
                  {canRedeem && (
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
                      <input
                        className="input"
                        style={{ flex: 1, minWidth: 200 }}
                        value={redemptionNote}
                        onChange={(e) => setRedemptionNote(e.target.value)}
                        placeholder="Optional appointment note…"
                      />
                      <button type="button" className="btn btn-primary btn-sm" disabled={working} onClick={() => handleRedeem(lookupResult.code)}>
                        <CheckCircle2 size={14} /> Mark Redeemed
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={resendingVoucherCode === lookupResult.code}
                        onClick={() => void handleResendVoucherEmail(lookupResult.code)}
                      >
                        <Mail size={14} /> {resendingVoucherCode === lookupResult.code ? 'Sending…' : 'Resend Email'}
                      </button>
                      <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => handleVoid(lookupResult.code)}>
                        Void
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          <section className="paper-card" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.65rem', fontWeight: 400 }}>
                Voucher Ledger
              </h2>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ width: 240 }}
                  placeholder="Search code, recipient…"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                />
                <select className="select" style={{ width: 170 }} value={ledgerFilter} onChange={(e) => setLedgerFilter(e.target.value)}>
                  <option value="all">All Statuses</option>
                  <option value="pending_payment">Awaiting Payment</option>
                  <option value="active">Active</option>
                  <option value="redeemed">Redeemed</option>
                  <option value="void">Void</option>
                </select>
              </div>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Value</th>
                    <th>Payment</th>
                    <th>Recipient</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.map((v) => (
                    <tr key={v.code}>
                      <td className="voucher-code-mono" style={{ fontSize: '0.86rem' }}>{v.code}</td>
                      <td>{formatGbp(v.amountPence)}</td>
                      <td><span className="badge badge-neutral">{PAYMENT_LABEL[v.paymentProvider] || v.paymentProvider}</span></td>
                      <td>{v.recipientName}</td>
                      <td>
                        <span className={`badge badge-${isVoucherExpired(v) ? 'expired' : v.status}`}>
                          {v.status === 'pending_payment'
                            ? 'awaiting payment'
                            : isVoucherExpired(v)
                              ? 'expired'
                              : v.status}
                        </span>
                      </td>
                      <td className="tiny-muted">{formatUkDate(v.createdAt)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {v.status === 'pending_payment' ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '4px 10px' }}
                              disabled={working}
                              onClick={() => void handleConfirmPayment(v.code, v.paymentProvider || 'bank_transfer')}
                            >
                              Confirm Paid
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 8px' }}
                                aria-label={`Download PDF voucher ${v.code}`}
                                title="Download / Save PDF"
                                onClick={() => {
                                  void downloadVoucherPdf(v.code).catch(() => {
                                    setRedeemFeedback({ kind: 'error', text: `Could not download PDF for ${v.code}.` });
                                  });
                                }}
                              >
                                <Download size={14} />
                              </button>
                              <Link
                                to={`/voucher/${encodeURIComponent(v.code)}`}
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 8px' }}
                                aria-label={`Open printable voucher ${v.code}`}
                              >
                                <Printer size={14} />
                              </Link>
                            </>
                          )}
                          <button type="button" className="btn btn-outline btn-sm" style={{ padding: '4px 10px' }} onClick={() => handleLookup(v.code)}>
                            Check
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: CLIENTS CRM */}
      {tab === 'clients' && (
        <section className="paper-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>
                Client Directory
              </h2>
              <p className="tiny-muted" style={{ margin: '2px 0 0' }}>
                Tap any client to edit phone, Instagram, private studio notes, view wishlist photos, or book an appointment.
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { setNcError(''); setAddClientOpen(true); }}>
              <UserPlus size={14} /> Add Client
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 18 }}>
            <input
              className="input"
              style={{ maxWidth: 300 }}
              placeholder="Search name, phone, @instagram, tag…"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
            />
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'regular', label: 'Regular / VIP' },
                { id: 'wishlist', label: 'Has Wishlist' },
                { id: 'credit', label: 'Has Credit' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`passport-filter-pill ${clientFilter === f.id ? 'active' : ''}`}
                onClick={() => setClientFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="crm-client-grid">
            {filteredClients.map((client) => (
              <article key={client.id} className="crm-client-card">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <h3 className="font-serif" style={{ margin: 0, fontSize: '1.5rem', fontWeight: 500, whiteSpace: 'nowrap' }}>
                      {client.name}
                    </h3>
                    <div className="tiny-muted" style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.72rem' }}>
                      {client.memberCode}
                    </div>
                  </div>
                  {client.clientTags.length > 0 && (
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {client.clientTags.map((tag) => (
                        <span key={tag} className="badge badge-neutral">{tag}</span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="crm-contact-row">
                  <a href={`mailto:${client.email}`} className="crm-link">
                    <Mail size={12} /> {client.email}
                  </a>
                  {client.phone && (
                    <a href={`tel:${client.phone}`} className="crm-link">
                      <Phone size={12} /> {client.phone}
                    </a>
                  )}
                  {client.instagram && (
                    <span className="crm-link">
                      <Instagram size={12} /> {client.instagram}
                    </span>
                  )}
                </div>

                <div className="crm-mini-stats">
                  <span>{client.tattooCount} pieces</span>
                  <span>{client.wishlist.length} wishlist ideas</span>
                  <span>{formatGbp(client.activeVoucherCreditPence)} credit</span>
                </div>

                {client.studioNotes && (
                  <p className="crm-note-preview">“{client.studioNotes}”</p>
                )}

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => openClientCard(client)}>
                    Open Client Card
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      openBookingModalPrefilled({
                        userId: client.id,
                        name: client.name,
                        email: client.email,
                        phone: client.phone,
                      })
                    }
                  >
                    <CalendarPlus size={13} /> Book
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* TAB 3: BOOKINGS / STUDIO DIARY */}
      {tab === 'bookings' && (
        <section className="paper-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>
                Studio Diary &amp; Deposits
              </h2>
              <p className="tiny-muted" style={{ margin: '2px 0 0' }}>
                Simple appointment tracker — tap the deposit badge when paid, and mark complete after the session.
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => openBookingModalPrefilled({})}>
              <CalendarPlus size={14} /> New Booking
            </button>
          </div>

          <div className="passport-filter-bar">
            {(['upcoming', 'completed', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`passport-filter-pill ${bookingFilter === f ? 'active' : ''}`}
                onClick={() => setBookingFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>

          {filteredBookings.length === 0 ? (
            <p className="muted" style={{ padding: '20px 0' }}>No bookings in this view yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {filteredBookings.map((a) => (
                <article key={a.id} className="crm-booking-card">
                  <div className="crm-booking-date">
                    <div className="eyebrow" style={{ fontSize: '0.62rem' }}>
                      <Calendar size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                      {formatUkDate(a.appointmentDate)}
                    </div>
                    <div className="font-serif" style={{ fontSize: '1.45rem', marginTop: 2 }}>
                      {a.appointmentTime}
                    </div>
                    <div className="tiny-muted">
                      <Clock size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
                      {a.durationMins} mins
                    </div>
                  </div>

                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '1.05rem' }}>{a.clientName}</strong>
                      <span className={`badge badge-${a.status === 'completed' ? 'active' : a.status === 'cancelled' ? 'void' : 'verified'}`}>
                        {a.status}
                      </span>
                    </div>
                    <div className="tiny-muted" style={{ marginTop: 2 }}>
                      {a.title} · {PLACEMENT_LABEL_MAP[a.placement] || a.placement}
                    </div>
                    <div className="crm-contact-row" style={{ marginTop: 6 }}>
                      {a.clientEmail && <a href={`mailto:${a.clientEmail}`} className="crm-link"><Mail size={11} /> {a.clientEmail}</a>}
                      {a.clientPhone && <a href={`tel:${a.clientPhone}`} className="crm-link"><Phone size={11} /> {a.clientPhone}</a>}
                    </div>
                    {a.notes && <p className="tiny-muted" style={{ margin: '6px 0 0' }}>{a.notes}</p>}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
                    <div className="font-serif" style={{ fontSize: '1.35rem' }}>
                      {formatGbp(a.pricePence)}
                    </div>
                    <button
                      type="button"
                      className={`badge ${a.depositPaid ? 'badge-active' : 'badge-expired'}`}
                      style={{ border: 'none', cursor: 'pointer', padding: '5px 11px' }}
                      onClick={() => handleUpdateBooking(a.id, { depositPaid: !a.depositPaid })}
                    >
                      {a.depositPaid
                        ? `Deposit Paid (${formatGbp(a.depositPence)})`
                        : `Deposit Pending (${formatGbp(a.depositPence)})`}
                    </button>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {a.status === 'scheduled' && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: '4px 10px' }}
                          onClick={async () => {
                            await handleUpdateBooking(a.id, { status: 'completed' });
                            if (a.userId) {
                              const match = clients.find((c) => c.id === a.userId);
                              if (match && window.confirm(`Session completed! Log "${a.title}" onto ${match.name}'s Ink Passport?`)) {
                                setAddTattooClient(match);
                                setTTitle(a.title);
                                setTPlacement(a.placement);
                                setTNotes(a.notes);
                              }
                            }
                          }}
                        >
                          <Check size={12} /> Complete
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--crimson)', padding: '4px 8px' }}
                        aria-label={`Delete booking for ${a.clientName}`}
                        onClick={() => handleDeleteBooking(a.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: ENQUIRIES (WITH PHOTOS, QUOTES & 1-TAP BOOK) */}
      {tab === 'enquiries' && (
        <section className="paper-card" style={{ padding: '24px' }}>
          <h2 className="font-serif" style={{ margin: '0 0 12px', fontSize: '1.85rem', fontWeight: 400 }}>
            Enquiries Inbox
          </h2>
          <div className="passport-filter-bar">
            {(['all', 'new', 'replied', 'booked'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={`passport-filter-pill ${enqFilter === f ? 'active' : ''}`}
                onClick={() => setEnqFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>

          {filteredEnquiries.length === 0 ? (
            <p className="muted">No enquiries match this filter.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {filteredEnquiries.map((enq) => {
                const draft = enqDrafts[enq.id] || { note: enq.adminNotes || '', quote: enq.quotedPence ? String(Math.round(enq.quotedPence / 100)) : '' };
                return (
                  <article key={enq.id} className="journal-entry-card">
                    <div className="journal-entry-body">
                      {enq.photoDataUrl && (
                        <button
                          type="button"
                          className="journal-photo-thumb"
                          title="Inspect client inspiration photo"
                          onClick={() => setLightboxImg({ src: enq.photoDataUrl!, title: `${enq.name} — ${enq.referencePiece || enq.placement}` })}
                        >
                          <img src={enq.photoDataUrl} alt={`${enq.name} reference`} />
                        </button>
                      )}
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div>
                            <strong style={{ fontSize: '1.05rem' }}>{enq.name}</strong>{' '}
                            <a href={`mailto:${enq.email}`} className="tiny-muted" style={{ textDecoration: 'underline' }}>
                              {enq.email}
                            </a>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className={`badge badge-${enq.status}`}>{enq.status}</span>
                            <select
                              className="select"
                              style={{ padding: '4px 10px', fontSize: '0.76rem', width: 'auto' }}
                              value={enq.status}
                              onChange={(e) => handleEnquiryUpdate(enq.id, { status: e.target.value })}
                            >
                              <option value="new">New</option>
                              <option value="replied">Replied</option>
                              <option value="booked">Booked</option>
                            </select>
                          </div>
                        </div>

                        <div className="tiny-muted" style={{ marginTop: 4 }}>
                          {PLACEMENT_LABEL_MAP[enq.placement] || enq.placement}
                          {enq.referencePiece ? ` · Inspired by ${enq.referencePiece}` : ''} · {enq.preferredTiming}
                        </div>
                        <p style={{ margin: '8px 0 10px', fontSize: '0.9rem', lineHeight: 1.5, color: 'var(--ink-secondary)' }}>
                          {enq.idea}
                        </p>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                          <input
                            className="input"
                            style={{ width: 92, padding: '6px 10px', fontSize: '0.82rem' }}
                            type="number"
                            placeholder="£ Quote"
                            value={draft.quote}
                            onChange={(e) =>
                              setEnqDrafts((p) => ({ ...p, [enq.id]: { ...draft, quote: e.target.value } }))
                            }
                          />
                          <input
                            className="input"
                            style={{ flex: 1, minWidth: 180, padding: '6px 10px', fontSize: '0.82rem' }}
                            placeholder="Private studio note…"
                            value={draft.note}
                            onChange={(e) =>
                              setEnqDrafts((p) => ({ ...p, [enq.id]: { ...draft, note: e.target.value } }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              handleEnquiryUpdate(enq.id, {
                                adminNotes: draft.note,
                                quotedPence: draft.quote ? Math.round(Number(draft.quote) * 100) : 0,
                              })
                            }
                          >
                            {enqSavedId === enq.id ? 'Saved ✓' : 'Save Note'}
                          </button>
                          <a
                            href={`mailto:${enq.email}?subject=${encodeURIComponent(`Tattoos by Helen — ${enq.referencePiece || 'Your Tattoo Enquiry'}`)}`}
                            className="btn btn-outline btn-sm"
                          >
                            <Mail size={12} /> Reply
                          </a>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() =>
                              openBookingModalPrefilled({
                                enquiryId: enq.id,
                                name: enq.name,
                                email: enq.email,
                                title: enq.referencePiece || `${PLACEMENT_LABEL_MAP[enq.placement] || 'Custom'} Piece`,
                                placement: enq.placement,
                                pricePounds: draft.quote || '120',
                                notes: enq.idea.slice(0, 180),
                              })
                            }
                          >
                            <CalendarPlus size={12} /> Book Appointment
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: AUTOMATED EMAILS & OUTBOX */}
      {tab === 'emails' && (() => {
        const filteredEmails = emailLogs.filter((em) => {
          const matchesCat = emailCategoryFilter === 'all' || em.category === emailCategoryFilter;
          const q = emailSearch.trim().toLowerCase();
          const matchesQ =
            !q ||
            em.recipientEmail.toLowerCase().includes(q) ||
            em.subject.toLowerCase().includes(q) ||
            em.relatedRef.toLowerCase().includes(q) ||
            em.eventType.toLowerCase().includes(q);
          return matchesCat && matchesQ;
        });
        const catLabel = (cat: string) =>
          cat === 'vouchers'
            ? 'Vouchers'
            : cat === 'passport'
              ? 'Ink Passport'
              : cat === 'bookings'
                ? 'Bookings'
                : 'Studio Alert';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div
              className="alert"
              style={{
                background: emailConfig?.liveDeliveryEnabled ? '#e9f3eb' : '#fdf3dc',
                border: `1px solid ${emailConfig?.liveDeliveryEnabled ? '#b8d3be' : '#ead19a'}`,
                color: emailConfig?.liveDeliveryEnabled ? '#1f4b30' : '#7a4d0e',
              }}
            >
              <Mail size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {emailConfig?.liveDeliveryEnabled ? (
                  <>
                    <strong>
                      Live Delivery Enabled (
                      {emailConfig.activeProvider === 'cloudflare_email'
                        ? 'Cloudflare Email Sending'
                        : emailConfig.activeProvider}
                      ).
                    </strong>{' '}
                    Automated client and studio emails are sent directly to inboxes and logged below.
                  </>
                ) : (
                  <>
                    <strong>Studio Outbox Preview Mode.</strong> Every automated email is rendered in full (HTML &amp;
                    plain text) and logged below so you can preview them before going live. When deployed on
                    Cloudflare, connecting <code>send_email</code> or setting <code>RESEND_API_KEY</code> delivers them
                    directly to inboxes automatically.
                  </>
                )}
              </span>
            </div>

            <section className="paper-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <div>
                  <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>
                    Automated Email Settings
                  </h2>
                  <p className="tiny-muted" style={{ margin: '2px 0 0' }}>
                    Choose where Helen receives alerts and which automated client updates are enabled.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={sendingTestEmail}
                    onClick={() => void handleSendTestEmail()}
                  >
                    <Send size={13} /> {sendingTestEmail ? 'Sending…' : 'Send Test Email'}
                  </button>
                </div>
              </div>

              {testEmailMsg && (
                <div
                  className={`alert ${testEmailMsg.kind === 'success' ? 'alert-success' : 'alert-error'}`}
                  style={{ marginBottom: 16 }}
                >
                  {testEmailMsg.kind === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  <span>{testEmailMsg.text}</span>
                </div>
              )}

              <form onSubmit={handleSaveEmailSettings} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 12 }}>
                  <div className="field">
                    <label htmlFor="em-notify">Studio Alert Email (Helen)</label>
                    <input
                      id="em-notify"
                      type="email"
                      className="input"
                      value={emailStudioNotify}
                      onChange={(e) => setEmailStudioNotify(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="em-from-name">Sender Name</label>
                    <input
                      id="em-from-name"
                      className="input"
                      value={emailFromName}
                      onChange={(e) => setEmailFromName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="em-from-email">From Email</label>
                    <input
                      id="em-from-email"
                      type="email"
                      className="input"
                      value={emailFromEmail}
                      onChange={(e) => setEmailFromEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="em-reply-to">Reply-To Email</label>
                    <input
                      id="em-reply-to"
                      type="email"
                      className="input"
                      value={emailReplyTo}
                      onChange={(e) => setEmailReplyTo(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                  {[
                    {
                      id: 'em-toggle-vouchers',
                      label: 'Gift Vouchers (order received, active QR, redeemed)',
                      checked: emailAutoVouchers,
                      onChange: setEmailAutoVouchers,
                    },
                    {
                      id: 'em-toggle-passport',
                      label: 'Ink Passport (welcome, verified pieces, milestones)',
                      checked: emailAutoPassport,
                      onChange: setEmailAutoPassport,
                    },
                    {
                      id: 'em-toggle-bookings',
                      label: 'Enquiries & Bookings (confirmations, aftercare, updates)',
                      checked: emailAutoBookings,
                      onChange: setEmailAutoBookings,
                    },
                    {
                      id: 'em-toggle-helen',
                      label: 'Studio Alerts to Helen (new orders & enquiries)',
                      checked: emailNotifyHelen,
                      onChange: setEmailNotifyHelen,
                    },
                  ].map((item) => (
                    <label
                      key={item.id}
                      htmlFor={item.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'rgba(255, 253, 250, 0.85)',
                        border: '1px solid var(--hairline)',
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        id={item.id}
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => item.onChange(e.target.checked)}
                        style={{ accentColor: 'var(--rosewood-deep)', width: 16, height: 16, flexShrink: 0 }}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={emailSaving}>
                    {emailSaving ? 'Saving…' : 'Save Email Settings'}
                  </button>
                  {emailSavedMsg && <span style={{ color: '#1f4b30', fontSize: '0.85rem' }}>{emailSavedMsg}</span>}
                </div>
              </form>
            </section>

            <section className="paper-card" style={{ padding: '24px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div>
                  <h2 className="font-serif" style={{ margin: 0, fontSize: '1.7rem', fontWeight: 400 }}>
                    Automated Email Outbox &amp; Log
                  </h2>
                  <p className="tiny-muted" style={{ margin: '2px 0 0' }}>
                    {emailSummary.sent} sent · {emailSummary.preview} preview · {emailSummary.failed} failed
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ width: 220 }}
                    placeholder="Search recipient, ref, subject…"
                    value={emailSearch}
                    onChange={(e) => setEmailSearch(e.target.value)}
                  />
                  <select
                    className="select"
                    style={{ width: 175 }}
                    value={emailCategoryFilter}
                    onChange={(e) => setEmailCategoryFilter(e.target.value)}
                  >
                    <option value="all">All Categories</option>
                    <option value="vouchers">Vouchers</option>
                    <option value="passport">Ink Passport</option>
                    <option value="bookings">Bookings &amp; Enquiries</option>
                    <option value="studio_alert">Studio Alerts</option>
                  </select>
                </div>
              </div>

              {filteredEmails.length === 0 ? (
                <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                  No automated emails logged yet. Click <strong>Send Test Email</strong> above or trigger a voucher
                  order, booking, or Ink Passport update to see emails appear here.
                </p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Category</th>
                        <th>Recipient</th>
                        <th>Subject</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEmails.map((em) => (
                        <tr key={em.id}>
                          <td className="tiny-muted" style={{ whiteSpace: 'nowrap' }}>
                            {new Date(em.createdAt).toLocaleString('en-GB', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td>
                            <span className="badge badge-neutral">{catLabel(em.category)}</span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.86rem' }}>{em.recipientEmail}</div>
                            {em.relatedRef && (
                              <div className="tiny-muted" style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.7rem' }}>
                                {em.relatedRef}
                              </div>
                            )}
                          </td>
                          <td style={{ maxWidth: 280 }}>{em.subject}</td>
                          <td>
                            <span
                              className={`badge ${
                                em.status === 'sent'
                                  ? 'badge-active'
                                  : em.status === 'failed'
                                    ? 'badge-void'
                                    : 'badge-pending_payment'
                              }`}
                            >
                              {em.status}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                style={{ padding: '4px 10px' }}
                                onClick={() => void handleOpenEmailPreview(em.id)}
                              >
                                <Eye size={13} /> Preview
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 9px' }}
                                disabled={resendingEmailId === em.id}
                                aria-label={`Resend email ${em.id}`}
                                onClick={() => void handleResendEmail(em.id)}
                              >
                                <RefreshCw size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {/* TAB 6: STUDIO SEASONS & AWAY NOTICE */}
      {tab === 'studio' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <section className="paper-card" style={{ padding: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
              <div>
                <div className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={12} /> Seasonal Atmosphere
                </div>
                <h2 className="font-serif" style={{ margin: '4px 0 0', fontSize: '1.8rem', fontWeight: 400 }}>
                  Live Website Season
                </h2>
              </div>
              {seasonSavedMsg && <span style={{ color: 'var(--sage)', fontSize: '0.86rem' }}>{seasonSavedMsg}</span>}
            </div>
            <div className="season-picker-grid" style={{ marginTop: 14 }}>
              {SEASONS.map((s) => {
                const isActive = activeSeason === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`season-picker-card ${isActive ? 'active' : ''}`}
                    disabled={savingSeason}
                    onClick={() => handleSelectSeason(s.id)}
                  >
                    <img src={s.image} alt={`${s.label} backdrop`} />
                    <div className="season-picker-meta">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong className="font-serif" style={{ fontSize: '1.12rem', fontWeight: 500 }}>{s.label}</strong>
                        {isActive && <span className="badge badge-active" style={{ padding: '2px 8px' }}>Active</span>}
                      </div>
                      <div className="tiny-muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>{s.particleLabel}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="paper-card" style={{ padding: '24px' }}>
            <h2 className="font-serif" style={{ margin: '0 0 6px', fontSize: '1.75rem', fontWeight: 400 }}>
              Studio Away Notice Banner
            </h2>
            <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 620, marginTop: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: '0.92rem' }}>
                <input
                  type="checkbox"
                  style={{ accentColor: 'var(--rosewood-deep)', width: 17, height: 17 }}
                  checked={awayEnabled}
                  onChange={(e) => setAwayEnabled(e.target.checked)}
                />
                Show away notice banner on the website
              </label>
              <textarea className="textarea" value={awayMessage} onChange={(e) => setAwayMessage(e.target.value)} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button type="submit" className="btn btn-primary btn-sm">Save Studio Notice</button>
                {settingsSaved && <span style={{ color: 'var(--sage)', fontSize: '0.84rem' }}>Saved ✓</span>}
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Mobile 6-Tab Thumb Nav */}
      <nav className="studio-mobile-nav no-print" aria-label="Studio Desk mobile navigation">
        <button type="button" className={`studio-mobile-tab ${tab === 'vouchers' ? 'active' : ''}`} onClick={() => setTab('vouchers')}>
          <QrCode size={18} />
          <span>Vouchers</span>
        </button>
        <button type="button" className={`studio-mobile-tab ${tab === 'clients' ? 'active' : ''}`} onClick={() => setTab('clients')}>
          <Users size={18} />
          <span>Clients</span>
        </button>
        <button type="button" className={`studio-mobile-tab ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
          <Calendar size={18} />
          <span>Diary</span>
        </button>
        <button type="button" className={`studio-mobile-tab ${tab === 'enquiries' ? 'active' : ''}`} onClick={() => setTab('enquiries')}>
          <Inbox size={18} />
          <span>Enquiries</span>
        </button>
        <button type="button" className={`studio-mobile-tab ${tab === 'emails' ? 'active' : ''}`} onClick={() => setTab('emails')}>
          <Mail size={18} />
          <span>Emails</span>
        </button>
        <button type="button" className={`studio-mobile-tab ${tab === 'studio' ? 'active' : ''}`} onClick={() => setTab('studio')}>
          <Sparkles size={18} />
          <span>Studio</span>
        </button>
      </nav>

      {/* EMAIL PREVIEW MODAL */}
      {previewEmail &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setPreviewEmail(null)}>
            <div
              className="modal-panel"
              style={{ maxWidth: 740, width: '95vw', maxHeight: '90vh', overflowY: 'auto' }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <span className="eyebrow">
                    {previewEmail.eventType} · {previewEmail.status}
                    {previewEmail.relatedRef ? ` · ${previewEmail.relatedRef}` : ''}
                  </span>
                  <h2 className="font-serif" style={{ margin: '2px 0 0', fontSize: '1.65rem', fontWeight: 400 }}>
                    {previewEmail.subject}
                  </h2>
                  <div className="tiny-muted" style={{ marginTop: 3 }}>
                    To: <strong>{previewEmail.recipientEmail}</strong> ({previewEmail.provider})
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: 6 }}
                  aria-label="Close email preview"
                  onClick={() => setPreviewEmail(null)}
                >
                  <X size={18} />
                </button>
              </div>

              {previewEmail.errorMessage && (
                <div className="alert alert-error" style={{ marginTop: 12 }}>
                  <AlertTriangle size={16} />
                  <span>{previewEmail.errorMessage}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 14, marginBottom: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`passport-filter-pill ${previewMode === 'html' ? 'active' : ''}`}
                    onClick={() => setPreviewMode('html')}
                  >
                    HTML Preview
                  </button>
                  <button
                    type="button"
                    className={`passport-filter-pill ${previewMode === 'text' ? 'active' : ''}`}
                    onClick={() => setPreviewMode('text')}
                  >
                    Plain Text
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={resendingEmailId === previewEmail.id}
                  onClick={() => void handleResendEmail(previewEmail.id)}
                >
                  <RefreshCw size={13} /> {resendingEmailId === previewEmail.id ? 'Sending…' : 'Resend'}
                </button>
              </div>

              {previewMode === 'html' ? (
                <iframe
                  title="Automated email HTML preview"
                  sandbox=""
                  srcDoc={previewEmail.htmlBody}
                  style={{
                    width: '100%',
                    height: 520,
                    border: '1px solid var(--hairline-strong)',
                    borderRadius: 'var(--radius-md)',
                    background: '#f3f0eb',
                  }}
                />
              ) : (
                <pre
                  style={{
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: '0.82rem',
                    lineHeight: 1.55,
                    padding: 16,
                    borderRadius: 'var(--radius-md)',
                    background: '#faf8f5',
                    border: '1px solid var(--hairline-strong)',
                    maxHeight: 520,
                    overflowY: 'auto',
                    margin: 0,
                  }}
                >
                  {previewEmail.textBody}
                </pre>
              )}
            </div>
          </div>,
          document.body,
        )}

      <QrScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onScan={handleQrScanned} defaultAutoAccept={true} />
      <CashVoucherPanel open={issueOpen} onClose={() => setIssueOpen(false)} onIssued={loadAllDeskData} />

      {/* CLIENT CRM CARD MODAL */}
      {selectedClient &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setSelectedClientId(null)}>
            <div className="modal-panel" style={{ maxWidth: 680, maxHeight: '88vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <span className="eyebrow">{selectedClient.memberCode} · Client CRM Card</span>
                  <h2 className="font-serif" style={{ margin: '2px 0 0', fontSize: '2rem', fontWeight: 400 }}>
                    {selectedClient.name}
                  </h2>
                  <div className="tiny-muted">{selectedClient.email} · {selectedClient.tattooCount} pieces · {formatGbp(selectedClient.activeVoucherCreditPence)} credit</div>
                </div>
                <button type="button" className="btn btn-ghost" style={{ padding: 6 }} aria-label="Close client card" onClick={() => setSelectedClientId(null)}>
                  <X size={18} />
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 18 }}>
                <div className="field">
                  <label>Phone</label>
                  <input className="input" value={editClientPhone} onChange={(e) => setEditClientPhone(e.target.value)} placeholder="07700 900000" />
                </div>
                <div className="field">
                  <label>Instagram</label>
                  <input className="input" value={editClientIg} onChange={(e) => setEditClientIg(e.target.value)} placeholder="@handle" />
                </div>
              </div>

              <div className="field" style={{ marginTop: 12 }}>
                <label>Client Tags</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {CRM_TAG_PRESETS.map((tag) => {
                    const active = editClientTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`passport-filter-pill ${active ? 'active' : ''}`}
                        onClick={() =>
                          setEditClientTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
                        }
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="field" style={{ marginTop: 12 }}>
                <label>Private Studio Notes (only Helen sees these)</label>
                <textarea
                  className="textarea"
                  value={editClientNotes}
                  onChange={(e) => setEditClientNotes(e.target.value)}
                  placeholder="Skin notes, needle preferences, healing history…"
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={savingClient} onClick={handleSaveClientCrm}>
                  {savingClient ? 'Saving…' : 'Save Client Details'}
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setAddTattooClient(selectedClient)}>
                  <Plus size={13} /> Log Verified Tattoo
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() =>
                    openBookingModalPrefilled({
                      userId: selectedClient.id,
                      name: selectedClient.name,
                      email: selectedClient.email,
                      phone: editClientPhone,
                    })
                  }
                >
                  <CalendarPlus size={13} /> Book Appointment
                </button>
                {clientSavedMsg && <span style={{ color: 'var(--sage)', fontSize: '0.84rem' }}>{clientSavedMsg}</span>}
              </div>

              {/* Client's Wishlist Ideas + Inspiration Photos */}
              <div style={{ marginTop: 22, paddingTop: 16, borderTop: '1px solid var(--hairline)' }}>
                <h3 className="font-serif" style={{ margin: '0 0 10px', fontSize: '1.35rem', fontWeight: 400 }}>
                  Saved Wishlist Ideas ({selectedClient.wishlist.length})
                </h3>
                {selectedClient.wishlist.length === 0 ? (
                  <p className="tiny-muted" style={{ margin: 0 }}>No saved ideas yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {selectedClient.wishlist.map((w) => (
                      <div key={w.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px', border: '1px solid var(--hairline)', borderRadius: 10, background: 'rgba(255,253,250,0.8)' }}>
                        {w.photoDataUrl && (
                          <button type="button" className="journal-photo-thumb" style={{ width: 52, height: 60 }} onClick={() => setLightboxImg({ src: w.photoDataUrl!, title: w.title })}>
                            <img src={w.photoDataUrl} alt={w.title} />
                          </button>
                        )}
                        <div style={{ flex: 1 }}>
                          <strong>{w.title}</strong>
                          <div className="tiny-muted">{PLACEMENT_LABEL_MAP[w.placement] || w.placement} · {w.style}</div>
                          {w.notes && <div className="tiny-muted">{w.notes}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Client's Tattoo History */}
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--hairline)' }}>
                <h3 className="font-serif" style={{ margin: '0 0 10px', fontSize: '1.35rem', fontWeight: 400 }}>
                  Tattoo History ({selectedClient.tattoos.length})
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {selectedClient.tattoos.map((t) => (
                    <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '9px 12px', border: '1px solid var(--hairline)', borderRadius: 10 }}>
                      <div>
                        <strong>{t.title}</strong>
                        <div className="tiny-muted">{PLACEMENT_LABEL_MAP[t.placement] || t.placement} · {formatUkDate(t.tattooDate)}</div>
                      </div>
                      {t.verifiedByHelen ? (
                        <span className="badge badge-verified"><BadgeCheck size={12} /> Verified</span>
                      ) : (
                        <button type="button" className="btn btn-outline btn-sm" style={{ padding: '4px 10px' }} onClick={() => handleVerifyTattoo(t.id)}>
                          Verify
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* ADD CLIENT MODAL */}
      {addClientOpen &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setAddClientOpen(false)}>
            <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>Add Client</h2>
                <button type="button" className="btn btn-ghost" style={{ padding: 6 }} aria-label="Close add client modal" onClick={() => setAddClientOpen(false)}><X size={18} /></button>
              </div>
              {ncError && <div className="alert alert-error" style={{ marginTop: 12 }}>{ncError}</div>}
              <form onSubmit={handleCreateClient} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
                <div className="field"><label>Full Name</label><input className="input" required value={ncName} onChange={(e) => setNcName(e.target.value)} /></div>
                <div className="field"><label>Email</label><input className="input" type="email" required value={ncEmail} onChange={(e) => setNcEmail(e.target.value)} /></div>
                <div className="field"><label>Phone</label><input className="input" value={ncPhone} onChange={(e) => setNcPhone(e.target.value)} /></div>
                <div className="field"><label>Instagram</label><input className="input" value={ncIg} onChange={(e) => setNcIg(e.target.value)} placeholder="@handle" /></div>
                <div className="field"><label>Private Studio Notes</label><textarea className="textarea" value={ncNotes} onChange={(e) => setNcNotes(e.target.value)} /></div>
                <button type="submit" className="btn btn-primary">Create Client Card</button>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* NEW BOOKING MODAL */}
      {bookingModalOpen &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setBookingModalOpen(false)}>
            <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>New Booking</h2>
                <button type="button" className="btn btn-ghost" style={{ padding: 6 }} aria-label="Close new booking modal" onClick={() => setBookingModalOpen(false)}><X size={18} /></button>
              </div>
              {bkError && <div className="alert alert-error" style={{ marginTop: 12 }}>{bkError}</div>}
              <form onSubmit={handleCreateBooking} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="field"><label>Client Name</label><input className="input" required value={bkName} onChange={(e) => setBkName(e.target.value)} /></div>
                  <div className="field"><label>Phone</label><input className="input" value={bkPhone} onChange={(e) => setBkPhone(e.target.value)} /></div>
                </div>
                <div className="field"><label>Client Email</label><input className="input" type="email" value={bkEmail} onChange={(e) => setBkEmail(e.target.value)} /></div>
                <div className="field"><label>Piece / Design</label><input className="input" required value={bkTitle} onChange={(e) => setBkTitle(e.target.value)} placeholder="e.g. Fine-Line Wildflower Forearm" /></div>
                <div className="field">
                  <label>Placement</label>
                  <select className="select" value={bkPlacement} onChange={(e) => setBkPlacement(e.target.value)}>
                    {PLACEMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                  <div className="field"><label>Date</label><input className="input" type="date" required value={bkDate} onChange={(e) => setBkDate(e.target.value)} /></div>
                  <div className="field"><label>Time</label><input className="input" type="time" value={bkTime} onChange={(e) => setBkTime(e.target.value)} /></div>
                  <div className="field"><label>Mins</label><input className="input" type="number" value={bkDur} onChange={(e) => setBkDur(e.target.value)} /></div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="field"><label>Total (£)</label><input className="input" type="number" value={bkPrice} onChange={(e) => setBkPrice(e.target.value)} /></div>
                  <div className="field"><label>Deposit (£)</label><input className="input" type="number" value={bkDeposit} onChange={(e) => setBkDeposit(e.target.value)} /></div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input type="checkbox" style={{ accentColor: 'var(--sage)' }} checked={bkDepPaid} onChange={(e) => setBkDepPaid(e.target.checked)} />
                  Deposit already received
                </label>
                <div className="field"><label>Notes</label><textarea className="textarea" value={bkNotes} onChange={(e) => setBkNotes(e.target.value)} /></div>
                <button type="submit" className="btn btn-primary">Save Booking</button>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* ADD VERIFIED TATTOO MODAL */}
      {addTattooClient &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setAddTattooClient(null)}>
            <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.75rem', fontWeight: 400 }}>
                  Log Verified Piece — {addTattooClient.name}
                </h2>
                <button type="button" className="btn btn-ghost" style={{ padding: 6 }} aria-label="Close log tattoo modal" onClick={() => setAddTattooClient(null)}><X size={18} /></button>
              </div>
              <form onSubmit={handleAddVerifiedTattoo} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
                <div className="field"><label>Tattoo Title</label><input className="input" required value={tTitle} onChange={(e) => setTTitle(e.target.value)} /></div>
                <div className="field">
                  <label>Placement</label>
                  <select className="select" value={tPlacement} onChange={(e) => setTPlacement(e.target.value)}>
                    {PLACEMENT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div className="field"><label>Style</label><input className="input" value={tStyle} onChange={(e) => setTStyle(e.target.value)} /></div>
                <div className="field"><label>Notes</label><textarea className="textarea" value={tNotes} onChange={(e) => setTNotes(e.target.value)} /></div>
                <button type="submit" className="btn btn-primary">Save Verified Tattoo</button>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* PHONE APP MODAL */}
      {phoneModalOpen &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setPhoneModalOpen(false)}>
            <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>Studio Desk on Phone</h2>
                <button type="button" className="btn btn-ghost" style={{ padding: 6 }} aria-label="Close phone app modal" onClick={() => setPhoneModalOpen(false)}><X size={18} /></button>
              </div>
              <div style={{ textAlign: 'center', margin: '18px 0' }}>
                {networkInfo?.qrDataUrl ? (
                  <>
                    <img src={networkInfo.qrDataUrl} alt="Phone Studio Desk QR" style={{ width: 180, height: 180, margin: '0 auto 10px', borderRadius: 10, border: '1px solid var(--hairline-strong)', background: '#FAF8F5', padding: 6 }} />
                    <div className="tiny-muted" style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.8rem' }}>{networkInfo.studioUrl}</div>
                    <p className="tiny-muted" style={{ margin: '10px auto 0', maxWidth: 320, fontSize: '0.8rem' }}>
                      Scan with your phone camera to open Studio Desk over HTTPS and save to your Home Screen for native live QR scanning.
                    </p>
                  </>
                ) : (
                  <p className="tiny-muted">Generating Studio Desk link…</p>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {deferredInstall && (
                  <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={async () => { await deferredInstall.prompt(); setDeferredInstall(null); }}>
                    <Download size={14} /> Install App
                  </button>
                )}
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setPhoneModalOpen(false)}>Done</button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* INSPIRATION PHOTO LIGHTBOX */}
      {lightboxImg &&
        createPortal(
          <div className="overlay-backdrop no-print" onClick={() => setLightboxImg(null)}>
            <div className="modal-panel" style={{ maxWidth: 520, textAlign: 'center', padding: 18 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <img src={lightboxImg.src} alt={lightboxImg.title} style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 10 }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                <span className="font-serif" style={{ fontSize: '1.2rem' }}>{lightboxImg.title}</span>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setLightboxImg(null)}>Close</button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
