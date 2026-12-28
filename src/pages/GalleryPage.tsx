import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Expand, Gift, Search, X } from 'lucide-react';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import type { EnquiryPrefill } from '../components/EnquiryDrawer';
import { TattooLightbox } from '../components/TattooLightbox';
import { ALL_TATTOOS, PLACEMENT_CHAPTERS, STYLE_CATEGORY_LABELS } from '../data/tattoos';
import type { PlacementId, TattooPiece, TattooStyleCategory } from '../types';

interface GalleryPageProps {
  hasBanner: boolean;
  onOpenEnquiry: (prefill?: EnquiryPrefill) => void;
}

const STYLE_KEYS = Object.keys(STYLE_CATEGORY_LABELS) as TattooStyleCategory[];

export function GalleryPage({ hasBanner, onOpenEnquiry }: GalleryPageProps) {
  const [placementFilter, setPlacementFilter] = useState<'all' | PlacementId>('all');
  const [styleFilter, setStyleFilter] = useState<'all' | TattooStyleCategory>('all');
  const [query, setQuery] = useState('');
  const [lightboxPiece, setLightboxPiece] = useState<TattooPiece | null>(null);

  const filteredPieces = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_TATTOOS.filter((piece) => {
      if (placementFilter !== 'all' && piece.placement !== placementFilter) return false;
      if (styleFilter !== 'all' && piece.styleCategory !== styleFilter) return false;
      if (!q) return true;
      return (
        piece.title.toLowerCase().includes(q) ||
        piece.style.toLowerCase().includes(q) ||
        piece.placementLabel.toLowerCase().includes(q) ||
        piece.description.toLowerCase().includes(q)
      );
    });
  }, [placementFilter, styleFilter, query]);

  const hasActiveFilter = placementFilter !== 'all' || styleFilter !== 'all' || Boolean(query.trim());

  function clearFilters() {
    setPlacementFilter('all');
    setStyleFilter('all');
    setQuery('');
  }

  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      <header className="page-header">
        <span className="eyebrow">Tattoos by Helen · Complete Portfolio</span>
        <h1 className="page-title">
          Portfolio Gallery
          <span className="page-script">every story inked</span>
        </h1>
        <div style={{ margin: '12px 0' }}>
          <BotanicalSprig width={150} />
        </div>
        <p className="page-lead">
          Explore {ALL_TATTOOS.length} bespoke fine-line, botanical, memorial, ornamental, and playful pieces
          tattooed by Helen in Reading, Berkshire. Filter by placement or style and tap any photo to inspect up close.
        </p>
      </header>

      {/* Filter Bar */}
      <section className="paper-card gallery-filter-bar" aria-label="Filter portfolio">
        <div className="gallery-filter-top">
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 13,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="input"
              style={{ paddingLeft: 38 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search motif, style, or placement…"
              aria-label="Search portfolio pieces"
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="tiny-muted" style={{ fontSize: '0.8rem' }}>
              Showing <strong>{filteredPieces.length}</strong> of {ALL_TATTOOS.length} pieces
            </span>
            {hasActiveFilter && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                <X size={13} /> Clear filters
              </button>
            )}
          </div>
        </div>

        <div className="gallery-filter-group">
          <span className="chapter-stat-label" style={{ marginRight: 4 }}>Placement</span>
          <div className="gallery-pill-row">
            <button
              type="button"
              className={`passport-filter-pill ${placementFilter === 'all' ? 'active' : ''}`}
              onClick={() => setPlacementFilter('all')}
            >
              All Placements ({ALL_TATTOOS.length})
            </button>
            {PLACEMENT_CHAPTERS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={`passport-filter-pill ${placementFilter === ch.id ? 'active' : ''}`}
                onClick={() => setPlacementFilter(ch.id)}
              >
                {ch.compassLabel} ({ch.pieces.length})
              </button>
            ))}
          </div>
        </div>

        <div className="gallery-filter-group">
          <span className="chapter-stat-label" style={{ marginRight: 4 }}>Style</span>
          <div className="gallery-pill-row">
            <button
              type="button"
              className={`passport-filter-pill ${styleFilter === 'all' ? 'active' : ''}`}
              onClick={() => setStyleFilter('all')}
            >
              All Styles
            </button>
            {STYLE_KEYS.map((key) => {
              const count = ALL_TATTOOS.filter((p) => p.styleCategory === key).length;
              return (
                <button
                  key={key}
                  type="button"
                  className={`passport-filter-pill ${styleFilter === key ? 'active' : ''}`}
                  onClick={() => setStyleFilter(key)}
                >
                  {STYLE_CATEGORY_LABELS[key]} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Gallery Grid */}
      {filteredPieces.length === 0 ? (
        <div className="paper-card" style={{ padding: 42, textAlign: 'center' }}>
          <h2 className="font-serif" style={{ margin: 0, fontSize: '1.9rem', fontWeight: 400 }}>
            No matching pieces found
          </h2>
          <p className="muted" style={{ margin: '8px auto 18px', maxWidth: 420 }}>
            Try another keyword or clear your filters to browse all {ALL_TATTOOS.length} works in Helen’s portfolio.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={clearFilters}>
            Show All {ALL_TATTOOS.length} Pieces
          </button>
        </div>
      ) : (
        <div className="gallery-grid">
          {filteredPieces.map((piece) => (
            <article key={piece.id} className="paper-card gallery-card">
              <div
                className="gallery-card-media"
                role="button"
                tabIndex={0}
                aria-label={`Inspect ${piece.title}`}
                onClick={() => setLightboxPiece(piece)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLightboxPiece(piece);
                  }
                }}
              >
                <img
                  src={piece.image}
                  alt={`${piece.title} — ${piece.placementLabel} tattoo by Helen`}
                  loading="lazy"
                />
                <span className="piece-zoom-pill">
                  <Expand size={11} /> Inspect
                </span>
              </div>

              <div className="gallery-card-body">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge badge-neutral">{piece.placementLabel}</span>
                </div>
                <h2 className="gallery-card-title">{piece.title}</h2>
                <p className="piece-style" style={{ margin: 0 }}>{piece.style}</p>
                <div className="gallery-card-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ flex: 1 }}
                    onClick={() =>
                      onOpenEnquiry({
                        placement: piece.placement,
                        referencePiece: piece.title,
                      })
                    }
                  >
                    Enquire
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setLightboxPiece(piece)}
                  >
                    Details
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* CTA Strip */}
      <section className="paper-card" style={{ padding: '28px 24px', textAlign: 'center', marginTop: 34 }}>
        <h2 className="font-serif" style={{ margin: 0, fontSize: '1.9rem', fontWeight: 400 }}>
          Inspired by a piece you’ve seen?
        </h2>
        <p className="muted" style={{ margin: '8px auto 18px', maxWidth: 460, fontSize: '0.92rem' }}>
          Send Helen your placement idea and reference photo, or return to the 3D sculpture to inspect every placement
          marker in the round.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
          <button type="button" className="btn btn-primary" onClick={() => onOpenEnquiry()}>
            Send Custom Enquiry
          </button>
          <Link to="/vouchers" className="btn btn-outline">
            <Gift size={14} /> Order a Gift Voucher
          </Link>
          <Link to="/" className="btn btn-ghost">
            Explore 3D Figure
          </Link>
        </div>
      </section>

      <TattooLightbox
        piece={lightboxPiece}
        allPieces={filteredPieces}
        onClose={() => setLightboxPiece(null)}
        onSelect={(p) => setLightboxPiece(p)}
        onEnquire={(p) =>
          onOpenEnquiry({
            placement: p.placement,
            referencePiece: p.title,
          })
        }
      />
    </div>
  );
}
