import { useEffect } from 'react';
import { SITE_URL, metaForPath } from './routes';

/** Keeps the title, description, canonical and robots tags right as visitors move between pages. */
export function useRouteMeta(pathname: string) {
  useEffect(() => {
    const meta = metaForPath(pathname);
    document.title = meta.title;

    const setMeta = (name: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.name = name;
        document.head.appendChild(el);
      }
      el.content = content;
    };
    setMeta('description', meta.description);
    setMeta('robots', meta.noindex ? 'noindex' : 'index, follow, max-image-preview:large');

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (meta.noindex) {
      canonical?.remove();
      return;
    }
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `${SITE_URL}${meta.path}`;
  }, [pathname]);
}
