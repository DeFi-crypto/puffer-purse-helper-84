import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
// ---- Email settings ----
const FROM = 'Minny <hello@minnyapparel.com>';
const FN_BASE = 'https://tfuuelkswultbitktyhb.supabase.co/functions/v1';
const IG = 'https://www.instagram.com/minnyapparel/';
const TT = 'https://www.tiktok.com/@minnyapparel';
const YT = 'https://www.youtube.com/@MinnyApparel';
const LI = 'https://www.linkedin.com/company/minnyapparel/';
const FEATURED_VIDEO = 'https://www.tiktok.com/@minnyapparel/video/7589134849173097742';
async function unsubToken(email, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {
    name: 'HMAC',
    hash: 'SHA-256'
  }, false, [
    'sign'
  ]);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(email.toLowerCase()));
  return [
    ...new Uint8Array(mac)
  ].map((b)=>b.toString(16).padStart(2, '0')).join('');
}
function unsubUrl(email, token) {
  return `https://minnyapparel.com/unsubscribe?e=${encodeURIComponent(email)}&t=${token}`;
}
// Read the dashboard-editable template from the DB (falls back to inline default).
async function getTemplate(sb, key) {
  try {
    const { data } = await sb.from('email_templates').select('subject, html').eq('key', key).maybeSingle();
    return data && data.html ? data : null;
  } catch (_e) {
    return null;
  }
}
function videoCard() {
  return `
  <div style="padding:18px 34px 4px">
    <a href="${FEATURED_VIDEO}" style="text-decoration:none;display:block">
      <div style="border-radius:14px;overflow:hidden;border:1px solid #2a2f2b;background:linear-gradient(135deg,#15171a,#0b0c0b)">
        <div style="padding:38px 20px;text-align:center">
          <div style="width:60px;height:60px;border-radius:50%;background:#C6FF3D;margin:0 auto 14px;color:#0B0C0B;font-size:22px;font-weight:900;line-height:60px">&#9658;</div>
          <div style="color:#ffffff;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-weight:800;font-size:18px">Watch our latest on TikTok</div>
          <div style="color:#9AA39C;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:13px;margin-top:6px">See Minny in action &mdash; tap to play</div>
        </div>
      </div>
    </a>
  </div>`;
}
function footer(unsub) {
  const a = (href, label)=>`<a href="${href}" style="color:#9AA39C;text-decoration:none;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:13px;font-weight:600;margin:0 9px">${label}</a>`;
  return `
  <div style="padding:24px 34px 34px;border-top:1px solid #2a2f2b;margin-top:18px;text-align:center">
    ${a(IG, 'Instagram')}${a(TT, 'TikTok')}${a(YT, 'YouTube')}${a(LI, 'LinkedIn')}
    <div style="color:#646b65;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:11px;margin-top:14px">Made from rescued materials &middot; minnyapparel.com</div>
    <div style="margin-top:10px"><a href="${unsub}" style="color:#646b65;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:11px;text-decoration:underline">Unsubscribe</a></div>
  </div>`;
}
// The built-in $5 reservation confirmation. Sent when the Mailer's "vip" template is missing or is still
// the old full-price pre-order email (see isReservationTemplate).
const RESERVATION_SUBJECT = "You're on the list: $5 received, $20 off at launch";
function vipHtml(unsub) {
  return `
  <div style="background:#0B0C0B;padding:32px 0;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;background:#101410;border-radius:16px;overflow:hidden">
      <div style="padding:34px 34px 8px">
        <div style="color:#C6FF3D;font-weight:800;font-size:13px;letter-spacing:.16em;text-transform:uppercase">MINNY &middot; RESERVATION</div>
        <h1 style="color:#fff;font-size:30px;line-height:1.1;letter-spacing:-.02em;margin:14px 0 0">Your spot is saved.</h1>
      </div>
      <div style="padding:14px 34px 4px;color:#9AA39C;font-size:15px;line-height:1.65">
        Thank you. We received your $5 reservation. It holds your spot and your $20 launch discount on Minny.
      </div>
      <div style="padding:18px 34px 4px">
        <div style="background:#C6FF3D;border-radius:14px;padding:18px 22px;text-align:center">
          <div style="color:#0B0C0B;font-weight:800;font-size:18px">$20 off when we launch on Kickstarter</div>
          <div style="color:#0B0C0B;font-size:13px;margin-top:4px;opacity:.75">You'll get the email first, with your link, the moment it goes live.</div>
        </div>
      </div>
      <div style="padding:14px 34px 4px;color:#9AA39C;font-size:15px;line-height:1.65">
        Your $5 is fully refundable. To get it back, reply to this email or write to
        <a href="mailto:contact@minnyapparel.com" style="color:#C6FF3D">contact@minnyapparel.com</a> from the address you paid with.
      </div>
      ${videoCard()}
      <div style="padding:14px 34px 4px;color:#9AA39C;font-size:15px;line-height:1.65">
        While you wait, follow along &mdash; we post the good stuff daily.
      </div>
      <div style="padding:8px 34px 0;color:#646b65;font-size:11px;text-align:center">Reservation terms: minnyapparel.com/terms</div>
      ${footer(unsub)}
    </div>
  </div>`;
}
/** False for the old full-price pre-order email, so a $5 reserver is never told "your pre-order is in". */
function isReservationTemplate(tpl) {
  if (!tpl || !tpl.html) return false;
  const text = `${tpl.subject ?? ''} ${tpl.html}`;
  return !/pre-?order/i.test(text);
}
// Verify a Stripe webhook signature using Web Crypto (no Stripe SDK).
async function verifyStripeSignature(payload, sigHeader, secret) {
  let t = '';
  const sigs = [];
  for (const part of sigHeader.split(',')){
    const [k, v] = part.trim().split('=');
    if (k === 't') t = v;
    if (k === 'v1') sigs.push(v);
  }
  if (!t || sigs.length === 0) return false;
  const age = Math.abs(Date.now() / 1000 - Number(t));
  if (Number.isFinite(age) && age > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {
    name: 'HMAC',
    hash: 'SHA-256'
  }, false, [
    'sign'
  ]);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const expected = [
    ...new Uint8Array(mac)
  ].map((b)=>b.toString(16).padStart(2, '0')).join('');
  return sigs.some((s)=>{
    if (s.length !== expected.length) return false;
    let diff = 0;
    for(let i = 0; i < s.length; i++)diff |= s.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  });
}
async function sendEmail(to, subject, html, unsub) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    console.warn('RESEND_API_KEY not set — skipping VIP email');
    return;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: FROM,
        to,
        subject,
        html,
        headers: {
          'List-Unsubscribe': `<${unsub.replace('https://minnyapparel.com/unsubscribe', FN_BASE + '/unsubscribe')}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
        }
      })
    });
    if (!res.ok) console.error('Resend error:', await res.text());
  } catch (e) {
    console.error('Resend request failed:', e);
  }
}
// ---------------------------------------------------------------------------
// Orders and creator commissions (Mailer → Creators)
// ---------------------------------------------------------------------------
// Test hook: lets a local run point at a fake Stripe. Never set in production.
const STRIPE_API = Deno.env.get('STRIPE_API_BASE') || 'https://api.stripe.com';
// Pinned so the shapes read below don't change with the account's default API version.
const STRIPE_VERSION = '2024-06-20';

async function stripeGet(key, path) {
  const res = await fetch(`${STRIPE_API}/v1/${path}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      'Stripe-Version': STRIPE_VERSION
    },
    signal: AbortSignal.timeout(8000)
  });
  return res.ok ? await res.json() : null;
}
/**
 * Saves the paid order and credits the creator who brought it in (the record_order database function
 * decides who that is: their discount code, the creator code typed at checkout, or their link, in that
 * order). Saving twice is harmless. Never throws: a problem here must not make Stripe re-send the event,
 * because the customer's confirmation email has already gone out. Anything missed is picked up by
 * "Sync with Stripe" on the Mailer's Creators page.
 */
