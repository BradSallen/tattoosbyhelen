import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Gift,
  Heart,
  ImagePlus,
  LogOut,
  Pencil,
  Plus,
  Printer,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import { BodyPlacementMap } from '../components/BodyPlacementMap';
import type { EnquiryPrefill } from '../components/EnquiryDrawer';
import type { SeasonId } from '../data/seasons';
import { PLACEMENT_LABEL_MAP, PLACEMENT_OPTIONS } from '../data/tattoos';
import { compressImageFile } from '../utils/compressImage';
import {
  formatGbp,
  formatUkDate,
  isVoucherExpired,
  type ClientTattoo,
  type ClientUser,
  type Milestone,
  type VoucherRecord,
  type WishlistItem,
} from '../types';

interface PassportPageProps {
  hasBanner: boolean;
  season: SeasonId;
  onOpenEnquiry: (prefill?: EnquiryPrefill) => void;
}

const SEASON_GREETINGS: Record<SeasonId, string> = {
  winter: 'Hope you’re keeping cosy this winter — fresh wraps and warm studio tea are always waiting for you.',
  spring: 'Fresh spring blooms are inspiring lots of delicate fine-line stems on the booking list right now.',
  summer: 'Remember SPF 50 over healed ink this summer so every crisp botanical line stays rich and clear.',
  autumn: 'Autumn is the loveliest season for healing larger pieces under soft knitwear and gentle light.',
};

const BIRTHDAY_MONTHS = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const STYLE_CHOICES = [
  'Fine-Line Botanical',
  'Single-Needle Script',
  'Ornamental & Dotwork',
  'Micro-Realism',
  'Patchwork & Whimsy',
  'Memorial Keepsakes',
];

type BookletTab = 'journal' | 'wishlist' | 'vouchers';
type JournalFilter = 'all' | 'verified' | 'healing' | 'healed';

function getTierName(count: number): string {
  if (count >= 10) return 'Living Gallery';
  if (count >= 5) return 'Studio Muse';
  if (count >= 3) return 'Botanical Collector';
  if (count >= 1) return 'First Mark';
  return 'New Collector';
}

function getNextTarget(count: number): { target: number; label: string; pct: number } {
  if (count < 1) return { target: 1, label: 'First Mark', pct: 0 };
  if (count < 3) return { target: 3, label: 'Botanical Collector', pct: (count / 3) * 100 };
  if (count < 5) return { target: 5, label: 'Studio Muse', pct: (count / 5) * 100 };
  if (count < 10) return { target: 10, label: 'Living Gallery', pct: (count / 10) * 100 };
  return { target: 10, label: 'Living Gallery', pct: 100 };
}

