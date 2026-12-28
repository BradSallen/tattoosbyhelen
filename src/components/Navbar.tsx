import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';

interface NavbarProps {
  hasBanner: boolean;
  onOpenEnquiry: () => void;
}

export function Navbar({ hasBanner, onOpenEnquiry }: NavbarProps) {
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { label: 'The Journey', to: '/' },
    { label: 'Portfolio', to: '/gallery' },
    { label: 'Gift Vouchers', to: '/vouchers' },
    { label: 'Ink Passport', to: '/passport' },
    { label: 'Studio Desk', to: '/studio', subtle: true },
  ];

  return (
    <>
      <header className={`site-nav no-print ${hasBanner ? 'with-banner' : ''}`}>
        <Link to="/" className="brand-mark" aria-label="Tattoos by Helen home">
          <span className="brand-mark-main">Tattoos</span>
          <span className="brand-mark-script">by Helen</span>
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive =
              item.to === '/' ? pathname === '/' : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={(e) => e.currentTarget.blur()}
                className={`nav-link ${item.subtle ? 'nav-link-subtle' : ''} ${isActive ? 'active' : ''}`}
              >
                {item.label}
              </Link>
            );
          })}
          <button type="button" className="btn btn-outline btn-sm" onClick={onOpenEnquiry}>
            Enquire
          </button>
        </nav>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((v) => !v)}
        >
          {mobileOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </header>

      {mobileOpen && (
        <div className="mobile-drawer no-print">
          <button
            type="button"
            className="mobile-menu-btn"
            style={{ position: 'absolute', top: 22, right: 22 }}
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
          <div className="brand-mark" style={{ marginBottom: 12 }}>
            <span className="brand-mark-main">Tattoos</span>
            <span className="brand-mark-script">by Helen</span>
          </div>
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="font-serif"
              style={{ fontSize: '1.8rem' }}
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </Link>
          ))}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setMobileOpen(false);
              onOpenEnquiry();
            }}
          >
            Book / Enquire
          </button>
        </div>
      )}
    </>
  );
}
