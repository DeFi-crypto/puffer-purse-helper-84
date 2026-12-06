import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

// Stripe work for the creator program (Mailer → Creators, and the creator portal at
// partner.minnyapparel.com). Called only by the Mailer's server, which has already checked who is
// asking, with the shared ADMIN_API_KEY (the same arrangement as admin-store).
// Plain fetch against the Stripe API — the Stripe SDK BOOT_ERRORs on Supabase Edge.
//
// POST { action: "sync_promo", affiliate_id }      make one creator's Stripe discount code match their settings
// POST { action: "sync_promo", all: true }         the same for every creator (after the default discount changes)
// POST { action: "connect_link", affiliate_id, return_url, refresh_url }   Stripe's payout-details form for a creator
// POST { action: "connect_status", affiliate_id }  can this creator be paid yet?
// POST { action: "connect_dashboard", affiliate_id }   one-time link into the creator's Stripe Express dashboard
// POST { action: "payout", affiliate_id, created_by, note? }   MOVES MONEY: transfer everything that is ready to pay
// POST { action: "sync", affiliate_id?, refunds_only? }        import missing paid orders and pick up refunds
//
// Deployed by the storefront repo's GitHub Action on push to main.

// Pinned so the request/response shapes below don't change with the account's default API version.
const STRIPE_VERSION = "2024-06-20";
// Test hook: lets a local run point at a fake Stripe. Never set in production.
const STRIPE_API = Deno.env.get("STRIPE_API_BASE") || "https://api.stripe.com";

/** Where Stripe may send a creator back to after its form. */
const PORTAL_ORIGINS = ["https://partner.minnyapparel.com"];
/** Orders older than this are not imported by "sync" (the pre-order store opened after it). */
const IMPORT_SINCE = Math.floor(Date.UTC(2025, 0, 1) / 1000);
/** A payout that has been "processing" for less than this may still be on its way to Stripe. */
const IN_FLIGHT_MS = 2 * 60 * 1000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// deno-lint-ignore no-explicit-any
type Any = any;
type StripeResult = { ok: boolean; status: number; data: Any };

/**
 * One Stripe call. `status` is 0 when Stripe could not be reached at all (network error, timeout):
 * callers that move money treat that as "unknown", never as "failed".
 */
async function stripe(
  key: string,
  method: "GET" | "POST" | "DELETE",
  path: string,
  params?: URLSearchParams,
  idempotencyKey?: string,
): Promise<StripeResult> {
  const url = `${STRIPE_API}/v1/${path}${method === "GET" && params ? `${path.includes("?") ? "&" : "?"}${params}` : ""}`;
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Stripe-Version": STRIPE_VERSION,
        "Content-Type": "application/x-www-form-urlencoded",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: method === "POST" ? (params ?? new URLSearchParams()).toString() : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: { error: { message: (error as Error).message || "Stripe could not be reached" } } };
  }
}

const stripeError = (r: StripeResult, fallback: string): string => r.data?.error?.message || fallback;

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Creator discount codes
// ---------------------------------------------------------------------------
/**
 * The creator's code is a real Stripe promotion code only while their customers get a discount.
 * This creates it, replaces it (new percent or new code text) or turns it off, and records the result
 * on the creator's row. Returns the percent the live code now gives, or null when there is none.
 */
async function syncPromo(sb: Any, key: string, aff: Any, defaultDiscount: number): Promise<number | null> {
  const want = aff.status === "active" ? Number(aff.customer_discount_percent ?? defaultDiscount ?? 0) : 0;

  if (aff.stripe_promo_id) {
    const current = await stripe(key, "GET", `promotion_codes/${aff.stripe_promo_id}`);
    if (current.status === 0) throw new Error(stripeError(current, "Stripe could not be reached"));
    const live = current.ok && current.data.active === true;
    const sameCode = current.ok && String(current.data.code ?? "").toUpperCase() === aff.code;
    if (want > 0 && live && sameCode && Number(aff.promo_percent) === want) return want;
    if (live) {
      const off = await stripe(key, "POST", `promotion_codes/${aff.stripe_promo_id}`, new URLSearchParams({ active: "false" }));
      if (!off.ok) throw new Error(stripeError(off, "Stripe wouldn't turn the old code off"));
    }
    const cleared = await sb.from("affiliates").update({ stripe_promo_id: null, stripe_coupon_id: null, promo_percent: null }).eq("id", aff.id);
    if (cleared.error) throw new Error(cleared.error.message);
  }

  if (!(want > 0)) return null;

  const coupon = await stripe(key, "POST", "coupons", new URLSearchParams({
    percent_off: String(want),
    duration: "once",
    name: `Creator code ${aff.code}`.slice(0, 40),
    "metadata[source]": "minny-creator",
    "metadata[affiliate_id]": aff.id,
  }));
  if (!coupon.ok) throw new Error(stripeError(coupon, "Stripe refused the coupon"));

  const promo = await stripe(key, "POST", "promotion_codes", new URLSearchParams({
    coupon: coupon.data.id,
    code: aff.code,
    "metadata[source]": "creator",
    "metadata[affiliate_id]": aff.id,
  }));
  if (!promo.ok) {
    // Don't leave an orphan coupon behind (the usual cause: another active code already uses this text).
    await stripe(key, "DELETE", `coupons/${coupon.data.id}`);
    throw new Error(stripeError(promo, "Stripe refused the code"));
  }

  const saved = await sb
    .from("affiliates")
    .update({ stripe_coupon_id: coupon.data.id, stripe_promo_id: promo.data.id, promo_percent: want })
    .eq("id", aff.id);
  if (saved.error) throw new Error(saved.error.message);
  return want;
}

