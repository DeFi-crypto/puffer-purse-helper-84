import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Plain fetch against the Stripe API — the Stripe SDK BOOT_ERRORs on Supabase Edge.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// The Haven reservation: a refundable $5 that holds a spot and $20 off at the Kickstarter launch.
// Fixed here on purpose. The full-price pre-order is gone, so the Mailer's store price is not read.
// The site shows the same numbers from src/lib/offer.ts: change both together.
const RESERVATION_CENTS = 500; // $5
const LAUNCH_DISCOUNT_CENTS = 2000; // $20 off at launch

// Test hook: lets a local run point at a fake Stripe. Never set in production.
const STRIPE_API = Deno.env.get('STRIPE_API_BASE') || 'https://api.stripe.com';

// ---------------------------------------------------------------------------
// Creator program (Mailer → Creators)
// ---------------------------------------------------------------------------
// A customer who arrived through minnyapparel.com/<creator> sends that creator's link name as `ref`.
// The creator is written into the session's metadata, and stripe-webhook credits them when it's paid.
type Creator = { id: string; slug: string; code: string };
type CreatorContext = {
  /** The active creator `ref` points at, if any. */
  creator: Creator | null;
  /** Show the "Creator code" box on the Stripe page (true once the program has an active creator). */
  codeField: boolean;
  /** true when the lookup itself failed (timeout, outage), so "no creator" is unknown rather than an answer. */
  unknown?: boolean;
};
const NO_CREATOR: CreatorContext = { creator: null, codeField: false };
const UNKNOWN: CreatorContext = { creator: null, codeField: false, unknown: true };

/** Never throws and never holds checkout up for more than 2.5 seconds: a lookup problem means "no creator". */
async function creatorContext(ref: string | null): Promise<CreatorContext> {
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) return UNKNOWN;
    const res = await fetch(`${url}/rest/v1/rpc/affiliate_checkout_context`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_ref: ref }),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return UNKNOWN;
    const data = await res.json();
    const a = data?.affiliate;
    const creator: Creator | null =
      a && typeof a.id === 'string' && typeof a.slug === 'string'
        ? { id: a.id, slug: a.slug, code: String(a.code ?? '') }
        : null;
    return { creator, codeField: data?.code_field === true };
  } catch (error) {
    console.error('Could not read the creator for this checkout:', error);
    return UNKNOWN;
  }
}

const PRODUCT_NAME = 'Minny Reservation — $20 off at launch';
const PRODUCT_DESC =
  'Refundable $5 reservation. Holds your spot and $20 off the Minny convertible puffer purse when we launch on Kickstarter. ' +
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

    const { creator, codeField, unknown } = await creatorContext(ref);

    const base = new URLSearchParams();
    base.set('mode', 'payment');
    base.set('line_items[0][price_data][currency]', 'usd');
    base.set('line_items[0][price_data][unit_amount]', String(RESERVATION_CENTS));
    base.set('line_items[0][price_data][product_data][name]', PRODUCT_NAME);
    base.set('line_items[0][price_data][product_data][description]', PRODUCT_DESC);
    base.set('line_items[0][quantity]', '1');
    // Nothing ships for a reservation: no shipping address or phone number, just the card and an email.
    base.set('customer_creation', 'always');
    base.set('success_url', `${origin}/pre-order/success?session_id={CHECKOUT_SESSION_ID}`);
    base.set('cancel_url', `${origin}/`);
    base.set('metadata[type]', 'vip_preorder'); // keep: the webhook and the Mailer key off this value
    base.set('metadata[offer]', 'reservation'); // tells a $5 reservation apart from the old full-price pre-orders
    base.set('metadata[brand]', 'MinnyApparel');
    base.set('metadata[price_cents]', String(RESERVATION_CENTS));
    base.set('metadata[launch_discount_cents]', String(LAUNCH_DISCOUNT_CENTS));
    base.set('metadata[accepted_terms_on_site]', 'true');
    base.set('custom_text[submit][message]',
      'Fully refundable. Your $5 holds your spot and your $20 launch discount.');
    if (creator) {
      // stripe-webhook reads these to credit the creator. Plain metadata: nothing changes for the customer.
      base.set('metadata[affiliate_id]', creator.id);
      base.set('metadata[affiliate_slug]', creator.slug);
    } else if (ref && unknown) {
      // The creator couldn't be looked up just now. Keep the link name as given, so stripe-webhook can
      // look it up again when the reservation is paid and the creator still gets credit.
      base.set('metadata[affiliate_ref]', ref);
    }

    // No promotion codes on a reservation: a discount on $5 makes no sense, and a code could make it free,
    // which would put an unpaid name on the paid list.
    const plain = new URLSearchParams(base);

    // The same checkout with the creator extras on top.
    const full = new URLSearchParams(base);
    if (creator) {
      full.set('payment_intent_data[metadata][affiliate_slug]', creator.slug);
    } else if (codeField) {
      // No creator link: let the customer type a creator's code. It only tells us who sent them.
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
