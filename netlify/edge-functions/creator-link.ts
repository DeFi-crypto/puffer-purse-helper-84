// Creator links: minnyapparel.com/<creator>.
//
// Creators are added in the Mailer (Creators) or apply at partner.minnyapparel.com, so their links
// can't be pages built into the site. This runs on every one-word path, asks Supabase whether that
// word is an active creator's link name and, if so, sends the visitor to the homepage with
// ?ref=<creator> and a 30-day cookie. The site remembers the creator (src/lib/creator-ref.ts) and
// passes it to checkout, where the creator gets credit for the $5 reservation.
// Anything that isn't a creator falls through to the normal page or the real 404, and if anything
// here fails the request carries on as if this function didn't exist.

// Public values, the same ones shipped in the site's JavaScript (.env).
const SUPABASE_URL = 'https://tfuuelkswultbitktyhb.supabase.co';
const SUPABASE_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRmdXVlbGtzd3VsdGJpdGt0eWhiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDIyNDczMTIsImV4cCI6MjA1NzgyMzMxMn0.VeezgonxZxfNoubTujRU_fBziq0ENKVQdIgRconYlYY';

const SLUG = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const COOKIE_DAYS = 30;
const TTL_MS = 60_000; // how long one edge node remembers whether a word is a creator

// Words that are (or could become) real pages. Keep in sync with RESERVED_SLUGS in the Mailer's
// src/lib/affiliates/types.ts, which stops creators from taking them in the first place.
const RESERVED = new Set([
  'about', 'founder', 'terms', 'terms-and-conditions', 'pre-order', 'preorder', 'reserve', 'reservation', 'reservations', 'unsubscribe', 'privacy', 'legal',
  'assets', 'media', 'fonts', 'lovable-uploads', 'static', 'public', 'images', 'img', 'css', 'js',
  'api', 'admin', 'login', 'logout', 'signin', 'signup', 'register', 'account', 'auth', 'dashboard', 'settings',
  'partner', 'partners', 'affiliate', 'affiliates', 'creator', 'creators', 'ambassador', 'ambassadors', 'ref', 'refer',
  'shop', 'store', 'cart', 'checkout', 'order', 'orders', 'pay', 'payment', 'refund', 'returns', 'shipping',
  'help', 'support', 'contact', 'faq', 'blog', 'news', 'press', 'careers', 'jobs', 'team', 'kickstarter',
  'minny', 'minnyapparel', 'minny-apparel', 'haven', 'official', 'www', 'mail', 'email', 'index', 'home', '404',
  'sitemap', 'robots', 'llms', 'favicon', 'og-image', 'null', 'undefined', 'test',
]);

// Link previews and crawlers follow the link too; they aren't people, so they don't count as visits.
const NOT_A_PERSON = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|discord|slack|curl|wget|python|headless|lighthouse|monitor/i;

const cache = new Map<string, { found: boolean; at: number }>();

type Env = { get(name: string): string | undefined };
const env = () => (globalThis as { Netlify?: { env?: Env } }).Netlify?.env;

function supabase(): { url: string; key: string } {
  return {
    url: env()?.get('VITE_SUPABASE_URL') || SUPABASE_URL,
    key: env()?.get('VITE_SUPABASE_PUBLISHABLE_KEY') || SUPABASE_KEY,
  };
}

async function rpc(name: string, body: unknown, timeoutMs: number): Promise<Response> {
  const { url, key } = supabase();
  return fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** true/false when Supabase answered, null when it couldn't be asked. */
export async function isCreator(slug: string): Promise<boolean | null> {
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.found;
  try {
    const res = await rpc('affiliate_lookup', { p_ref: slug }, 1500);
    if (!res.ok) return hit?.found ?? null;
    const rows = await res.json();
    const found = Array.isArray(rows) && rows.some((r) => r?.slug === slug);
    if (cache.size > 2000) cache.clear();
    cache.set(slug, { found, at: Date.now() });
    return found;
  } catch {
    return hit?.found ?? null;
  }
}

/** The link name in a path like "/Emily" or "/emily/", or null when the path can't be a creator link. */
export function slugFromPath(pathname: string): string | null {
  const word = pathname.replace(/^\/+|\/+$/g, '');
  if (!word || word.includes('/')) return null;
  const slug = word.toLowerCase();
  return SLUG.test(slug) && !RESERVED.has(slug) ? slug : null;
}

type Context = { next: () => Promise<Response>; waitUntil?: (promise: Promise<unknown>) => void };

export default async (request: Request, context: Context) => {
  if (request.method !== 'GET') return context.next();

  const url = new URL(request.url);
  const slug = slugFromPath(url.pathname);
  if (!slug) return context.next();
  if (!(await isCreator(slug))) return context.next();

  if (!NOT_A_PERSON.test(request.headers.get('user-agent') ?? '')) {
    // Count the visit without making the visitor wait for it.
    const counted = rpc('affiliate_click', { p_slug: slug }, 3000).catch(() => undefined);
    if (context.waitUntil) context.waitUntil(counted);
  }

  // Keep whatever else was on the link (utm tags and the like).
  const to = new URL('/', url);
  url.searchParams.forEach((value, key) => {
    if (key !== 'ref') to.searchParams.append(key, value);
  });
  to.searchParams.set('ref', slug);

  return new Response(null, {
    status: 302,
    headers: {
      location: to.toString(),
      'set-cookie': `minny_ref=${slug}; Max-Age=${COOKIE_DAYS * 86400}; Path=/; SameSite=Lax; Secure`,
      'cache-control': 'no-store',
    },
  });
};

export const config = {
  path: ['/:slug', '/:slug/'],
  excludedPath: [
    '/about', '/founder', '/terms', '/terms-and-conditions', '/pre-order', '/unsubscribe',
    '/assets/*', '/media/*', '/lovable-uploads/*', '/fonts/*',
    '/*.png', '/*.ico', '/*.svg', '/*.xml', '/*.txt', '/*.html', '/*.js', '/*.css', '/*.json', '/*.webmanifest',
  ],
  onError: 'bypass',
};
