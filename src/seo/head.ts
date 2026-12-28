import { ALL_TATTOOS } from '../data/tattoos';
import { FINE_LINE_PATH, NEARBY_TOWNS, SITE_URL, WOMEN_PATH, type RouteMeta } from './routes';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const absolute = (path: string) => `${SITE_URL}${path}`;

/**
 * schema.org data describing the business. Only facts already shown on the
 * site belong here. When Helen confirms them, add streetAddress/postalCode,
 * telephone, openingHoursSpecification and sameAs (Instagram, Facebook,
 * Google Business Profile), matching those listings exactly.
 */
function businessData() {
  return {
    '@type': 'TattooParlor',
    '@id': `${SITE_URL}/#business`,
    name: 'Tattoos by Helen',
    url: `${SITE_URL}/`,
    description:
      'Fine line, botanical, script and keepsake tattoos by Helen, a female tattoo artist in Reading, Berkshire.',
    image: absolute('/tattoos/forearm-bouquet.jpg'),
    logo: absolute('/icons/icon-512.png'),
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Reading',
      addressRegion: 'Berkshire',
      addressCountry: 'GB',
    },
    areaServed: ['Reading', ...NEARBY_TOWNS].map((name) => ({ '@type': 'Place', name })),
    founder: { '@type': 'Person', name: 'Helen', jobTitle: 'Tattoo artist' },
    makesOffer: [
      ['Fine line tattoos', FINE_LINE_PATH],
      ['Tattoos for women', WOMEN_PATH],
      ['Tattoo gift vouchers', '/vouchers'],
    ].map(([name, path]) => ({
      '@type': 'Offer',
      itemOffered: { '@type': 'Service', name, url: absolute(path) },
    })),
  };
}

function structuredData(meta: RouteMeta) {
  const graph: object[] = [
    businessData(),
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'Tattoos by Helen',
      url: `${SITE_URL}/`,
      publisher: { '@id': `${SITE_URL}/#business` },
      inLanguage: 'en-GB',
    },
  ];
  if (meta.path === '/gallery') {
    graph.push({
      '@type': 'ImageGallery',
      name: 'Tattoos by Helen portfolio',
      url: absolute('/gallery'),
      image: ALL_TATTOOS.map((p) => ({
        '@type': 'ImageObject',
        contentUrl: absolute(p.image),
        name: p.title,
        description: p.description,
        creator: { '@id': `${SITE_URL}/#business` },
      })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

export function renderHead(meta: RouteMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const tags = [`<title>${title}</title>`, `<meta name="description" content="${description}" />`];
  if (meta.noindex) {
    tags.push('<meta name="robots" content="noindex" />');
    return tags.join('\n    ');
  }
  const url = absolute(meta.path);
  tags.push(
    '<meta name="robots" content="index, follow, max-image-preview:large" />',
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:site_name" content="Tattoos by Helen" />`,
    `<meta property="og:locale" content="en_GB" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${absolute(meta.image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<script type="application/ld+json">${JSON.stringify(structuredData(meta)).replace(/</g, '\\u003c')}</script>`,
  );
  return tags.join('\n    ');
}
