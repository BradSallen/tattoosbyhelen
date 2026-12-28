import { Link } from 'react-router-dom';
import { BotanicalSprig } from '../components/BotanicalMotifs';
import type { EnquiryPrefill } from '../components/EnquiryDrawer';
import type { LocalPageContent } from '../data/localPages';
import { ALL_TATTOOS } from '../data/tattoos';

interface LocalPageProps {
  content: LocalPageContent;
  hasBanner: boolean;
  onOpenEnquiry: (prefill?: EnquiryPrefill) => void;
}

export function LocalPage({ content, hasBanner, onOpenEnquiry }: LocalPageProps) {
  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      <header className="page-header">
        <span className="eyebrow">Tattoos by Helen · Reading, Berkshire</span>
        <h1 className="page-title">{content.heading}</h1>
        <div style={{ margin: '12px 0' }}>
          <BotanicalSprig width={150} />
        </div>
        <p className="page-lead">{content.intro}</p>
        <div className="local-actions">
          <button type="button" className="btn btn-primary" onClick={() => onOpenEnquiry()}>
            Send Helen your idea
          </button>
          <Link to="/gallery" className="btn btn-outline">
            See all {ALL_TATTOOS.length} tattoos
          </Link>
        </div>
      </header>

      {content.sections.map((section) => (
        <section key={section.heading} className="local-section">
          <div className="paper-card local-copy">
            <h2 className="font-serif legal-heading">{section.heading}</h2>
            {section.paragraphs.map((text) => (
              <p key={text} className="local-text">
                {text}
              </p>
            ))}
          </div>
          {section.pieceIds && (
            <div className="gallery-grid local-grid">
              {section.pieceIds.map((id) => {
                const piece = ALL_TATTOOS.find((p) => p.id === id);
                if (!piece) throw new Error(`Unknown tattoo: ${id}`);
                return (
                  <article key={id} className="paper-card gallery-card">
                    <div className="gallery-card-media" style={{ cursor: 'default' }}>
                      <img
                        src={piece.image}
                        alt={`${piece.title}, ${piece.style} tattoo by Helen`}
                        loading="lazy"
                      />
                    </div>
                    <div className="gallery-card-body">
                      <h3 className="gallery-card-title">{piece.title}</h3>
                      <p className="piece-style" style={{ margin: 0 }}>
                        {piece.placementLabel}
                      </p>
                      <p className="local-card-text">{piece.description}</p>
                      <p className="tiny-muted" style={{ margin: 0 }}>
                        {piece.sessionNote}
                      </p>
                      <div className="gallery-card-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() =>
                            onOpenEnquiry({ placement: piece.placement, referencePiece: piece.title })
                          }
                        >
                          Enquire about similar
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ))}

      <section className="paper-card local-copy">
        <h2 className="font-serif legal-heading">Common questions</h2>
        {content.questions.map((item) => (
          <div key={item.question} className="local-question">
            <h3 className="legal-clause-title">{item.question}</h3>
            <p className="local-text">{item.answer}</p>
          </div>
        ))}
        <p className="local-text">
          <Link to={content.related.to} className="footer-legal-link">
            {content.related.label}
          </Link>
        </p>
      </section>
    </div>
  );
}
