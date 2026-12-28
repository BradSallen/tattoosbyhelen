import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppShell } from './App';
import { ALL_TATTOOS } from './data/tattoos';
import { renderHead } from './seo/head';
import { NOT_FOUND_META, PRIVATE_ROUTES, PUBLIC_ROUTES, SITE_URL, type RouteMeta } from './seo/routes';

const fileFor = (path: string) => (path === '/' ? 'index.html' : `${path.slice(1)}.html`);

const renderBody = (path: string) =>
  renderToString(
    <StaticRouter location={path}>
      <AppShell />
    </StaticRouter>,
  );

function sitemap(): string {
  const images: Record<string, string[]> = { '/gallery': ALL_TATTOOS.map((p) => p.image) };
  const urls = PUBLIC_ROUTES.map((r) => {
    const imgs = (images[r.path] ?? [])
      .map((src) => `\n    <image:image><image:loc>${SITE_URL}${src}</image:loc></image:image>`)
      .join('');
    return `  <url>\n    <loc>${SITE_URL}${r.path}</loc>${imgs}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Turns the built index.html into one finished HTML file per page, plus the sitemap. */
export function renderSite(template: string): Record<string, string> {
  const page = (meta: RouteMeta, body: string) =>
    template
      .replace(/<!--seo-start-->[\s\S]*?<!--seo-end-->/, () => renderHead(meta))
      .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);

  const files: Record<string, string> = { 'sitemap.xml': sitemap() };
  for (const meta of PUBLIC_ROUTES) files[fileFor(meta.path)] = page(meta, renderBody(meta.path));
  // Private pages depend on who is signed in, so they stay an empty shell the app fills in.
  for (const meta of PRIVATE_ROUTES) files[fileFor(meta.path)] = page(meta, '');
  files['404.html'] = page(NOT_FOUND_META, renderBody('/404'));
  return files;
}
