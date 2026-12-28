export const SITE_URL = 'https://tattoosbyhelen.co.uk';

/** Towns named on the local pages and in the business data. */
export const NEARBY_TOWNS = [
  'Caversham',
  'Earley',
  'Woodley',
  'Tilehurst',
  'Wokingham',
  'Twyford',
  'Henley-on-Thames',
  'Bracknell',
  'Newbury',
];

export interface RouteMeta {
  path: string;
  title: string;
  description: string;
  image: string;
  /** Private or utility pages: kept out of search and the sitemap. */
  noindex?: boolean;
}

const DEFAULT_IMAGE = '/tattoos/forearm-bouquet.jpg';

export const FINE_LINE_PATH = '/fine-line-tattoos-reading';
export const WOMEN_PATH = '/tattoos-for-women-reading';

export const PUBLIC_ROUTES: RouteMeta[] = [
  {
    path: '/',
    title: 'Tattoos by Helen | Fine Line Tattoos in Reading, Berkshire',
    description:
      'Fine line, botanical and keepsake tattoos in Reading, Berkshire by Helen, a female tattoo artist. Browse 38 pieces and send your idea for a one-to-one appointment.',
    image: DEFAULT_IMAGE,
  },
  {
    path: FINE_LINE_PATH,
    title: 'Fine Line Tattoos in Reading, Berkshire | Tattoos by Helen',
    description:
      'Delicate fine line tattoos in Reading, Berkshire: florals, script, tiny designs and soft dotwork by Helen. See real examples, session times and how to book.',
    image: '/tattoos/forearm-meadow-wildflower.jpg',
  },
  {
    path: WOMEN_PATH,
    title: 'Tattoos for Women in Reading, Berkshire | Tattoos by Helen',
    description:
      'Tattoo ideas for women from Helen, a female tattoo artist in Reading, Berkshire. Florals, names, matching and memorial tattoos, with advice on placement.',
    image: '/tattoos/spine-shoulder-floral-garland.jpg',
  },
  {
    path: '/gallery',
    title: 'Tattoo Portfolio: Fine Line & Floral | Tattoos by Helen, Reading',
    description:
      'Browse 38 fine line, floral, script, memorial and dotwork tattoos by Helen in Reading, Berkshire. Filter by style or placement and enquire about a similar piece.',
    image: '/tattoos/forearm-daisy-meadow-sleeve.jpg',
  },
  {
    path: '/vouchers',
    title: 'Tattoo Gift Vouchers in Reading, Berkshire | Tattoos by Helen',
    description:
      'Give a tattoo gift voucher from £25 to £500 for an appointment with Helen in Reading, Berkshire. Personalised, printable and valid for 6 months.',
    image: DEFAULT_IMAGE,
  },
  {
    path: '/legal',
    title: 'Studio Policies, Voucher Terms & Privacy | Tattoos by Helen',
    description:
      'Age and photo ID rules, bookings and cancellations, hygiene and aftercare, gift voucher terms and privacy at Tattoos by Helen.',
    image: DEFAULT_IMAGE,
  },
];

/** Served as an empty app shell. The path is also the name of the HTML file. */
export const PRIVATE_ROUTES: RouteMeta[] = [
  { path: '/passport', title: 'Ink Passport | Tattoos by Helen' },
  { path: '/studio', title: 'Studio Desk | Tattoos by Helen' },
  { path: '/voucher', title: 'Gift Voucher | Tattoos by Helen' },
].map((r) => ({
  ...r,
  description: 'Tattoos by Helen',
  image: DEFAULT_IMAGE,
  noindex: true,
}));

export const NOT_FOUND_META: RouteMeta = {
  path: '/404',
  title: 'Page Not Found | Tattoos by Helen',
  description: 'This page could not be found.',
  image: DEFAULT_IMAGE,
  noindex: true,
};

export function metaForPath(pathname: string): RouteMeta {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/voucher/')) return PRIVATE_ROUTES[2];
  return [...PUBLIC_ROUTES, ...PRIVATE_ROUTES].find((r) => r.path === clean) ?? NOT_FOUND_META;
}
