import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

// Website signups (newsletter forms and the exit popup).
//
// A signup joins the launch list and gets one welcome email pointing at the $5 reservation. There are no
// discount codes any more: the only offer is the reservation ($5 now, $20 off at the Kickstarter launch),
// and its checkout takes no codes. Codes handed out earlier stay on their subscribers rows, unused.
//
// The email is the live `welcome` / `exit_popup` template from the Mailer dashboard, unless that template
// still shows a discount code ({{DISCOUNT_CODE}} / {{DISCOUNT_PERCENT}}) or talks about pre-orders: then
// the built-in design below is used, so nobody is promised a code that no longer works.
// Tags filled in here: {{first_name}} {{first_name|there}} {{email}} {{UNSUBSCRIBE_URL}}.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const FROM = 'Minny <hello@minnyapparel.com>';
const FN_BASE = 'https://tfuuelkswultbitktyhb.supabase.co/functions/v1';
const SHOP_URL = 'https://minnyapparel.com/';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Unsubscribe link (must match the unsubscribe function and the Mailer app)
// ---------------------------------------------------------------------------
async function unsubToken(email: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(email.toLowerCase()));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function unsubUrl(email: string, token: string): string {
  return `${FN_BASE}/unsubscribe?e=${encodeURIComponent(email)}&t=${token}`;
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------
type Vars = { firstName: string; email: string; unsub: string };

// {{ name }} or {{ name | fallback }}: the same tag syntax the Mailer dashboard uses.
const TAG = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:\|([^{}]*))?\}\}/g;

function fillTags(text: string, vars: Vars, asHtml: boolean): string {
  const esc = (value: string) => (asHtml ? escapeHtml(value) : value);
  return text.replace(TAG, (match: string, name: string, fallback?: string) => {
    switch (name) {
      case 'first_name':
      case 'FIRST_NAME':
        return vars.firstName ? esc(vars.firstName) : (fallback ?? '').trim();
      case 'email':
        return esc(vars.email);
      case 'UNSUBSCRIBE_URL':
        return vars.unsub;
      default:
        return match;
    }
  });
}

