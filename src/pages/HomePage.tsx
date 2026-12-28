import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Expand, Gift, Images, Orbit, ScrollText } from 'lucide-react';
import { ALL_TATTOOS, PLACEMENT_CHAPTERS, PLACEMENT_LABEL_MAP } from '../data/tattoos';
import type { PlacementId, TattooPiece } from '../types';
import type { SeasonId } from '../data/seasons';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import { TattooJourneyCanvas } from '../components/TattooJourneyCanvas';
import { TattooLightbox } from '../components/TattooLightbox';
import { FINE_LINE_PATH, WOMEN_PATH } from '../seo/routes';
import type { ExploreViewPreset } from '../three/GalleryScene';
import type { EnquiryPrefill } from '../components/EnquiryDrawer';

interface HomePageProps {
  onOpenEnquiry: (prefill?: EnquiryPrefill) => void;
  season: SeasonId;
}

export function HomePage({ onOpenEnquiry, season }: HomePageProps) {
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeChapter, setActiveChapter] = useState<PlacementId | null>(null);
  const [freeExplore, setFreeExplore] = useState(false);
  const [explorePreset, setExplorePreset] = useState<ExploreViewPreset>('full');
  const [hoveredPin, setHoveredPin] = useState<PlacementId | null>(null);
  const [selectedPieceIdx, setSelectedPieceIdx] = useState<Record<string, number>>({});
  const [lightboxPiece, setLightboxPiece] = useState<TattooPiece | null>(null);

  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    let ticking = false;

    const updateScroll = () => {
      const scrollTop = window.scrollY;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const p = Math.min(1, Math.max(0, scrollTop / maxScroll));
      setScrollProgress(p);

      // Determine active chapter based on viewport center
      const midY = window.innerHeight * 0.5;
      let found: PlacementId | null = null;
      for (const ch of PLACEMENT_CHAPTERS) {
        const el = sectionRefs.current[ch.id];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= midY && rect.bottom >= midY) {
          found = ch.id;
          break;
        }
      }
      setActiveChapter(found);
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateScroll);
      }
    };

    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScroll);
    };
  }, []);

  const scrollToSection = (id: string) => {
    if (freeExplore) setFreeExplore(false);
    const el = sectionRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (id === 'hero') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePinSelect = (id: PlacementId) => {
    if (freeExplore) {
      setActiveChapter(id);
      setFreeExplore(false);
    }
    setTimeout(() => {
      scrollToSection(id);
    }, 60);
  };

  const compassStops: { id: string; label: string; isActive: boolean }[] = [
    { id: 'hero', label: 'Welcome', isActive: scrollProgress < 0.08 && !activeChapter },
    ...PLACEMENT_CHAPTERS.map((ch) => ({
      id: ch.id,
      label: ch.compassLabel,
      isActive: activeChapter === ch.id,
    })),
    { id: 'finale', label: 'Studio', isActive: scrollProgress > 0.92 },
  ];

  return (
    <div className="journey-page">
      <TattooJourneyCanvas
        progress={scrollProgress}
        activeChapter={activeChapter}
        freeExplore={freeExplore}
        explorePreset={explorePreset}
        season={season}
        onSelectPlacement={handlePinSelect}
        onHoverPlacement={setHoveredPin}
      />

      {/* Bottom-Left Controls: Explore 360° (Seasonal theme is studio-controlled by Helen in Studio Desk) */}
      <div className="journey-controls-bar no-print">
        <button
          type="button"
          className={`journey-explore-toggle ${freeExplore ? 'active' : ''}`}
          onClick={() => {
            setFreeExplore((v) => {
              const next = !v;
              setExplorePreset('full');
              return next;
            });
          }}
        >
          {freeExplore ? <ScrollText size={14} /> : <Orbit size={14} />}
          {freeExplore ? 'Resume Scroll Journey' : 'Explore 360°'}
        </button>
      </div>

      {freeExplore && (
        <>
          <div className="explore-hint no-print">
            Drag to orbit · Scroll to zoom · Hold Shift+drag to pan · Tap any pin
          </div>
          <div className="explore-presets no-print" role="group" aria-label="Sculpture camera views">
            {(
              [
                { id: 'full', label: 'Full Figure' },
                { id: 'bust', label: 'Upper Bust' },
                { id: 'face', label: 'Face & Portrait' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`explore-preset-pill ${explorePreset === preset.id ? 'active' : ''}`}
                aria-pressed={explorePreset === preset.id}
                onClick={() => setExplorePreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </>
      )}

      {hoveredPin && (
        <div className="pin-tooltip no-print">{PLACEMENT_LABEL_MAP[hoveredPin]}</div>
      )}

      {/* Right-Edge Placement Compass */}
      <aside
        className={`placement-compass no-print ${freeExplore ? 'dimmed' : ''}`}
        aria-label="Scroll journey chapters"
      >
        <div className="compass-rail" />
        <div
          className="compass-rail-fill"
          style={{ height: `calc(${Math.round(scrollProgress * 100)}% - 12px)` }}
        />
        {compassStops.map((stop) => (
          <button
            key={stop.id}
            type="button"
            className={`compass-item ${stop.isActive ? 'active' : ''}`}
            onClick={() => scrollToSection(stop.id)}
          >
            <span className="compass-label">{stop.label}</span>
            <span className="compass-dot" />
          </button>
        ))}
      </aside>

      {/* Scroll Journey Content Track */}
      <main className={`journey-track ${freeExplore ? 'hidden-for-explore' : ''}`}>
        {/* HERO */}
        <section
          ref={(el) => {
            sectionRefs.current.hero = el;
          }}
          className="hero-section"
        >
          <div className="hero-panel">
            <div>
              <span className="eyebrow">Fine Line &amp; Botanical Tattoos · Reading, Berkshire</span>
              <h1 className="hero-title">
                Tattoos
                <span className="hero-script">by Helen</span>
              </h1>
              <div style={{ margin: '10px 0 6px', display: 'inline-flex' }}>
                <BotanicalSprig width={144} />
              </div>
              <p className="hero-subtitle">
                Helen creates delicate, one-of-a-kind tattoos in one-to-one appointments in Reading.{' '}
                Scroll slowly to turn the studio figure and explore each placement marker — from delicate wrist script
                to ornamental spine dotwork.
              </p>
            </div>

            <div className="hero-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => scrollToSection('spine')}
              >
                Begin the Journey
              </button>
              <Link to="/vouchers" className="btn btn-outline">
                <Gift size={14} /> Gift a Voucher
              </Link>
            </div>

            <Link
              to="/gallery"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                marginTop: 12,
                fontSize: '0.78rem',
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: 'var(--rosewood-deep)',
                textDecoration: 'none',
                borderBottom: '1px solid rgba(133, 110, 103, 0.35)',
                paddingBottom: 2,
              }}
            >
              <Images size={13} /> Browse All {ALL_TATTOOS.length} Works
            </Link>

            <button
              type="button"
              className="scroll-cue"
              onClick={() => scrollToSection('spine')}
              aria-label="Scroll to first placement"
            >
              <span>Scroll to rotate</span>
              <span className="scroll-cue-line" />
            </button>
          </div>
        </section>

        {/* 6 ANATOMICAL CHAPTERS */}
        {PLACEMENT_CHAPTERS.map((chapter) => {
          const activeIdx = selectedPieceIdx[chapter.id] || 0;
          const piece = chapter.pieces[activeIdx] || chapter.pieces[0];
          const isActive = activeChapter === chapter.id;

          return (
            <section
              key={chapter.id}
              id={`placement-${chapter.id}`}
              ref={(el) => {
                sectionRefs.current[chapter.id] = el;
              }}
              className="chapter-section"
            >
              <article className={`paper-card chapter-card ${isActive ? 'is-active' : ''}`}>
                <div className="eyebrow">{chapter.eyebrow}</div>
                <h2 className="chapter-heading">
                  {chapter.title}
                  <span className="chapter-script">{chapter.scriptSubtitle}</span>
                </h2>
                <p className="chapter-summary">{chapter.summary}</p>

                <div
                  className="piece-frame"
                  onClick={() => setLightboxPiece(piece)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setLightboxPiece(piece);
                  }}
                >
                  <img
                    src={piece.image}
                    alt={`${piece.title} — ${chapter.title} tattoo by Helen`}
                    loading="lazy"
                  />
                  <span className="piece-zoom-pill">
                    <Expand size={11} /> Inspect piece
                  </span>
                </div>

                {chapter.pieces.length > 1 && (
                  <div style={{ marginTop: 12 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 8,
                        gap: 8,
                      }}
                    >
                      <span className="tiny-muted" style={{ fontSize: '0.72rem', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                        Piece {activeIdx + 1} of {chapter.pieces.length}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: '4px 8px', minHeight: 28 }}
                          aria-label={`Previous piece in ${chapter.title}`}
                          onClick={() =>
                            setSelectedPieceIdx((prev) => ({
                              ...prev,
                              [chapter.id]: (activeIdx - 1 + chapter.pieces.length) % chapter.pieces.length,
                            }))
                          }
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ padding: '4px 8px', minHeight: 28 }}
                          aria-label={`Next piece in ${chapter.title}`}
                          onClick={() =>
                            setSelectedPieceIdx((prev) => ({
                              ...prev,
                              [chapter.id]: (activeIdx + 1) % chapter.pieces.length,
                            }))
                          }
                        >
                          <ChevronRight size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="piece-switcher" role="tablist" aria-label={`Pieces on ${chapter.title}`}>
                      {chapter.pieces.map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={idx === activeIdx}
                          className={`piece-thumb-btn ${idx === activeIdx ? 'active' : ''}`}
                          onClick={() =>
                            setSelectedPieceIdx((prev) => ({ ...prev, [chapter.id]: idx }))
                          }
                        >
                          <img src={item.image} alt="" />
                          <span>{item.title.length > 22 ? `${item.title.slice(0, 20)}…` : item.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="piece-meta-row">
                  <div>
                    <h3 className="piece-title">{piece.title}</h3>
                    <p className="piece-style">{piece.style}</p>
                  </div>
                </div>
                <p className="piece-desc">{piece.description}</p>

                <div className="chapter-stats">
                  <div>
                    <div className="chapter-stat-label">Comfort</div>
                    <div className="chapter-stat-value">{chapter.comfortNote}</div>
                  </div>
                  <div>
                    <div className="chapter-stat-label">Typical Healing</div>
                    <div className="chapter-stat-value">{chapter.healingWindow}</div>
                  </div>
                </div>

                <div className="chapter-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      onOpenEnquiry({
                        placement: chapter.id,
                        referencePiece: piece.title,
                      })
                    }
                  >
                    Enquire for This Placement
                  </button>
                  <Link to="/vouchers" className="btn btn-outline btn-sm">
                    Gift a Voucher
                  </Link>
                </div>
              </article>
            </section>
          );
        })}

        {/* FINALE */}
        <section
          ref={(el) => {
            sectionRefs.current.finale = el;
          }}
          className="finale-section"
        >
          <div className="paper-card finale-card">
            <span className="eyebrow">Thoughtful Art · Lasting Keepsakes</span>
            <h2 className="font-serif" style={{ fontSize: 'clamp(2.2rem, 4vw, 3.2rem)', fontWeight: 300, margin: '10px 0 0', lineHeight: 1.02 }}>
              Ready for your next piece
              <span className="font-script" style={{ display: 'block', fontSize: 'clamp(2.5rem, 4.4vw, 3.5rem)', marginTop: -6 }}>
                with Helen?
              </span>
            </h2>
            <div style={{ margin: '16px 0' }}>
              <BotanicalSprig width={150} />
            </div>
            <p className="muted" style={{ maxWidth: 460, margin: '0 auto 24px', lineHeight: 1.7, fontSize: '0.95rem' }}>
              See more of Helen’s{' '}
              <Link to={FINE_LINE_PATH} className="footer-legal-link">
                fine line tattoos in Reading
              </Link>{' '}
              or browse{' '}
              <Link to={WOMEN_PATH} className="footer-legal-link">
                tattoo ideas for women
              </Link>
              . You can also treat someone special with a printable single-use gift voucher, track every piece in your personal Ink
              Passport, or send Helen your placement idea for a calm one-to-one studio appointment. ♡
            </p>
            <div className="hero-actions">
              <Link to="/vouchers" className="btn btn-primary">
                <Gift size={14} /> Order a Gift Voucher
              </Link>
              <Link to="/gallery" className="btn btn-outline">
                <Images size={14} /> Browse All {ALL_TATTOOS.length} Works
              </Link>
              <Link to="/passport" className="btn btn-outline">
                Open Ink Passport
              </Link>
              <button type="button" className="btn btn-ghost" onClick={() => onOpenEnquiry()}>
                Enquire Now
              </button>
            </div>
          </div>
        </section>
      </main>

      <TattooLightbox
        piece={lightboxPiece}
        allPieces={ALL_TATTOOS}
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
