import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { EnquiryDrawer, type EnquiryPrefill } from './components/EnquiryDrawer';
import { Navbar } from './components/Navbar';
import { SeasonalBackdrop } from './components/SeasonalBackdrop';
import { SeasonalEffectsCanvas } from './components/SeasonalEffectsCanvas';
import type { SeasonId } from './data/seasons';
import { GalleryPage } from './pages/GalleryPage';
import { HomePage } from './pages/HomePage';
import { LocalPage } from './pages/LocalPage';
import { LOCAL_PAGES } from './data/localPages';
import { NotFoundPage } from './pages/NotFoundPage';
import { FINE_LINE_PATH, WOMEN_PATH } from './seo/routes';
import { useRouteMeta } from './seo/useRouteMeta';
import { LegalPage } from './pages/LegalPage';
import { PassportPage } from './pages/PassportPage';
import { StudioDeskPage } from './pages/StudioDeskPage';
import { VoucherPrintPage } from './pages/VoucherPrintPage';
import { VouchersPage } from './pages/VouchersPage';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const targetId = hash.slice(1);
      requestAnimationFrame(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    } else {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash]);
  return null;
}

export function AppShell() {
  useRouteMeta(useLocation().pathname);
  const [awayEnabled, setAwayEnabled] = useState(false);
  const [awayMessage, setAwayMessage] = useState('');
  const [studioSeason, setStudioSeason] = useState<SeasonId>('winter');

  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enquiryPrefill, setEnquiryPrefill] = useState<EnquiryPrefill>({});

  const fetchStudioStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/studio/status');
      if (!res.ok) return;
      const data = await res.json();
      setAwayEnabled(Boolean(data.awayBannerEnabled));
      setAwayMessage(data.awayBannerMessage || '');
      if (data.activeSeason) {
        setStudioSeason(data.activeSeason as SeasonId);
      }
    } catch {
      // ignore initial offline race
    }
  }, []);

  useEffect(() => {
    fetchStudioStatus();
  }, [fetchStudioStatus]);

  const activeSeason: SeasonId = studioSeason;

  useEffect(() => {
    document.documentElement.setAttribute('data-season', activeSeason);
  }, [activeSeason]);

  const openEnquiry = (prefill: EnquiryPrefill = {}) => {
    setEnquiryPrefill(prefill);
    setEnquiryOpen(true);
  };

  const showBanner = awayEnabled && Boolean(awayMessage.trim());

  return (
    <>
      <ScrollToTop />
      <SeasonalBackdrop season={activeSeason} />
      <SeasonalEffectsCanvas season={activeSeason} />

      {showBanner && (
        <div className="away-banner no-print" role="status">
          <span className="away-banner-dot" />
          <span>{awayMessage}</span>
        </div>
      )}

      <Navbar hasBanner={showBanner} onOpenEnquiry={() => openEnquiry()} />

      <Routes>
        <Route
          path="/"
          element={
            <HomePage
              onOpenEnquiry={openEnquiry}
              season={activeSeason}
            />
          }
        />
        <Route
          path="/gallery"
          element={<GalleryPage hasBanner={showBanner} onOpenEnquiry={openEnquiry} />}
        />
        <Route
          path="/vouchers"
          element={<VouchersPage hasBanner={showBanner} />}
        />
        <Route path="/voucher/:code" element={<VoucherPrintPage hasBanner={showBanner} />} />
        <Route
          path="/passport"
          element={
            <PassportPage
              hasBanner={showBanner}
              season={activeSeason}
              onOpenEnquiry={openEnquiry}
            />
          }
        />
        {LOCAL_PAGES.map((content) => (
          <Route
            key={content.path}
            path={content.path}
            element={<LocalPage content={content} hasBanner={showBanner} onOpenEnquiry={openEnquiry} />}
          />
        ))}
        <Route path="*" element={<NotFoundPage hasBanner={showBanner} />} />
        <Route path="/legal" element={<LegalPage hasBanner={showBanner} />} />
        <Route
          path="/studio"
          element={
            <StudioDeskPage
              hasBanner={showBanner}
              onSettingsUpdated={fetchStudioStatus}
            />
          }
        />
      </Routes>

      <footer className="site-footer no-print">
        <span className="font-serif" style={{ fontSize: '1.1rem', color: 'var(--ink-primary)' }}>
          Tattoos
        </span>{' '}
        <span className="font-script" style={{ fontSize: '1.4rem', color: 'var(--rosewood)' }}>
          by Helen
        </span>
        <span style={{ margin: '0 10px', opacity: 0.45 }}>·</span>
        <span>Fine Line &amp; Botanical Tattoos in Reading, Berkshire ♡</span>
        <span style={{ margin: '0 10px', opacity: 0.45 }}>·</span>
        <Link to={FINE_LINE_PATH} className="footer-legal-link">
          Fine Line Tattoos
        </Link>
        <span style={{ margin: '0 8px', opacity: 0.35 }}>|</span>
        <Link to={WOMEN_PATH} className="footer-legal-link">
          Tattoos for Women
        </Link>
        <span style={{ margin: '0 8px', opacity: 0.35 }}>|</span>
        <Link to="/legal#vouchers" className="footer-legal-link">
          Voucher Terms
        </Link>
        <span style={{ margin: '0 8px', opacity: 0.35 }}>|</span>
        <Link to="/legal" className="footer-legal-link">
          Legal &amp; Privacy
        </Link>
      </footer>

      <EnquiryDrawer
        open={enquiryOpen}
        prefill={enquiryPrefill}
        onClose={() => setEnquiryOpen(false)}
      />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