export function PassportPage({ hasBanner, season, onOpenEnquiry }: PassportPageProps) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<ClientUser | null>(null);
  const [tattoos, setTattoos] = useState<ClientTattoo[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [aftercareItems, setAftercareItems] = useState<string[]>([]);

  // Auth form
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<BookletTab>('journal');
  const [journalFilter, setJournalFilter] = useState<JournalFilter>('all');
  const [selectedPlacement, setSelectedPlacement] = useState<string | null>(null);
  const [expandedAftercareId, setExpandedAftercareId] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);

  // Log tattoo modal
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPlacement, setNewPlacement] = useState('forearm-botanical');
  const [newStyle, setNewStyle] = useState('Fine-Line Botanical');
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newNotes, setNewNotes] = useState('');
  const [newPhoto, setNewPhoto] = useState('');
  const [logError, setLogError] = useState('');
  const [savingLog, setSavingLog] = useState(false);
  const logFileRef = useRef<HTMLInputElement>(null);

  // Edit tattoo story/photo modal
  const [editingTattoo, setEditingTattoo] = useState<ClientTattoo | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editStyle, setEditStyle] = useState('');
  const [editPhoto, setEditPhoto] = useState('');
  const [editRemovePhoto, setEditRemovePhoto] = useState(false);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const editFileRef = useRef<HTMLInputElement>(null);

  // Wishlist modal
  const [wishModalOpen, setWishModalOpen] = useState(false);
  const [wishTitle, setWishTitle] = useState('');
  const [wishPlacement, setWishPlacement] = useState('shoulder');
  const [wishStyle, setWishStyle] = useState('Fine-Line Botanical');
  const [wishNotes, setWishNotes] = useState('');
  const [wishPhoto, setWishPhoto] = useState('');
  const [wishError, setWishError] = useState('');
  const [savingWish, setSavingWish] = useState(false);
  const wishCamRef = useRef<HTMLInputElement>(null);
  const wishFileRef = useRef<HTMLInputElement>(null);
  const wishQuickFileRef = useRef<HTMLInputElement>(null);
  const [wishPhotoTargetId, setWishPhotoTargetId] = useState<number | null>(null);

  // Profile preferences
  const [prefName, setPrefName] = useState('');
  const [prefStyle, setPrefStyle] = useState('Fine-Line Botanical');
  const [prefMonth, setPrefMonth] = useState('');
  const [prefNote, setPrefNote] = useState('');
  const [prefEmailOptIn, setPrefEmailOptIn] = useState(true);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const loadPassport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/passport');
      if (res.status === 401) {
        setUser(null);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setUser(data.user);
      setTattoos(data.tattoos || []);
      setVouchers(data.vouchers || []);
      setWishlist(data.wishlist || []);
      setMilestones(data.milestones || []);
      setAftercareItems(data.aftercareItems || []);
      if (data.user) {
        setPrefName(data.user.name || '');
        setPrefStyle(data.user.favouriteStyle || 'Fine-Line Botanical');
        setPrefMonth(data.user.birthdayMonth || '');
        setPrefNote(data.user.memberNote || '');
        setPrefEmailOptIn(data.user.emailOptIn !== false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPassport();
  }, [loadPassport]);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body = authMode === 'login' ? { email, password } : { name, email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      await loadPassport();
    } catch {
      setAuthError('Unable to reach studio server.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setTattoos([]);
    setVouchers([]);
    setWishlist([]);
  }

  async function handleCopyMemberCode() {
    const code = user?.memberCode || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // clipboard unavailable in restricted browser context
    }
  }

  async function handleToggleAftercare(tattoo: ClientTattoo, index: number) {
    const next = tattoo.aftercare.map((v, i) => (i === index ? !v : v));
    setTattoos((prev) => prev.map((t) => (t.id === tattoo.id ? { ...t, aftercare: next } : t)));
    const res = await fetch(`/api/passport/tattoos/${tattoo.id}/aftercare`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aftercare: next }),
    });
    if (!res.ok) {
      await loadPassport();
    }
  }

  async function handlePhotoSelect(file: File | undefined, target: 'new' | 'edit') {
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      if (target === 'new') {
        setNewPhoto(compressed);
        setLogError('');
      } else {
        setEditPhoto(compressed);
        setEditRemovePhoto(false);
        setEditError('');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not attach photo.';
      if (target === 'new') setLogError(msg);
      else setEditError(msg);
    }
  }

  function openQuickLogForPlacement(placement: string) {
    setNewPlacement(placement);
    setLogError('');
    setNewPhoto('');
    setLogModalOpen(true);
  }

  async function handleLogTattoo(e: React.FormEvent) {
    e.preventDefault();
    setLogError('');
    setSavingLog(true);
    try {
      const res = await fetch('/api/passport/tattoos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle,
          placement: newPlacement,
          style: newStyle,
          tattooDate: newDate,
          notes: newNotes,
          photoDataUrl: newPhoto,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLogError(data.error || 'Could not save tattoo.');
        return;
      }
      setLogModalOpen(false);
      setNewTitle('');
      setNewNotes('');
      setNewPhoto('');
      setActiveTab('journal');
      await loadPassport();
    } finally {
      setSavingLog(false);
    }
  }

  function openEditModal(tattoo: ClientTattoo) {
    setEditingTattoo(tattoo);
    setEditNotes(tattoo.notes || '');
    setEditStyle(tattoo.style || '');
    setEditPhoto(tattoo.photoDataUrl || '');
    setEditRemovePhoto(false);
    setEditError('');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTattoo) return;
    setSavingEdit(true);
    setEditError('');
    try {
      const payload: Record<string, unknown> = {
        notes: editNotes,
        style: editStyle,
      };
      if (editRemovePhoto) {
        payload.removePhoto = true;
      } else if (editPhoto && editPhoto !== editingTattoo.photoDataUrl) {
        payload.photoDataUrl = editPhoto;
      }
      const res = await fetch(`/api/passport/tattoos/${editingTattoo.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Could not update entry.');
        return;
      }
      setTattoos((prev) => prev.map((t) => (t.id === data.tattoo.id ? data.tattoo : t)));
      setEditingTattoo(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteTattoo(id: number) {
    const res = await fetch(`/api/passport/tattoos/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadPassport();
    }
  }

  async function handleAddWish(e: React.FormEvent) {
    e.preventDefault();
    setSavingWish(true);
    setWishError('');
    try {
      const res = await fetch('/api/passport/wishlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: wishTitle,
          placement: wishPlacement,
          style: wishStyle,
          notes: wishNotes,
          photoDataUrl: wishPhoto,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setWishError(data.error || 'Could not save idea.');
        return;
      }
      setWishModalOpen(false);
      setWishTitle('');
      setWishNotes('');
      setWishPhoto('');
      setWishlist((prev) => [data.item, ...prev]);
    } finally {
      setSavingWish(false);
    }
  }

  async function handleWishPhotoPick(file: File | undefined) {
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setWishPhoto(compressed);
      setWishError('');
    } catch (err) {
      setWishError(err instanceof Error ? err.message : 'Could not attach photo.');
    }
  }

  async function handleQuickWishPhoto(file: File | undefined) {
    if (!file || wishPhotoTargetId === null) return;
    const id = wishPhotoTargetId;
    setWishPhotoTargetId(null);
    try {
      const compressed = await compressImageFile(file);
      const res = await fetch(`/api/passport/wishlist/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoDataUrl: compressed }),
      });
      if (res.ok) {
        const data = await res.json();
        setWishlist((prev) => prev.map((it) => (it.id === id ? data.item : it)));
      }
    } catch {
      // ignore invalid image
    }
  }

  async function handleDeleteWish(id: number) {
    const res = await fetch(`/api/passport/wishlist/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setWishlist((prev) => prev.filter((item) => item.id !== id));
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      const res = await fetch('/api/passport/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: prefName,
          favouriteStyle: prefStyle,
          birthdayMonth: prefMonth,
          memberNote: prefNote,
          emailOptIn: prefEmailOptIn,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setProfileSaved(true);
        setTimeout(() => setProfileSaved(false), 2600);
      }
    } finally {
      setSavingProfile(false);
    }
  }

  const activeCreditPence = useMemo(
    () =>
      vouchers
        .filter((v) => v.status === 'active' && !isVoucherExpired(v))
        .reduce((sum, v) => sum + v.amountPence, 0),
    [vouchers],
  );

  const uniqueZones = useMemo(() => new Set(tattoos.map((t) => t.placement)).size, [tattoos]);
  const verifiedCount = useMemo(() => tattoos.filter((t) => t.verifiedByHelen).length, [tattoos]);

  const filteredTattoos = useMemo(() => {
    return tattoos.filter((t) => {
      if (selectedPlacement && t.placement !== selectedPlacement) return false;
      const done = t.aftercare.filter(Boolean).length;
      const total = Math.max(1, aftercareItems.length);
      if (journalFilter === 'verified') return t.verifiedByHelen;
      if (journalFilter === 'healing') return done < total;
      if (journalFilter === 'healed') return done >= total;
      return true;
    });
  }, [tattoos, selectedPlacement, journalFilter, aftercareItems.length]);

  const progress = getNextTarget(tattoos.length);
  const tierName = getTierName(tattoos.length);

  if (loading) {
    return (
      <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`} style={{ textAlign: 'center' }}>
        <p className="muted">Opening your Ink Passport…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
        <header className="page-header">
          <span className="eyebrow">Tattoos by Helen · Collector Membership</span>
          <h1 className="page-title">
            Ink Passport
            <span className="page-script">every story kept</span>
          </h1>
          <div style={{ margin: '12px 0' }}>
            <BotanicalSprig width={150} />
          </div>
          <p className="page-lead">
            Your personal keepsake booklet with Helen — collect your verified pieces, attach healed photos, save future
            placement dreams, follow guided aftercare, and keep every gift voucher at your fingertips.
          </p>
        </header>

        <div className="passport-hero-grid" style={{ maxWidth: 920, margin: '0 auto', alignItems: 'center' }}>
          {/* Preview embossed membership card so visitors feel the brand before signing in */}
          <div className="collector-card" aria-hidden="true">
            <div className="collector-card-inner">
              <div className="collector-card-top">
                <div>
                  <div className="collector-card-eyebrow">Studio Collector Card</div>
                  <div className="collector-card-brand">
                    Tattoos <span className="script">by Helen</span>
                  </div>
                </div>
                <span className="collector-tier-pill">Botanical Collector</span>
              </div>
              <div>
                <div className="collector-card-name">Claire Evans</div>
                <div className="collector-card-code">TBH-0001</div>
              </div>
              <div className="collector-card-stats">
                <div>
                  <div className="collector-stat-num">3</div>
                  <div className="collector-stat-lbl">Pieces</div>
                </div>
                <div>
                  <div className="collector-stat-num">3</div>
                  <div className="collector-stat-lbl">Zones</div>
                </div>
                <div>
                  <div className="collector-stat-num">£100</div>
                  <div className="collector-stat-lbl">Credit</div>
                </div>
              </div>
              <div className="collector-card-foot">
                <span>Fine-Line &amp; Botanical Atelier</span>
                <span>♡ Est. Member Booklet</span>
              </div>
            </div>
          </div>

          <div className="paper-card" style={{ padding: 'clamp(24px, 3.6vw, 34px)' }}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
              <button
                type="button"
                className={`desk-tab ${authMode === 'login' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`desk-tab ${authMode === 'register' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                }}
              >
                Join Studio
              </button>
            </div>

            {authError && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                {authError}
              </div>
            )}

            <form onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {authMode === 'register' && (
                <div className="field">
                  <label htmlFor="p-name">Full Name</label>
                  <input
                    id="p-name"
                    className="input"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Claire Evans"
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="p-email">Email Address</label>
                <input
                  id="p-email"
                  type="email"
                  className="input"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>

              <div className="field">
                <label htmlFor="p-pass">Password</label>
                <input
                  id="p-pass"
                  type="password"
                  className="input"
                  required
                  minLength={authMode === 'register' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              <button type="submit" className="btn btn-primary" disabled={authBusy} style={{ marginTop: 4 }}>
                {authBusy ? 'Please wait…' : authMode === 'login' ? 'Open My Passport' : 'Create My Ink Passport'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      {/* Hero Row: Greeting + Tactile Collector Membership Card */}
      <div className="passport-hero-grid">
        <div className="paper-card passport-greeting-card">
          <div>
            <span className="eyebrow">Tattoos by Helen · Client Ink Passport</span>
            <h1
              className="font-serif"
              style={{
                fontSize: 'clamp(2.15rem, 3.8vw, 3.1rem)',
                fontWeight: 300,
                margin: '4px 0 0',
                lineHeight: 1.02,
              }}
            >
              Welcome back,{' '}
              <span className="font-script" style={{ fontSize: 'clamp(2.6rem, 4.4vw, 3.5rem)' }}>
                {user.name.split(' ')[0]}
              </span>
            </h1>
            <p className="tiny-muted" style={{ margin: '6px 0 0' }}>
              {user.email} · Favourite style: {user.favouriteStyle || 'Fine-Line Botanical'}
            </p>
          </div>

          <div className="passport-helen-note">
            {SEASON_GREETINGS[season]}
            <span className="passport-helen-sig">— Helen ♡</span>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setNewPhoto('');
                setLogError('');
                setLogModalOpen(true);
              }}
            >
              <Plus size={14} /> Log a Tattoo
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setWishError('');
                setWishModalOpen(true);
              }}
            >
              <BookmarkPlus size={14} /> Save Future Idea
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                onOpenEnquiry({
                  name: user.name,
                  email: user.email,
                  placement: selectedPlacement || 'forearm-botanical',
                })
              }
            >
              <Send size={13} /> Message Helen
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} style={{ marginLeft: 'auto' }}>
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>

        {/* Embossed Collector Membership Card */}
        <div className="collector-card">
          <div className="collector-card-inner">
            <div className="collector-card-top">
              <div>
                <div className="collector-card-eyebrow">Studio Membership</div>
                <div className="collector-card-brand">
                  Tattoos <span className="script">by Helen</span>
                </div>
              </div>
              <span className="collector-tier-pill">
                <Sparkles size={10} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                {tierName}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
              <div>
                <div className="collector-card-name">{user.name}</div>
                <div className="collector-card-code">{user.memberCode || `TBH-${String(user.id).padStart(4, '0')}`}</div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: '#f0d7b8', border: '1px solid rgba(226, 197, 163, 0.28)', padding: '5px 10px' }}
                onClick={handleCopyMemberCode}
              >
                {copiedCode ? <Check size={12} /> : <Copy size={12} />}
                {copiedCode ? 'Copied' : 'ID'}
              </button>
            </div>

            <div className="collector-card-stats">
              <div>
                <div className="collector-stat-num">{tattoos.length}</div>
                <div className="collector-stat-lbl">Pieces</div>
              </div>
              <div>
                <div className="collector-stat-num">{uniqueZones}</div>
                <div className="collector-stat-lbl">Zones</div>
              </div>
              <div>
                <div className="collector-stat-num">{formatGbp(activeCreditPence)}</div>
                <div className="collector-stat-lbl">Voucher Credit</div>
              </div>
            </div>

            <div className="collector-card-foot">
              <span>Member since {formatUkDate(user.createdAt)}</span>
              <span>{verifiedCount} verified ♡</span>
            </div>
          </div>
        </div>
      </div>

      {/* Milestones & Progress Bar */}
      <section className="paper-card" style={{ padding: '22px 26px', marginBottom: 26 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="eyebrow">Collector Milestones &amp; Studio Perks</div>
            <div className="font-serif" style={{ fontSize: '1.35rem', marginTop: 2 }}>
              {tattoos.length >= 10
                ? 'Living Gallery achieved — thank you for wearing Helen’s art ♡'
                : `${tattoos.length} of ${progress.target} pieces toward ${progress.label}`}
            </div>
          </div>
          <span className="badge badge-verified">
            <BadgeCheck size={12} /> {verifiedCount} Verified by Helen
          </span>
        </div>

        <div className="milestone-progress-wrap">
          <div className="milestone-progress-rail" aria-hidden="true">
            <div className="milestone-progress-fill" style={{ width: `${Math.min(100, progress.pct)}%` }} />
          </div>
        </div>

        <div className="milestone-track">
          {milestones.map((m) => (
            <div key={m.count} className={`milestone-card ${m.achieved ? 'achieved' : ''}`}>
              <div
                className="font-serif"
                style={{ fontSize: '1.55rem', color: m.achieved ? 'var(--rosewood-deep)' : 'var(--ink-muted)' }}
              >
                {m.count}
              </div>
              <div style={{ fontSize: '0.76rem', letterSpacing: '0.1em', textTransform: 'uppercase', marginTop: 2 }}>
                {m.title}
              </div>
              <div className="tiny-muted" style={{ fontSize: '0.72rem', marginTop: 4 }}>
                {m.achieved ? 'Unlocked ♡' : m.subtitle}
              </div>
              {m.perk && <div className="milestone-perk">{m.perk}</div>}
            </div>
          ))}
        </div>
      </section>

      {/* Main Grid: Silhouette + Booklet Tabs */}
      <div className="passport-grid">
        <aside className="paper-card" style={{ padding: '24px 20px' }}>
          <div className="eyebrow" style={{ textAlign: 'center', marginBottom: 14 }}>
            Your Placement Silhouette
          </div>
          <BodyPlacementMap
            tattoos={tattoos}
            selectedPlacement={selectedPlacement}
            onSelectPlacement={(p) => {
              setSelectedPlacement(p);
              if (p) setActiveTab('journal');
            }}
            onQuickLogPlacement={openQuickLogForPlacement}
          />
        </aside>

        <div>
          {/* Booklet Section Switcher */}
          <div className="passport-section-tabs" role="tablist" aria-label="Ink Passport sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'journal'}
              className={`desk-tab ${activeTab === 'journal' ? 'active' : ''}`}
              onClick={() => setActiveTab('journal')}
            >
              Tattoo Journal ({tattoos.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'wishlist'}
              className={`desk-tab ${activeTab === 'wishlist' ? 'active' : ''}`}
              onClick={() => setActiveTab('wishlist')}
            >
              <Heart size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />
              Ideas Wishlist ({wishlist.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'vouchers'}
              className={`desk-tab ${activeTab === 'vouchers' ? 'active' : ''}`}
              onClick={() => setActiveTab('vouchers')}
            >
              Vouchers &amp; Profile ({vouchers.length})
            </button>
          </div>

          {/* TAB 1: Tattoo Journal */}
          {activeTab === 'journal' && (
            <section className="paper-card" role="tabpanel" aria-label="Tattoo Journal" style={{ padding: '24px 26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>
                  Tattoo Journal
                </h2>
                {selectedPlacement && (
                  <button
                    type="button"
                    className="badge badge-neutral"
                    style={{ border: 'none', cursor: 'pointer' }}
                    onClick={() => setSelectedPlacement(null)}
                  >
                    {PLACEMENT_LABEL_MAP[selectedPlacement] || selectedPlacement} ×
                  </button>
                )}
              </div>

              <div className="passport-filter-bar">
                {(
                  [
                    { id: 'all', label: 'All Pieces' },
                    { id: 'verified', label: 'Verified by Helen' },
                    { id: 'healing', label: 'Healing Now' },
                    { id: 'healed', label: 'Fully Healed' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`passport-filter-pill ${journalFilter === f.id ? 'active' : ''}`}
                    onClick={() => setJournalFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredTattoos.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 12px' }}>
                  <BotanicalSprig width={120} />
                  <p className="muted" style={{ marginTop: 12 }}>
                    No tattoos match this filter yet.
                  </p>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => setLogModalOpen(true)}>
                    <Plus size={13} /> Log a Tattoo
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {filteredTattoos.map((tattoo) => {
                    const doneCount = tattoo.aftercare.filter(Boolean).length;
                    const totalSteps = Math.max(1, aftercareItems.length);
                    const pct = Math.round((doneCount / totalSteps) * 100);
                    const isOpen = expandedAftercareId === tattoo.id;
                    return (
                      <article key={tattoo.id} className="journal-entry-card">
                        <div className="journal-entry-body">
                          {tattoo.photoDataUrl ? (
                            <button
                              type="button"
                              className="journal-photo-thumb"
                              title="Inspect saved photo"
                              onClick={() =>
                                setPreviewPhoto({ src: tattoo.photoDataUrl!, title: tattoo.title })
                              }
                            >
                              <img src={tattoo.photoDataUrl} alt={`${tattoo.title} photo`} />
                            </button>
                          ) : null}

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <h3 className="font-serif" style={{ margin: 0, fontSize: '1.38rem', fontWeight: 500 }}>
                                    {tattoo.title}
                                  </h3>
                                  {tattoo.verifiedByHelen ? (
                                    <span className="badge badge-verified">
                                      <BadgeCheck size={12} /> Verified by Helen
                                    </span>
                                  ) : (
                                    <span className="badge badge-neutral">Self-logged</span>
                                  )}
                                  {doneCount === totalSteps && (
                                    <span className="badge badge-active">Healed ♡</span>
                                  )}
                                </div>
                                <div className="tiny-muted" style={{ marginTop: 4 }}>
                                  {PLACEMENT_LABEL_MAP[tattoo.placement] || tattoo.placement} · {tattoo.style} ·{' '}
                                  {formatUkDate(tattoo.tattooDate)}
                                </div>
                              </div>

                              <div style={{ display: 'flex', gap: 4 }}>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '6px 8px' }}
                                  title="Edit story notes or attach healed photo"
                                  onClick={() => openEditModal(tattoo)}
                                >
                                  <Pencil size={14} />
                                </button>
                                {!tattoo.verifiedByHelen && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ color: 'var(--crimson)', padding: '6px 8px' }}
                                    title="Delete self-logged entry"
                                    onClick={() => handleDeleteTattoo(tattoo.id)}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </div>

                            {tattoo.notes && (
                              <p className="muted" style={{ margin: '10px 0 0', fontSize: '0.88rem', lineHeight: 1.55 }}>
                                {tattoo.notes}
                              </p>
                            )}

                            <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ paddingLeft: 0 }}
                                onClick={() => setExpandedAftercareId(isOpen ? null : tattoo.id)}
                              >
                                Aftercare ({doneCount}/{aftercareItems.length})
                                <span className="aftercare-meter" aria-hidden="true">
                                  <span className="aftercare-meter-fill" style={{ width: `${pct}%` }} />
                                </span>
                                {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </button>

                              {!tattoo.photoDataUrl && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ fontSize: '0.7rem', color: 'var(--rosewood-deep)' }}
                                  onClick={() => openEditModal(tattoo)}
                                >
                                  <Camera size={12} /> Add healed photo
                                </button>
                              )}
                            </div>

                            {isOpen && (
                              <div className="aftercare-list">
                                {aftercareItems.map((label, idx) => {
                                  const checked = Boolean(tattoo.aftercare[idx]);
                                  return (
                                    <label key={idx} className={`aftercare-item ${checked ? 'done' : ''}`}>
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => handleToggleAftercare(tattoo, idx)}
                                      />
                                      <span>{label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: Saved Future Ideas Wishlist */}
          {activeTab === 'wishlist' && (
            <section className="paper-card" role="tabpanel" aria-label="Ideas Wishlist" style={{ padding: '24px 26px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                <div>
                  <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>
                    Saved Placement Ideas
                  </h2>
                  <p className="tiny-muted" style={{ margin: '4px 0 0' }}>
                    Keep your dream pieces together and send any idea straight to Helen when you’re ready.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setWishError('');
                    setWishModalOpen(true);
                  }}
                >
                  <BookmarkPlus size={14} /> Add Idea
                </button>
              </div>

              {wishlist.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '28px 12px' }}>
                  <BotanicalSprig width={120} />
                  <p className="muted" style={{ marginTop: 12 }}>
                    No dream pieces saved yet — snap a photo or jot down an idea for your next appointment!
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <input
                    ref={wishQuickFileRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                    onChange={(e) => handleQuickWishPhoto(e.target.files?.[0])}
                  />
                  {wishlist.map((item) => (
                    <div key={item.id} className="wishlist-card">
                      {item.photoDataUrl ? (
                        <button
                          type="button"
                          className="journal-photo-thumb"
                          title="Inspect inspiration photo"
                          onClick={() => setPreviewPhoto({ src: item.photoDataUrl!, title: item.title })}
                        >
                          <img src={item.photoDataUrl} alt={`${item.title} inspiration`} />
                        </button>
                      ) : null}
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <h3 className="font-serif" style={{ margin: 0, fontSize: '1.3rem', fontWeight: 500 }}>
                          {item.title}
                        </h3>
                        <div className="tiny-muted" style={{ marginTop: 3 }}>
                          {PLACEMENT_LABEL_MAP[item.placement] || item.placement} · {item.style}
                        </div>
                        {item.notes && (
                          <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.86rem', lineHeight: 1.5 }}>
                            {item.notes}
                          </p>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setWishPhotoTargetId(item.id);
                            wishQuickFileRef.current?.click();
                          }}
                        >
                          <Camera size={12} /> {item.photoDataUrl ? 'Retake' : 'Add Photo'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() =>
                            onOpenEnquiry({
                              name: user.name,
                              email: user.email,
                              placement: item.placement,
                              referencePiece: item.title,
                              idea: item.notes || `I’d love to book "${item.title}" (${item.style}).`,
                              photoDataUrl: item.photoDataUrl || '',
                            })
                          }
                        >
                          <Send size={12} /> Send to Helen
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--crimson)', padding: '6px 8px' }}
                          title="Remove saved idea"
                          onClick={() => handleDeleteWish(item.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: Vouchers & Studio Preferences */}
          {activeTab === 'vouchers' && (
            <div role="tabpanel" aria-label="Vouchers and Studio Preferences" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              <section className="paper-card" style={{ padding: '24px 26px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                  <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>
                    My Gift Vouchers
                  </h2>
                  <Link to="/vouchers" className="btn btn-outline btn-sm">
                    <Gift size={13} /> Order New Voucher
                  </Link>
                </div>

                {vouchers.length === 0 ? (
                  <p className="muted" style={{ fontSize: '0.9rem', margin: 0 }}>
                    Vouchers purchased using <strong>{user.email}</strong> appear here automatically for easy
                    reprinting.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {vouchers.map((v) => {
                      const expired = isVoucherExpired(v);
                      const isPending = v.status === 'pending_payment';
                      return (
                        <div
                          key={v.code}
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 12,
                            padding: '14px 18px',
                            border: '1px solid var(--hairline)',
                            borderRadius: 'var(--radius-md)',
                            background: 'rgba(255, 253, 250, 0.78)',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="voucher-code-mono" style={{ fontSize: '0.98rem' }}>
                                {v.code}
                              </span>
                              <span className={`badge badge-${isPending ? 'pending_payment' : expired ? 'void' : v.status}`}>
                                {isPending ? 'awaiting payment' : expired ? 'expired' : v.status}
                              </span>
                            </div>
                            <div className="tiny-muted" style={{ marginTop: 3 }}>
                              {formatGbp(v.amountPence)} · For {v.recipientName} ·{' '}
                              {isPending
                                ? 'Awaiting Helen’s payment confirmation'
                                : `Valid until ${formatUkDate(v.expiresAt)}`}
                            </div>
                          </div>

                          <Link to={`/voucher/${encodeURIComponent(v.code)}`} className="btn btn-outline btn-sm">
                            <Printer size={13} /> {isPending ? 'View Order Status' : 'Open & Print'}
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="paper-card" style={{ padding: '24px 26px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                  <UserCheck size={18} style={{ color: 'var(--rosewood-deep)' }} />
                  <h2 className="font-serif" style={{ margin: 0, fontSize: '1.75rem', fontWeight: 400 }}>
                    Studio Preferences
                  </h2>
                </div>
                <p className="tiny-muted" style={{ marginTop: 0, marginBottom: 16 }}>
                  Personalise your collector card so Helen knows your favourite styles and birthday month.
                </p>

                <form onSubmit={handleSaveProfile} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, alignItems: 'end' }}>
                  <div className="field">
                    <label htmlFor="pref-name">Display Name</label>
                    <input
                      id="pref-name"
                      className="input"
                      value={prefName}
                      onChange={(e) => setPrefName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="pref-style">Favourite Ink Style</label>
                    <select
                      id="pref-style"
                      className="select"
                      value={prefStyle}
                      onChange={(e) => setPrefStyle(e.target.value)}
                    >
                      {STYLE_CHOICES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                      {!STYLE_CHOICES.includes(prefStyle) && prefStyle && (
                        <option value={prefStyle}>{prefStyle}</option>
                      )}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="pref-month">Birthday Month</label>
                    <select
                      id="pref-month"
                      className="select"
                      value={prefMonth}
                      onChange={(e) => setPrefMonth(e.target.value)}
                    >
                      {BIRTHDAY_MONTHS.map((m) => (
                        <option key={m || 'none'} value={m}>
                          {m || 'Prefer not to say'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="pref-note">Little Note for Your Passport</label>
                    <input
                      id="pref-note"
                      className="input"
                      value={prefNote}
                      onChange={(e) => setPrefNote(e.target.value)}
                      placeholder="e.g. Love delicate wildflowers, prefers weekday mornings…"
                    />
                  </div>
                  <label
                    htmlFor="pref-email-optin"
                    style={{
                      gridColumn: '1 / -1',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      cursor: 'pointer',
                      fontSize: '0.88rem',
                      color: 'var(--ink-secondary)',
                      lineHeight: 1.45,
                    }}
                  >
                    <input
                      id="pref-email-optin"
                      type="checkbox"
                      checked={prefEmailOptIn}
                      onChange={(e) => setPrefEmailOptIn(e.target.checked)}
                      style={{ marginTop: 2, accentColor: 'var(--rosewood-deep)', width: 16, height: 16, flexShrink: 0 }}
                    />
                    <span>
                      Email me when Helen verifies a tattoo, unlocks a milestone, or updates my Ink Passport
                    </span>
                  </label>
                  <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 12 }}>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={savingProfile}>
                      {savingProfile ? 'Saving…' : 'Save Preferences'}
                    </button>
                    {profileSaved && (
                      <span style={{ fontSize: '0.82rem', color: 'var(--sage)' }}>
                        <Check size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        Saved to your Ink Passport
                      </span>
                    )}
                  </div>
                </form>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Log a Tattoo Modal */}
      {logModalOpen && (
        <div className="overlay-backdrop no-print" onClick={() => setLogModalOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.9rem', fontWeight: 400 }}>
                Log a Tattoo
              </h2>
              <button type="button" className="btn btn-ghost" style={{ padding: 6 }} onClick={() => setLogModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="tiny-muted" style={{ marginTop: 6 }}>
              Self-logged pieces appear right away on your silhouette map and Helen can verify them during your visit.
            </p>

            {logError && (
              <div className="alert alert-error" style={{ marginBottom: 14 }}>
                {logError}
              </div>
            )}

            <form onSubmit={handleLogTattoo} style={{ display: 'flex', flexDirection: 'column', gap: 13, marginTop: 14 }}>
              <div className="field">
                <label htmlFor="log-title">Piece Title</label>
                <input
                  id="log-title"
                  className="input"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Wildflower & Berry Stem"
                />
              </div>
              <div className="field">
                <label htmlFor="log-placement">Placement</label>
                <select
                  id="log-placement"
                  className="select"
                  value={newPlacement}
                  onChange={(e) => setNewPlacement(e.target.value)}
                >
                  {PLACEMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="log-style">Style</label>
                <input
                  id="log-style"
                  className="input"
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="log-date">Date</label>
                <input
                  id="log-date"
                  type="date"
                  className="input"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="log-notes">Notes / Meaning</label>
                <textarea
                  id="log-notes"
                  className="textarea"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Any special meaning or healing notes…"
                />
              </div>
              <div className="field">
                <label>Optional Healed Photo</label>
                <div className="photo-upload-box">
                  <input
                    ref={logFileRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handlePhotoSelect(e.target.files?.[0], 'new')}
                  />
                  {newPhoto ? (
                    <img src={newPhoto} alt="Preview" style={{ width: 48, height: 56, objectFit: 'cover', borderRadius: 6 }} />
                  ) : (
                    <Camera size={20} style={{ color: 'var(--ink-muted)' }} />
                  )}
                  <div style={{ flex: 1 }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => logFileRef.current?.click()}>
                      {newPhoto ? 'Change Photo' : 'Attach Photo'}
                    </button>
                    {newPhoto && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNewPhoto('')}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setLogModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={savingLog}>
                  {savingLog ? 'Saving…' : 'Save to Passport'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Story / Photo Modal */}
      {editingTattoo && (
        <div className="overlay-backdrop no-print" onClick={() => setEditingTattoo(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>
                Update Entry
              </h2>
              <button type="button" className="btn btn-ghost" style={{ padding: 6 }} onClick={() => setEditingTattoo(null)}>
                <X size={18} />
              </button>
            </div>
            <p className="tiny-muted" style={{ marginTop: 4 }}>
              <strong>{editingTattoo.title}</strong> ·{' '}
              {editingTattoo.verifiedByHelen ? 'Helen’s verified badge stays intact.' : 'Edit your notes & photo.'}
            </p>

            {editError && (
              <div className="alert alert-error" style={{ marginBottom: 14 }}>
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 12 }}>
              {!editingTattoo.verifiedByHelen && (
                <div className="field">
                  <label htmlFor="edit-style">Style</label>
                  <input
                    id="edit-style"
                    className="input"
                    value={editStyle}
                    onChange={(e) => setEditStyle(e.target.value)}
                  />
                </div>
              )}
              <div className="field">
                <label htmlFor="edit-notes">Story &amp; Healing Notes</label>
                <textarea
                  id="edit-notes"
                  className="textarea"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Add memories, touch-up notes, or how it healed…"
                />
              </div>
              <div className="field">
                <label>Photo Keepsake</label>
                <div className="photo-upload-box">
                  <input
                    ref={editFileRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handlePhotoSelect(e.target.files?.[0], 'edit')}
                  />
                  {editPhoto && !editRemovePhoto ? (
                    <img src={editPhoto} alt="Preview" style={{ width: 52, height: 62, objectFit: 'cover', borderRadius: 6 }} />
                  ) : (
                    <Camera size={20} style={{ color: 'var(--ink-muted)' }} />
                  )}
                  <div style={{ flex: 1 }}>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => editFileRef.current?.click()}>
                      {editPhoto && !editRemovePhoto ? 'Replace Photo' : 'Attach Photo'}
                    </button>
                    {editPhoto && !editRemovePhoto && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--crimson)' }}
                        onClick={() => setEditRemovePhoto(true)}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setEditingTattoo(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={savingEdit}>
                  {savingEdit ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Save Future Idea Modal */}
      {wishModalOpen && (
        <div className="overlay-backdrop no-print" onClick={() => setWishModalOpen(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="font-serif" style={{ margin: 0, fontSize: '1.85rem', fontWeight: 400 }}>
                Save a Future Idea
              </h2>
              <button type="button" className="btn btn-ghost" style={{ padding: 6 }} onClick={() => setWishModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="tiny-muted" style={{ marginTop: 4 }}>
              Collect inspiration here and send it straight to Helen whenever you’re ready to book.
            </p>
            {wishError && (
              <div className="alert alert-error" style={{ marginBottom: 14 }}>
                {wishError}
              </div>
            )}
            <form onSubmit={handleAddWish} style={{ display: 'flex', flexDirection: 'column', gap: 13, marginTop: 12 }}>
              <div className="field">
                <label htmlFor="wish-title">Idea Title</label>
                <input
                  id="wish-title"
                  className="input"
                  required
                  value={wishTitle}
                  onChange={(e) => setWishTitle(e.target.value)}
                  placeholder="e.g. Delicate Rosemary Sprig"
                />
              </div>
              <div className="field">
                <label htmlFor="wish-placement">Preferred Placement</label>
                <select
                  id="wish-placement"
                  className="select"
                  value={wishPlacement}
                  onChange={(e) => setWishPlacement(e.target.value)}
                >
                  {PLACEMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="wish-style">Style</label>
                <select
                  id="wish-style"
                  className="select"
                  value={wishStyle}
                  onChange={(e) => setWishStyle(e.target.value)}
                >
                  {STYLE_CHOICES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="wish-notes">Details / Size Notes</label>
                <textarea
                  id="wish-notes"
                  className="textarea"
                  value={wishNotes}
                  onChange={(e) => setWishNotes(e.target.value)}
                  placeholder="Approx size, meaning, or season you’d like it done…"
                />
              </div>
              <div className="field">
                <label>Inspiration / Placement Photo</label>
                <div className="photo-upload-box">
                  <input
                    ref={wishCamRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    style={{ display: 'none' }}
                    onChange={(e) => handleWishPhotoPick(e.target.files?.[0])}
                  />
                  <input
                    ref={wishFileRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handleWishPhotoPick(e.target.files?.[0])}
                  />
                  {wishPhoto ? (
                    <img
                      src={wishPhoto}
                      alt="Idea preview"
                      style={{ width: 52, height: 62, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                    />
                  ) : (
                    <Camera size={20} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flex: 1 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => wishCamRef.current?.click()}
                    >
                      <Camera size={12} /> Take Photo
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => wishFileRef.current?.click()}
                    >
                      <ImagePlus size={12} /> Choose Photo
                    </button>
                    {wishPhoto && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--crimson)' }}
                        onClick={() => setWishPhoto('')}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setWishModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={savingWish}>
                  {savingWish ? 'Saving…' : 'Save Idea'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Preview Lightbox */}
      {previewPhoto && (
        <div className="overlay-backdrop no-print" onClick={() => setPreviewPhoto(null)}>
          <div
            className="modal-panel"
            style={{ maxWidth: 520, textAlign: 'center', padding: 18 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <img
              src={previewPhoto.src}
              alt={previewPhoto.title}
              style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 10 }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <span className="font-serif" style={{ fontSize: '1.25rem' }}>
                {previewPhoto.title}
              </span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPreviewPhoto(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