/** A dashboard template written for the old offer (a discount code, or a pre-order) is not sent. */
function fitsReservationOffer(template: { subject: string | null; html: string | null } | null): boolean {
  if (!template?.html) return false;
  const text = `${template.subject ?? ''} ${template.html}`;
  return !/\{\{\s*DISCOUNT_(CODE|PERCENT)/.test(text) && !/pre-?order/i.test(text);
}

const DEFAULT_SUBJECT = "You're on the Minny launch list";

// Brand: green #33f2a0, black #0a0a0a. Tables + inline styles for email clients.
const DEFAULT_HTML = `
<div style="background:#0a0a0a;padding:32px 12px;font-family:Helvetica,Arial,sans-serif">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" width="100%" style="max-width:560px;margin:0 auto;background:#101410;border-radius:16px">
    <tr><td style="padding:34px 34px 6px">
      <div style="color:#33f2a0;font-weight:800;font-size:13px;letter-spacing:.16em;text-transform:uppercase">MINNY &middot; LAUNCH LIST</div>
      <h1 style="color:#ffffff;font-size:30px;line-height:1.15;margin:14px 0 0">You're on the list.</h1>
    </td></tr>
    <tr><td style="padding:14px 34px 4px;color:#d9ded9;font-size:15px;line-height:1.65">
      Hey {{first_name|there}}, thanks for signing up. We'll email you when Minny launches on Kickstarter.
    </td></tr>
    <tr><td style="padding:22px 34px 6px">
      <div style="padding:18px;text-align:center;border:2px dashed #33f2a0;border-radius:12px;color:#33f2a0;font-size:22px;font-weight:800">$5 now, $20 off later</div>
    </td></tr>
    <tr><td style="padding:14px 34px 0;color:#d9ded9;font-size:15px;line-height:1.65">
      Want the launch discount? Reserve yours for $5 and save $20 when we launch on Kickstarter. Fully refundable.
    </td></tr>
    <tr><td align="center" style="padding:18px 34px 4px">
      <a href="${SHOP_URL}" style="display:inline-block;background:#33f2a0;color:#0a0a0a;padding:13px 24px;border-radius:999px;font-weight:800;font-size:14px;text-decoration:none">Reserve Mine - $5</a>
    </td></tr>
    <tr><td style="padding:24px 34px 34px;text-align:center">
      <div style="border-top:1px solid #2a2f2b;padding-top:18px;color:#646b65;font-size:11px">Minny &middot; minnyapparel.com</div>
      <div style="margin-top:10px"><a href="{{UNSUBSCRIBE_URL}}" style="color:#646b65;font-size:11px;text-decoration:underline">Unsubscribe</a></div>
    </td></tr>
  </table>
</div>`;

async function sendEmail(to: string, subject: string, html: string, unsub: string) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    console.warn('RESEND_API_KEY not set — skipping email');
    return;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: FROM,
        to,
        subject,
        html,
        headers: {
          'List-Unsubscribe': `<${unsub}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });
    if (!res.ok) console.error('Resend error:', await res.text());
  } catch (error) {
    console.error('Resend request failed:', error);
  }
}

// ---------------------------------------------------------------------------
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email ?? '').trim().toLowerCase();
    const signupSource = body?.source === 'exit_popup' ? 'exit_popup' : 'newsletter';
    // Names are shown in the email and used in the code: keep them short and free of markup.
    const typedName = String(body?.first_name ?? '').replace(/[<>{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    // People often type their full name in the one name box: "Emily Smith" -> first "Emily", last "Smith".
    const firstName = typedName.split(' ')[0] ?? '';
    const typedLast = typedName.split(' ').slice(1).join(' ');

    if (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Invalid email format' }, 400);

    const inserted = await sb
      .from('subscribers')
      .insert([{ email, source: signupSource, ...(firstName ? { first_name: firstName } : {}), ...(typedLast ? { last_name: typedLast } : {}) }])
      .select('id, first_name, last_name, discount_code')
      .maybeSingle();

    const alreadySubscribed = inserted.error?.code === '23505';
    if (inserted.error && !alreadySubscribed) {
      console.error('Error saving subscriber:', inserted.error);
      return json({ error: 'Failed to save subscription' }, 500);
    }

    let row = inserted.data as { id: string; first_name: string | null; last_name: string | null; discount_code: string | null } | null;
    if (alreadySubscribed) {
      const existing = await sb.from('subscribers').select('id, first_name, last_name, discount_code').eq('email', email).limit(1).maybeSingle();
      row = existing.data as typeof row;
      if (row && firstName && !row.first_name) {
        await sb.from('subscribers').update({ first_name: firstName, ...(typedLast && !row.last_name ? { last_name: typedLast } : {}) }).eq('id', row.id);
        row.first_name = firstName;
        if (typedLast && !row.last_name) row.last_name = typedLast;
      }
    }

    // New subscribers always get the welcome email. Someone already on the list gets it again only when they
    // ask through the exit popup.
    if (!alreadySubscribed || signupSource === 'exit_popup') {
      const unsub = unsubUrl(email, await unsubToken(email, Deno.env.get('ADMIN_API_KEY') ?? ''));
      const vars: Vars = { firstName: firstName || row?.first_name || '', email, unsub };

      const templateKey = signupSource === 'exit_popup' ? 'exit_popup' : 'welcome';
      let template: { subject: string | null; html: string | null } | null = null;
      try {
        const { data } = await sb.from('email_templates').select('subject, html').eq('key', templateKey).maybeSingle();
        template = data as typeof template;
      } catch (_error) {
        template = null;
      }
      const custom = fitsReservationOffer(template) ? template : null;

      const subject = fillTags(custom?.subject || DEFAULT_SUBJECT, vars, false);
      const html = fillTags(custom?.html || DEFAULT_HTML, vars, true);
      await sendEmail(email, subject, html, unsub);
    }

    return json({
      message: alreadySubscribed ? 'You are already on the list!' : "Successfully subscribed! You're on the launch list.",
    });
  } catch (error) {
    console.error('Unexpected error:', error);
    return json({ error: 'Internal server error' }, 500);
  }
});