// ---------------------------------------------------------------------------
// Stripe Connect (how creators get paid)
// ---------------------------------------------------------------------------
/** Reads the connected account from Stripe and records whether it can receive transfers. */
async function refreshAccount(sb: Any, key: string, aff: Any): Promise<{ payoutsEnabled: boolean; detailsSubmitted: boolean }> {
  const acct = await stripe(key, "GET", `accounts/${aff.stripe_account_id}`);
  if (!acct.ok) throw new Error(stripeError(acct, "Stripe couldn't find that account"));
  const detailsSubmitted = acct.data.details_submitted === true;
  const payoutsEnabled = acct.data.capabilities?.transfers === "active" && acct.data.payouts_enabled === true;
  if (payoutsEnabled !== aff.payouts_enabled || detailsSubmitted !== aff.stripe_details_submitted) {
    await sb.from("affiliates").update({ payouts_enabled: payoutsEnabled, stripe_details_submitted: detailsSubmitted }).eq("id", aff.id);
  }
  return { payoutsEnabled, detailsSubmitted };
}

function portalUrl(value: unknown): string | null {
  try {
    const url = new URL(String(value ?? ""));
    return PORTAL_ORIGINS.includes(url.origin) ? url.toString() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Refunds and order import
// ---------------------------------------------------------------------------
/** How much of this order Stripe has refunded, or null if that couldn't be read. */
async function refundedCents(key: string, paymentIntent: string): Promise<number | null> {
  const pi = await stripe(key, "GET", `payment_intents/${paymentIntent}?expand[]=latest_charge`);
  if (!pi.ok) return null;
  const charge = pi.data.latest_charge;
  if (!charge || typeof charge === "string") return 0;
  return Number(charge.amount_refunded ?? 0);
}

/**
 * Re-checks orders whose commission hasn't been paid yet against Stripe, and shrinks or reverses the
 * commission when the order was refunded. Returns how many orders were checked and how many changed.
 */
async function syncRefunds(sb: Any, key: string, affiliateId: string | null): Promise<{ checked: number; refunds: number }> {
  let query = sb
    .from("affiliate_commissions")
    .select("id, order_id, orders(id, stripe_payment_intent, refunded_cents)")
    .eq("status", "pending")
    .is("payout_id", null)
    .limit(500);
  if (affiliateId) query = query.eq("affiliate_id", affiliateId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  let checked = 0;
  let refunds = 0;
  const rows = (data ?? []) as Any[];
  for (let i = 0; i < rows.length; i += 5) {
    await Promise.all(
      rows.slice(i, i + 5).map(async (row) => {
        const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
        if (!order?.stripe_payment_intent) return;
        const refunded = await refundedCents(key, order.stripe_payment_intent);
        if (refunded === null) return;
        checked++;
        if (refunded === Number(order.refunded_cents ?? 0)) return;
        const applied = await sb.rpc("apply_order_refund", { p_order: order.id, p_refunded: refunded });
        if (applied.error) console.error("apply_order_refund failed:", applied.error.message);
        else refunds++;
      }),
    );
  }
  return { checked, refunds };
}

/** Saves every paid reservation (and earlier pre-order) Stripe knows about that isn't in `orders` yet. Returns how many were added. */
async function importOrders(sb: Any, key: string): Promise<number> {
  const known = new Set<string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("orders").select("stripe_session_id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) known.add(row.stripe_session_id);
    if ((data ?? []).length < 1000) break;
  }

  const promoCodes = new Map<string, string | null>();
  let imported = 0;
  let after = "";
  for (let page = 0; page < 30; page++) {
    const params = new URLSearchParams({ limit: "100", status: "complete", "created[gte]": String(IMPORT_SINCE) });
    params.append("expand[]", "data.total_details.breakdown");
    if (after) params.set("starting_after", after);
    const list = await stripe(key, "GET", "checkout/sessions", params);
    if (!list.ok) throw new Error(stripeError(list, "Stripe wouldn't list the checkouts"));
    const sessions = (list.data.data ?? []) as Any[];

    for (const s of sessions) {
      if (s.metadata?.type !== "vip_preorder" || s.payment_status === "unpaid" || known.has(s.id)) continue;

      const used = s.total_details?.breakdown?.discounts?.[0]?.discount?.promotion_code;
      const promoId: string | null = typeof used === "string" ? used : (used?.id ?? null);
      let promoCode: string | null = null;
      if (promoId) {
        if (!promoCodes.has(promoId)) {
          const promo = await stripe(key, "GET", `promotion_codes/${promoId}`);
          promoCodes.set(promoId, promo.ok ? (promo.data.code ?? null) : null);
        }
        promoCode = promoCodes.get(promoId) ?? null;
      }
      const typed = (s.custom_fields ?? []).find((f: Any) => f?.key === "creatorcode")?.text?.value ?? null;
      const linked = s.metadata?.affiliate_id;

      const saved = await sb.rpc("record_order", {
        p_session: s.id,
        p_payment_intent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
        p_email: s.customer_details?.email || s.customer_email || null,
        p_name: s.customer_details?.name ?? null,
        p_subtotal: s.amount_subtotal ?? 0,
        p_discount: s.total_details?.amount_discount ?? 0,
        p_total: s.amount_total ?? 0,
        p_currency: s.currency ?? "usd",
        p_link_affiliate: typeof linked === "string" && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null,
        p_typed_code: typeof typed === "string" ? typed : null,
        p_promo_id: promoId,
        p_promo_code: promoCode,
        p_livemode: s.livemode !== false,
        p_created: new Date(Number(s.created) * 1000).toISOString(),
        p_kind: s.metadata?.offer === "reservation" || s.metadata?.kind === "reservation" ? "reservation" : "preorder",
      });
      if (saved.error) console.error("record_order failed for", s.id, saved.error.message);
      else if (!saved.data?.duplicate) imported++;
    }

    if (!list.data.has_more || sessions.length === 0) break;
    after = sessions[sessions.length - 1].id;
  }
  return imported;
}

// ---------------------------------------------------------------------------
// Payouts
// ---------------------------------------------------------------------------
const transferGroup = (payoutId: string) => `minny_payout_${payoutId}`;

/**
 * A payout row stuck on "processing" means an earlier attempt was cut off somewhere between asking
 * Stripe and writing down the answer. Stripe is the record: if a transfer exists for that payout it
 * was paid; if not, the commissions go back to "ready to pay". Returns a message when a payout is too
 * fresh to judge (it may still be on its way to Stripe).
 */
async function settleInterrupted(sb: Any, key: string, affiliateId: string): Promise<string | null> {
  const { data, error } = await sb
    .from("affiliate_payouts")
    .select("id, created_at, method")
    .eq("affiliate_id", affiliateId)
    .eq("status", "processing");
  if (error) throw new Error(error.message);

  for (const payout of (data ?? []) as Any[]) {
    if (Date.now() - new Date(payout.created_at).getTime() < IN_FLIGHT_MS) {
      return "A payout for this creator is still going through. Give it two minutes and check again.";
    }
    const found = await stripe(key, "GET", "transfers", new URLSearchParams({ transfer_group: transferGroup(payout.id), limit: "1" }));
    if (!found.ok) return `Couldn't check an earlier payout with Stripe: ${stripeError(found, "no answer")}`;
    const transfer = (found.data.data ?? [])[0];
    const done = await sb.rpc("affiliate_finish_payout", {
      p_payout: payout.id,
      p_ok: Boolean(transfer),
      p_transfer: transfer?.id ?? null,
      p_error: transfer ? null : "Interrupted before the transfer was sent.",
    });
    if (done.error) throw new Error(done.error.message);
  }
  return null;
}

/** Transfers everything that is ready to pay to the creator's connected Stripe account. */
async function payout(sb: Any, key: string, aff: Any, createdBy: string | null, note: string | null): Promise<Response> {
  if (!aff.stripe_account_id) return json({ error: "This creator hasn't connected Stripe yet." }, 400);

  const blocked = await settleInterrupted(sb, key, aff.id);
  if (blocked) return json({ error: blocked }, 409);

  const account = await refreshAccount(sb, key, aff);
  if (!account.payoutsEnabled) {
    return json({ error: "Stripe isn't ready to pay this creator yet. They need to finish the payout form in their dashboard." }, 400);
  }

  // A refunded order earns nothing: catch refunds before the money leaves.
  await syncRefunds(sb, key, aff.id);

  const claim = await sb.rpc("affiliate_claim_payout", { p_affiliate: aff.id, p_method: "stripe", p_created_by: createdBy, p_note: note });
  if (claim.error) return json({ error: claim.error.message }, 409);
  const claimed = (claim.data ?? [])[0];
  if (!claimed) return json({ error: "Nothing is ready to pay for this creator right now." }, 400);

  const payoutId = String(claimed.payout_id);
  const amount = Number(claimed.amount_cents);

  // The payout id is the idempotency key: if this request is repeated, Stripe returns the same
  // transfer instead of sending the money twice.
  const transfer = await stripe(
    key,
    "POST",
    "transfers",
    new URLSearchParams({
      amount: String(amount),
      currency: "usd",
      destination: aff.stripe_account_id,
      transfer_group: transferGroup(payoutId),
      description: "Minny Apparel creator commission",
      "metadata[payout_id]": payoutId,
      "metadata[affiliate_id]": aff.id,
      "metadata[creator]": aff.slug,
    }),
    `minny-payout-${payoutId}`,
  );

  if (transfer.ok) {
    const done = await sb.rpc("affiliate_finish_payout", { p_payout: payoutId, p_ok: true, p_transfer: transfer.data.id, p_error: null });
    if (done.error) console.error("Transfer sent but not recorded (the next payout attempt will settle it):", payoutId, done.error.message);
    return json({ amountCents: amount, transferId: transfer.data.id, payoutId });
  }

  // No clear answer (network, timeout, Stripe 5xx): the money may or may not have moved. Leave the
  // payout "processing"; settleInterrupted() asks Stripe what happened on the next attempt.
  if (transfer.status === 0 || transfer.status >= 500) {
    return json({ error: "Stripe didn't answer, so we don't know yet whether this payout went through. Wait two minutes, then press Pay again: it will not pay twice." }, 502);
  }

  // A definite no from Stripe: nothing moved. Put the commissions back.
  const code = transfer.data?.error?.code;
  const message =
    code === "balance_insufficient"
      ? `Your Stripe balance doesn't have ${dollars(amount)} available yet. Stripe holds new payments for a few days before they can be sent on. Try again later, or add funds in Stripe.`
      : stripeError(transfer, "Stripe refused the transfer");
  const undone = await sb.rpc("affiliate_finish_payout", { p_payout: payoutId, p_ok: false, p_transfer: null, p_error: message });
  if (undone.error) console.error("Could not release a failed payout:", payoutId, undone.error.message);
  return json({ error: message }, 402);
}

// ---------------------------------------------------------------------------
serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const adminKey = Deno.env.get("ADMIN_API_KEY");
  const given = req.headers.get("x-admin-key") ?? "";
  if (!adminKey || !sameKey(given, adminKey)) return json({ error: "Unauthorized" }, 401);

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return json({ error: "STRIPE_SECRET_KEY is not set in Supabase" }, 500);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

    const loadCreator = async () => {
      const id = String(body.affiliate_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const { data } = await sb.from("affiliates").select("*").eq("id", id).maybeSingle();
      return data as Any | null;
    };
    const defaultDiscount = async (): Promise<number> => {
      const { data } = await sb.from("affiliate_settings").select("customer_discount_percent").eq("id", 1).maybeSingle();
      return Number(data?.customer_discount_percent ?? 0);
    };

    if (body.action === "sync_promo") {
      const fallback = await defaultDiscount();
      if (body.all === true) {
        const { data, error } = await sb.from("affiliates").select("*");
        if (error) return json({ error: error.message }, 500);
        let updated = 0;
        const problems: string[] = [];
        for (const aff of (data ?? []) as Any[]) {
          // Creators with nothing to change (no code, no discount wanted) cost no Stripe call.
          const wants = aff.status === "active" && Number(aff.customer_discount_percent ?? fallback) > 0;
          if (!wants && !aff.stripe_promo_id) continue;
          try {
            await syncPromo(sb, stripeKey, aff, fallback);
            updated++;
          } catch (error) {
            problems.push(`${aff.code}: ${(error as Error).message}`);
          }
        }
        if (problems.length > 0) return json({ error: `Some codes couldn't be updated. ${problems.join(" ")}` }, 502);
        return json({ updated });
      }
      const aff = await loadCreator();
      if (!aff) return json({ error: "That creator wasn't found." }, 404);
      try {
        return json({ promoPercent: await syncPromo(sb, stripeKey, aff, fallback) });
      } catch (error) {
        return json({ error: (error as Error).message }, 502);
      }
    }

    if (body.action === "connect_link") {
      const aff = await loadCreator();
      if (!aff) return json({ error: "That creator wasn't found." }, 404);
      if (aff.status !== "active") return json({ error: "Payouts can be set up once the creator is approved." }, 400);
      const returnUrl = portalUrl(body.return_url);
      const refreshUrl = portalUrl(body.refresh_url);
      if (!returnUrl || !refreshUrl) return json({ error: "Payout setup only works from the Minny creator portal." }, 400);

      let accountId: string | null = aff.stripe_account_id;
      if (!accountId) {
        // An Express account that can only receive transfers: Stripe hosts the form, verifies the person
        // and holds their bank details. US creators only for now.
        const account = await stripe(
          stripeKey,
          "POST",
          "accounts",
          new URLSearchParams({
            type: "express",
            country: "US",
            email: aff.email,
            business_type: "individual",
            "capabilities[transfers][requested]": "true",
            "business_profile[product_description]": "Creator partner of Minny Apparel: paid for the reservations they refer.",
            "business_profile[url]": `https://minnyapparel.com/${aff.slug}`,
            "metadata[affiliate_id]": aff.id,
            "metadata[creator]": aff.slug,
          }),
          `minny-connect-${aff.id}`,
        );
        if (!account.ok) {
          const message = stripeError(account, "Stripe refused to create the payout account");
          const notOnConnect = /signed up for Connect|connect/i.test(message) && account.status !== 0;
          return json(
            { error: notOnConnect ? "Payout setup isn't switched on yet on Minny's side. Email contact@minnyapparel.com and we'll sort it out." : message, stripeMessage: message },
            502,
          );
        }
        accountId = String(account.data.id);
        const saved = await sb.from("affiliates").update({ stripe_account_id: accountId }).eq("id", aff.id);
        if (saved.error) return json({ error: saved.error.message }, 500);
      }

      const link = await stripe(
        stripeKey,
        "POST",
        "account_links",
        new URLSearchParams({ account: accountId, return_url: returnUrl, refresh_url: refreshUrl, type: "account_onboarding" }),
      );
      if (!link.ok) return json({ error: stripeError(link, "Stripe couldn't open the payout form") }, 502);
      return json({ url: link.data.url });
    }

    if (body.action === "connect_status") {
      const aff = await loadCreator();
      if (!aff) return json({ error: "That creator wasn't found." }, 404);
      if (!aff.stripe_account_id) return json({ payoutsEnabled: false, detailsSubmitted: false });
      return json(await refreshAccount(sb, stripeKey, aff));
    }

    if (body.action === "connect_dashboard") {
      const aff = await loadCreator();
      if (!aff?.stripe_account_id) return json({ error: "This creator hasn't connected Stripe yet." }, 400);
      const link = await stripe(stripeKey, "POST", `accounts/${aff.stripe_account_id}/login_links`);
      if (!link.ok) return json({ error: stripeError(link, "Stripe couldn't open the dashboard. Finish the payout form first.") }, 502);
      return json({ url: link.data.url });
    }

    if (body.action === "payout") {
      const aff = await loadCreator();
      if (!aff) return json({ error: "That creator wasn't found." }, 404);
      const createdBy = typeof body.created_by === "string" && /^[0-9a-f-]{36}$/i.test(body.created_by) ? body.created_by : null;
      const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 300) : null;
      return await payout(sb, stripeKey, aff, createdBy, note);
    }

    if (body.action === "sync") {
      const affiliateId = typeof body.affiliate_id === "string" && /^[0-9a-f-]{36}$/i.test(body.affiliate_id) ? body.affiliate_id : null;
      const imported = body.refunds_only === true ? 0 : await importOrders(sb, stripeKey);
      const { checked, refunds } = await syncRefunds(sb, stripeKey, affiliateId);
      return json({ imported, refunds, checked });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("affiliate-admin error:", error);
    return json({ error: (error as Error).message || "Something went wrong" }, 500);
  }
});
