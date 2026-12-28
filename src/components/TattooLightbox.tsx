import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TattooPiece } from '../types';
import { BotanicalSprig } from './BotanicalMotifs';

interface TattooLightboxProps {
  piece: TattooPiece | null;
  allPieces: TattooPiece[];
  onClose: () => void;
  onSelect: (piece: TattooPiece) => void;
  onEnquire: (piece: TattooPiece) => void;
}

export function TattooLightbox({ piece, allPieces, onClose, onSelect, onEnquire }: TattooLightboxProps) {
  if (!piece) return null;

  const idx = allPieces.findIndex((p) => p.id === piece.id);
  const prev = allPieces[(idx - 1 + allPieces.length) % allPieces.length];
  const next = allPieces[(idx + 1) % allPieces.length];

  return createPortal(
    <div className="overlay-backdrop no-print" onClick={onClose}>
      <div className="lightbox-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="lightbox-media">
          <img src={piece.image} alt={`${piece.title} — ${piece.placementLabel} tattoo by Helen`} />
          <button
            type="button"
            className="btn btn-outline btn-sm"
            aria-label="Previous tattoo"
            onClick={() => onSelect(prev)}
            style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', padding: '10px' }}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            aria-label="Next tattoo"
            onClick={() => onSelect(next)}
            style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', padding: '10px' }}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="lightbox-body">
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="eyebrow">
                {idx + 1} / {allPieces.length} · {piece.placementLabel}
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ padding: 6 }}
                aria-label="Close gallery view"
                onClick={onClose}
              >
                <X size={20} />
              </button>
            </div>

            <h2 className="font-serif" style={{ margin: '14px 0 4px', fontSize: '2.15rem', fontWeight: 400, lineHeight: 1.08 }}>
              {piece.title}
            </h2>
            <p className="piece-style">{piece.style}</p>

            <div style={{ margin: '18px 0' }}>
              <BotanicalSprig width={120} />
            </div>

            <p style={{ color: 'var(--ink-secondary)', lineHeight: 1.7, fontSize: '0.96rem' }}>
              {piece.description}
            </p>
            <p className="tiny-muted" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
              {piece.sessionNote}
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 28 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose();
                onEnquire(piece);
              }}
            >
              Enquire About Similar Piece
            </button>
            <Link to="/vouchers" className="btn btn-outline" onClick={onClose}>
              Gift a Tattoo Voucher
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
