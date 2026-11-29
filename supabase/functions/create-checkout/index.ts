import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Plain fetch against the Stripe API — the Stripe SDK BOOT_ERRORs on Supabase Edge.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Fallback only. The live price is the store_settings row, edited in the Mailer (Settings → Store).
const DEFAULT_PRICE_CENTS = 13999; // $139.99

// Test hook: lets a local run point at a fake Stripe. Never set in production.
const STRIPE_API = Deno.env.get('STRIPE_API_BASE') || 'https://api.stripe.com';

/** The price set in the Mailer, or the fallback if it can't be read. Checkout must never fail on this. */
async function currentPriceCents(): Promise<number> {
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return DEFAULT_PRICE_CENTS;
    const res = await fetch(`${url}/rest/v1/store_settings?id=eq.1&select=price_cents`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return DEFAULT_PRICE_CENTS;
    const rows = await res.json();
    const cents = Number(rows?.[0]?.price_cents);
    return Number.isInteger(cents) && cents >= 100 && cents <= 1000000 ? cents : DEFAULT_PRICE_CENTS;
  } catch (error) {
    console.error('Could not read store_settings, using the default price:', error);
    return DEFAULT_PRICE_CENTS;
  }
}

// ---------------------------------------------------------------------------
// Creator program (Mailer → Creators)
// ---------------------------------------------------------------------------
// A customer who arrived through minnyapparel.com/<creator> sends that creator's link name as `ref`.
// The creator is written into the session's metadata, and stripe-webhook credits them when it's paid.
type Creator = { id: string; slug: string; code: string; promo_id: string | null };
type CreatorContext = {
  /** The active creator `ref` points at, if any. */
  creator: Creator | null;
  /** Show the "Creator code" box on the Stripe page (true once the program has an active creator). */
  codeField: boolean;
};
const NO_CREATOR: CreatorContext = { creator: null, codeField: false };

/** Never throws and never holds checkout up for more than 2.5 seconds: a lookup problem means "no creator". */
async function creatorContext(ref: string | null): Promise<CreatorContext> {
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return NO_CREATOR;
    const res = await fetch(`${url}/rest/v1/rpc/affiliate_checkout_context`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_ref: ref }),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return NO_CREATOR;
    const data = await res.json();
    const a = data?.affiliate;
    const creator: Creator | null =
      a && typeof a.id === 'string' && typeof a.slug === 'string'
        ? { id: a.id, slug: a.slug, code: String(a.code ?? ''), promo_id: typeof a.promo_id === 'string' && a.promo_id ? a.promo_id : null }
        : null;
    return { creator, codeField: data?.code_field === true };
  } catch (error) {
    console.error('Could not read the creator for this checkout:', error);
    return NO_CREATOR;
  }
}

const PRODUCT_NAME = 'Minny — Convertible Puffer Purse (Pre-Order)';
const PRODUCT_DESC =
  'Pre-order from our first production run. Ships when production is complete — no fixed ship date. ' +
  'Full terms: https://minnyapparel.com/terms';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function createSession(key: string, params: URLSearchParams) {
  const res = await fetch(`${STRIPE_API}/v1/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) {
      console.error('STRIPE_SECRET_KEY is not set');
      return json({ error: 'Payment system is not configured' }, 500);
    }

    const origin =
      req.headers.get('origin') ||
      req.headers.get('referer')?.replace(/\/$/, '') ||
      'https://minnyapparel.com';

    const body = await req.json().catch(() => ({}));
    const rawRef = typeof body?.ref === 'string' ? body.ref.trim() : '';
    const ref = /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(rawRef) ? rawRef : null;

    const [PRICE_CENTS, { creator, codeField }] = await Promise.all([currentPriceCents(), creatorContext(ref)]);

    const base = new URLSearchParams();
    base.set('mode', 'payment');
    base.set('line_items[0][price_data][currency]', 'usd');
    base.set('line_items[0][price_data][unit_amount]', String(PRICE_CENTS));
    base.set('line_items[0][price_data][product_data][name]', PRODUCT_NAME);
    base.set('line_items[0][price_data][product_data][description]', PRODUCT_DESC);
    base.set('line_items[0][quantity]', '1');
    base.set('billing_address_collection', 'required');
    base.set('shipping_address_collection[allowed_countries][0]', 'US');
    base.set('customer_creation', 'always');
    base.set('phone_number_collection[enabled]', 'true');
    base.set('success_url', `${origin}/pre-order/success?session_id={CHECKOUT_SESSION_ID}`);
    base.set('cancel_url', `${origin}/`);
    base.set('metadata[type]', 'vip_preorder'); // keep: the webhook keys off this value
    base.set('metadata[brand]', 'MinnyApparel');
    base.set('metadata[price_cents]', String(PRICE_CENTS));
    base.set('metadata[accepted_terms_on_site]', 'true');
    base.set('custom_text[submit][message]',
      'Pre-order: ships when production is complete. No fixed ship date.');
    if (creator) {
      // stripe-webhook reads these to credit the creator. Plain metadata: nothing changes for the customer.
      base.set('metadata[affiliate_id]', creator.id);
      base.set('metadata[affiliate_slug]', creator.slug);
    }

    // The checkout as it has always been: any promotion code can be typed in.
    const plain = new URLSearchParams(base);
    plain.set('allow_promotion_codes', 'true');

    // The same checkout with the creator extras on top.
    const full = new URLSearchParams(base);
    if (creator?.promo_id) {
      // This creator's customers get a discount: apply their code up front. Stripe doesn't allow a
      // preset discount and the promotion-code box together, so there is no box on this checkout.
      full.set('discounts[0][promotion_code]', creator.promo_id);
    } else {
      full.set('allow_promotion_codes', 'true');
    }
    if (creator) {
      full.set('payment_intent_data[metadata][affiliate_slug]', creator.slug);
    } else if (codeField) {
      // No creator link: let the customer type a creator's code. It gives no discount (discount codes go
      // in Stripe's own promotion-code box); it only tells us who sent them.
      full.set('custom_fields[0][key]', 'creatorcode');
      full.set('custom_fields[0][label][type]', 'custom');
      full.set('custom_fields[0][label][custom]', 'Creator code');
      full.set('custom_fields[0][type]', 'text');
      full.set('custom_fields[0][optional]', 'true');
      full.set('custom_fields[0][text][maximum_length]', '30');
    }

    const hasExtras = full.toString() !== plain.toString();
    let result = await createSession(stripeKey, full);
    if (!result.ok && hasExtras) {
      // A creator extra Stripe didn't accept (a code that was just turned off, say) must never cost a sale.
      console.error('Stripe refused the checkout with creator extras, retrying without them:', result.data?.error?.message);
      result = await createSession(stripeKey, plain);
    }

    if (!result.ok) {
      console.error('Stripe error:', result.data);
      return json({ error: result.data?.error?.message || 'Failed to create checkout session' }, 500);
    }

    return json({ url: result.data.url });
  } catch (error) {
    console.error('Stripe checkout error:', error);
    return json({ error: (error as Error).message || 'Failed to create checkout session' }, 500);
  }
});