/** A creator's id from their link name (or code), whatever their status: record_order decides what they earn. */
async function findCreator(supabaseAdmin, ref) {
  try {
    const slug = ref.trim().toLowerCase();
    const { data: bySlug, error } = await supabaseAdmin.from('affiliates').select('id').eq('slug', slug).maybeSingle();
    if (error) return null;
    if (bySlug?.id) return bySlug.id;
    const { data: byCode } = await supabaseAdmin.from('affiliates').select('id').eq('code', ref.trim().toUpperCase()).maybeSingle();
    return byCode?.id ?? null;
  } catch  {
    return null;
  }
}
async function recordOrder(session) {
  try {
    if (session.payment_status === 'unpaid') return;
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    // The event doesn't say which promotion code was used. Ask Stripe, but only when a discount was applied.
    let promoId = null;
    let promoCode = null;
    if (stripeKey && (session.total_details?.amount_discount ?? 0) > 0) {
      try {
        const full = await stripeGet(stripeKey, `checkout/sessions/${session.id}?expand[]=total_details.breakdown`);
        const used = full?.total_details?.breakdown?.discounts?.[0]?.discount?.promotion_code;
        promoId = typeof used === 'string' ? used : used?.id ?? null;
        if (promoId) promoCode = (await stripeGet(stripeKey, `promotion_codes/${promoId}`))?.code ?? null;
      } catch (e) {
        console.warn('Could not read the promotion code for', session.id, e);
      }
    }
    let typed = (session.custom_fields ?? []).find((f)=>f?.key === 'creatorcode')?.text?.value ?? null;
    let linked = session.metadata?.affiliate_id;
    const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    // create-checkout couldn't look the creator up when the checkout started, so it kept the link name the
    // customer arrived with (metadata.affiliate_ref). Look it up now so the creator still gets the credit.
    const pendingRef = session.metadata?.affiliate_ref;
    if (!linked && !typed && typeof pendingRef === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(pendingRef)) {
      const found = await findCreator(supabaseAdmin, pendingRef);
      if (found) linked = found;
      else typed = pendingRef; // record_order matches a link name or code there, as a last try
    }
    const { data, error } = await supabaseAdmin.rpc('record_order', {
      p_session: session.id,
      p_payment_intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null,
      p_email: session.customer_details?.email || session.customer_email || null,
      p_name: session.customer_details?.name ?? null,
      p_subtotal: session.amount_subtotal ?? 0,
      p_discount: session.total_details?.amount_discount ?? 0,
      p_total: session.amount_total ?? 0,
      p_currency: session.currency ?? 'usd',
      p_link_affiliate: typeof linked === 'string' && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null,
      p_typed_code: typeof typed === 'string' ? typed : null,
      p_promo_id: promoId,
      p_promo_code: promoCode,
      p_livemode: session.livemode !== false,
      p_created: new Date((session.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      // A $5 reservation (create-checkout sets metadata.offer) or an earlier full-price pre-order.
      p_kind: session.metadata?.offer === 'reservation' || session.metadata?.kind === 'reservation' ? 'reservation' : 'preorder'
    });
    if (error) console.error('record_order failed for', session.id, error.message);
    else console.log('Order recorded:', JSON.stringify(data));
  } catch (e) {
    console.error('Could not record the order for', session?.id, e);
  }
}
/**
 * A refund made in Stripe (the `charge.refunded` event): saves how much has been refunded on the order
 * and reverses the creator's unpaid amount for it (the apply_order_refund database function). The Mailer's
 * Reservations page counts refunds from this. Never throws, so Stripe does not re-send the event.
 */
async function recordRefund(charge) {
  try {
    const intent = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
    if (!intent) return;
    const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const { data: order } = await supabaseAdmin.from('orders').select('id').eq('stripe_payment_intent', intent).maybeSingle();
    if (!order) return;
    const { error } = await supabaseAdmin.rpc('apply_order_refund', {
      p_order: order.id,
      p_refunded: Number(charge.amount_refunded ?? 0)
    });
    if (error) console.error('apply_order_refund failed for', intent, error.message);
    else console.log('Refund recorded for order', order.id);
  } catch (e) {
    console.error('Could not record a refund:', e);
  }
}
serve(async (req)=>{
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  if (!webhookSecret) {
    console.error('Missing STRIPE_WEBHOOK_SECRET');
    return new Response('Webhook not configured', {
      status: 500
    });
  }
  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return new Response('Missing stripe-signature header', {
      status: 400
    });
  }
  const body = await req.text();
  const valid = await verifyStripeSignature(body, signature, webhookSecret);
  if (!valid) {
    console.error('Signature verification failed');
    return new Response('Invalid signature', {
      status: 400
    });
  }
  let event;
  try {
    event = JSON.parse(body);
  } catch  {
    return new Response('Invalid JSON', {
      status: 400
    });
  }
  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      if (session.metadata?.type === 'vip_preorder') {
        const email = session.customer_details?.email || session.customer_email || null;
        if (email) {
          const supabaseAdmin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
          const { error } = await supabaseAdmin.from('subscribers').upsert({
            email,
            source: 'vip_preorder'
          }, {
            onConflict: 'email'
          });
          if (error) {
            console.error('Failed to upsert VIP subscriber:', error);
            return new Response('Database error', {
              status: 500
            });
          }
          console.log(`VIP subscriber recorded: ${email}`);
          const secret = Deno.env.get('ADMIN_API_KEY') ?? '';
          const link = unsubUrl(email, await unsubToken(email, secret));
          const tpl = await getTemplate(supabaseAdmin, 'vip');
          const custom = isReservationTemplate(tpl) ? tpl : null;
          const subject = custom && custom.subject || RESERVATION_SUBJECT;
          const html = custom ? String(custom.html).split('{{UNSUBSCRIBE_URL}}').join(link) : vipHtml(link);
          await sendEmail(email, subject, html, link);
          const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
          const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;
          if (stripeKey && customerId) {
            try {
              await fetch(`https://api.stripe.com/v1/customers/${customerId}`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${stripeKey}`,
                  'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: 'metadata[vip_preorder]=true&metadata[reservation]=true&metadata[brand]=MinnyApparel'
              });
            } catch (tagErr) {
              console.warn('Could not tag Stripe customer as VIP:', tagErr);
            }
          }
        } else {
          console.warn('checkout.session.completed had no email');
        }
        // After the customer's email: nothing in here can fail the webhook or delay the confirmation.
        await recordOrder(session);
      }
    } else if (event.type === 'charge.refunded') {
      await recordRefund(event.data.object);
    }
    return new Response(JSON.stringify({
      received: true
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  } catch (err) {
    console.error('Webhook handler error:', err);
    return new Response('Webhook handler failed', {
      status: 500
    });
  }
});