// Creator links. A creator's link is minnyapparel.com/<creator>; the edge function
// (netlify/edge-functions/creator-link.ts) turns that into /?ref=<creator> plus a minny_ref cookie.
// This file remembers the creator in the browser for 30 days and hands it to checkout
// (src/hooks/use-checkout.ts), where the create-checkout function credits them.
// The latest creator link someone clicked is the one that counts.
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

const STORAGE_KEY = 'minny_creator_ref';
const COOKIE = 'minny_ref';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const CREATOR_SLUG = /^[a-z0-9][a-z0-9_-]{1,29}$/;

export type CreatorInfo = {
  slug: string;
  code: string;
  /** First name, for "You're here from Emily's link". */
  name: string;
  /** What this creator's customers get off at checkout; 0 for none. */
  discountPercent: number;
};

const clean = (value: string | null | undefined): string | null => {
  const slug = String(value ?? '').trim().toLowerCase();
  return CREATOR_SLUG.test(slug) ? slug : null;
};

function readCookie(): string | null {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    return clean(match ? decodeURIComponent(match[1]) : null);
  } catch {
    return null;
  }
}

function writeCookie(slug: string | null): void {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = slug
      ? `${COOKIE}=${slug}; Max-Age=${Math.floor(MAX_AGE_MS / 1000)}; Path=/; SameSite=Lax${secure}`
      : `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
  } catch {
    // cookies blocked: localStorage still has it
  }
}

/** The creator this visitor came from, or null. Safe to call anywhere in the browser. */
export function readRef(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as { slug?: string; at?: number };
      const slug = clean(stored.slug);
      if (slug && typeof stored.at === 'number' && Date.now() - stored.at < MAX_AGE_MS) return slug;
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // private mode or corrupt value: fall back to the cookie
  }
  return readCookie();
}

export function saveRef(slug: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ slug, at: Date.now() }));
  } catch {
    // private mode: the cookie carries it
  }
  writeCookie(slug);
}

export function clearRef(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to clear
  }
  writeCookie(null);
}

/**
 * Run once when the site loads. Picks up ?ref=<creator> from the address (and takes it back out, so a
 * shared or bookmarked address doesn't carry it), or falls back to what was remembered earlier.
 * `fresh` is true when the visitor just arrived through a creator link.
 */
export function captureRef(): { slug: string; fresh: boolean } | null {
  if (typeof window === 'undefined') return null;
  let arrived: string | null = null;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('ref')) {
      arrived = clean(url.searchParams.get('ref'));
      url.searchParams.delete('ref');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // leave the address alone
  }
  if (arrived) {
    saveRef(arrived);
    return { slug: arrived, fresh: true };
  }
  const remembered = readRef();
  return remembered ? { slug: remembered, fresh: false } : null;
}

/** Looks a link name (or code) up. null = not an active creator; undefined = couldn't ask right now. */
export async function lookupCreator(ref: string): Promise<CreatorInfo | null | undefined> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc('affiliate_lookup', { p_ref: ref });
    if (error) return undefined;
    const row = Array.isArray(data) ? data[0] : null;
    if (!row?.slug) return null;
    return {
      slug: String(row.slug),
      code: String(row.code ?? ''),
      name: String(row.name ?? '').trim(),
      discountPercent: Number(row.discount_percent ?? 0) || 0,
    };
  } catch {
    return undefined;
  }
}

/** Counts a visit for a creator. Only used when the edge function didn't handle the link. */
export function countVisit(slug: string): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void (supabase as any).rpc('affiliate_click', { p_slug: slug }).then(() => undefined, () => undefined);
  } catch {
    // a missed count is fine
  }
}

const WELCOMED_KEY = 'minny_creator_welcomed';

/** Tells a visitor, once per visit, that the creator link they came through worked. */
export function welcomeFrom(creator: CreatorInfo): void {
  try {
    if (sessionStorage.getItem(WELCOMED_KEY) === creator.slug) return;
    sessionStorage.setItem(WELCOMED_KEY, creator.slug);
  } catch {
    // private mode: showing it again is fine
  }
  const who = creator.name || 'A Minny creator';
  toast.success(creator.name ? `You're here from ${creator.name}'s link` : "You're here from a creator's link", {
    description:
      creator.discountPercent > 0
        ? `${creator.discountPercent}% off is added at checkout automatically.`
        : `${who} gets credit when you pre-order.`,
    duration: 6000,
  });
}
