import { Link } from 'react-router-dom';

export function NotFoundPage({ hasBanner }: { hasBanner: boolean }) {
  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      <header className="page-header">
        <h1 className="page-title">Page not found</h1>
        <p className="page-lead">This page doesn’t exist, or it has moved.</p>
        <div className="local-actions">
          <Link to="/" className="btn btn-primary">
            Go to the home page
          </Link>
          <Link to="/gallery" className="btn btn-outline">
            See Helen’s tattoos
          </Link>
        </div>
      </header>
    </div>
  );
}
