import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImagePlus, X } from 'lucide-react';
import { PLACEMENT_OPTIONS } from '../data/tattoos';
import { compressImageFile } from '../utils/compressImage';
import { BotanicalSprig } from './BotanicalMotifs';

export interface EnquiryPrefill {
  name?: string;
  email?: string;
  placement?: string;
  referencePiece?: string;
  idea?: string;
  photoDataUrl?: string;
}

interface EnquiryDrawerProps {
  open: boolean;
  prefill: EnquiryPrefill;
  onClose: () => void;
}

export function EnquiryDrawer({ open, prefill, onClose }: EnquiryDrawerProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [placement, setPlacement] = useState('forearm-botanical');
  const [referencePiece, setReferencePiece] = useState('');
  const [idea, setIdea] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [preferredTiming, setPreferredTiming] = useState('Next 4–6 weeks');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const camInputRef = useRef<HTMLInputElement>(null);
  const libInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      if (prefill.name !== undefined) setName(prefill.name);
      if (prefill.email !== undefined) setEmail(prefill.email);
      setPlacement(prefill.placement || 'forearm-botanical');
      setReferencePiece(prefill.referencePiece || '');
      if (prefill.idea !== undefined) setIdea(prefill.idea);
      setPhotoDataUrl(prefill.photoDataUrl || '');
      setSent(false);
      setError('');
    }
  }, [
    open,
    prefill.name,
    prefill.email,
    prefill.placement,
    prefill.referencePiece,
    prefill.idea,
    prefill.photoDataUrl,
  ]);

  if (!open) return null;

  async function handlePhotoPick(file: File | undefined) {
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      setPhotoDataUrl(compressed);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach photo.');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          placement,
          referencePiece,
          idea,
          preferredTiming,
          photoDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not send enquiry.');
      } else {
        setSent(true);
        setName('');
        setEmail('');
        setIdea('');
        setPhotoDataUrl('');
      }
    } catch {
      setError('Unable to reach studio server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="drawer-backdrop no-print" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <span className="eyebrow">Personal Consultation</span>
            <h2 className="font-serif" style={{ margin: '4px 0 0', fontSize: '2rem', fontWeight: 400 }}>
              Enquire with Helen
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ padding: 8 }}
            aria-label="Close enquiry drawer"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ margin: '14px 0 22px' }}>
          <BotanicalSprig width={120} />
        </div>

        {sent ? (
          <div style={{ textAlign: 'center', padding: '28px 8px' }}>
            <CheckCircle2 size={38} color="#6E7F6B" style={{ margin: '0 auto 14px' }} />
            <h3 className="font-serif" style={{ fontSize: '1.8rem', fontWeight: 400, margin: 0 }}>
              Thank you — received ♡
            </h3>
            <p className="muted" style={{ lineHeight: 1.65, fontSize: '0.94rem', marginTop: 10 }}>
              Your idea{photoDataUrl ? ' and photo' : ''} has been saved safely to Helen’s Studio Desk. She’ll reply
              personally as soon as she’s free between appointments.
            </p>
            <button type="button" className="btn btn-primary" style={{ marginTop: 22 }} onClick={onClose}>
              Return to Gallery
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
            {error && <div className="alert alert-error">{error}</div>}

            <div className="field">
              <label htmlFor="enq-name">Your Name</label>
              <input
                id="enq-name"
                className="input"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sophie Bennett"
              />
            </div>

            <div className="field">
              <label htmlFor="enq-email">Email Address</label>
              <input
                id="enq-email"
                type="email"
                className="input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div className="field">
              <label htmlFor="enq-placement">Placement</label>
              <select
                id="enq-placement"
                className="select"
                value={placement}
                onChange={(e) => setPlacement(e.target.value)}
              >
                {PLACEMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {referencePiece && (
              <div className="field">
                <label htmlFor="enq-ref">Inspired by Piece</label>
                <input
                  id="enq-ref"
                  className="input"
                  value={referencePiece}
                  onChange={(e) => setReferencePiece(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="enq-timing">Preferred Timing</label>
              <input
                id="enq-timing"
                className="input"
                value={preferredTiming}
                onChange={(e) => setPreferredTiming(e.target.value)}
                placeholder="Weekday mornings, flexible, etc."
              />
            </div>

            <div className="field">
              <label htmlFor="enq-idea">Tell Helen About Your Idea</label>
              <textarea
                id="enq-idea"
                className="textarea"
                required
                minLength={8}
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                placeholder="Rough size in cm, favourite florals/names/meaning, and any notes..."
              />
            </div>

            <div className="field">
              <label>Reference / Placement Photo (optional)</label>
              <div className="photo-upload-box">
                <input
                  ref={camInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={(e) => handlePhotoPick(e.target.files?.[0])}
                />
                <input
                  ref={libInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handlePhotoPick(e.target.files?.[0])}
                />
                {photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt="Reference preview"
                    style={{ width: 54, height: 64, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                  />
                ) : (
                  <Camera size={20} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flex: 1 }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => camInputRef.current?.click()}
                  >
                    <Camera size={12} /> Take Photo
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => libInputRef.current?.click()}
                  >
                    <ImagePlus size={12} /> Choose Photo
                  </button>
                  {photoDataUrl && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--crimson)' }}
                      onClick={() => setPhotoDataUrl('')}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: 4 }}>
              {submitting ? 'Sending enquiry…' : 'Send Placement Enquiry'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
