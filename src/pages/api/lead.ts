/**
 * Lead proxy: every enquiry form on the site posts here, and this forwards it server-side to
 *   1. Google Apps Script — the existing enquiry email / sheet (unchanged payload), and
 *   2. DecentCare — lead tracking webhook (JSON, see their spec).
 * The external URLs live in src/config/forms.ts / environment variables, never in the browser.
 *
 * Request (form-encoded or JSON):
 *   form_type, full_name, country_code, phone_number, email, message,
 *   page_url, page_title, anonymous_id, session_id, website (honeypot, normally empty)
 * Response: { ok: boolean }
 */
import type { APIRoute } from 'astro';
import { forms, usingDecentcarePlaceholder } from '@/config/forms';

export const prerender = false;

const TIMEOUT_MS = 10_000;
const MAX_FIELD = 2000;

type Lead = Record<string, string>;

async function readBody(request: Request): Promise<Lead> {
  const type = request.headers.get('content-type') || '';
  const out: Lead = {};
  if (type.includes('application/json')) {
    const json = await request.json().catch(() => ({}));
    for (const [k, v] of Object.entries(json ?? {})) if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
  } else {
    const data = await request.formData().catch(() => null);
    data?.forEach((v, k) => { if (typeof v === 'string') out[k] = v; });
  }
  for (const k of Object.keys(out)) out[k] = out[k].trim().slice(0, MAX_FIELD);
  return out;
}

/** "10 digits or with +91": Indian numbers as 10 digits, other countries with their code. */
function normalisePhone(countryCode: string, phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const code = (countryCode || '+91').replace(/[^\d+]/g, '') || '+91';
  if (code === '+91') return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return `${code}${digits}`;
}

async function post(url: string, init: RequestInit): Promise<boolean> {
  try {
    const res = await fetch(url, { ...init, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) console.error(`[lead] ${new URL(url).host} responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.ok;
  } catch (err) {
    console.error(`[lead] ${new URL(url).host} failed:`, err);
    return false;
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export const POST: APIRoute = async ({ request, url }) => {
  // only accept posts from this site's own pages
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== url.host) return json({ ok: false, error: 'forbidden' }, 403);

  const lead = await readBody(request);
  const name = lead.full_name || lead.name || '';
  const phone = normalisePhone(lead.country_code, lead.phone_number || lead.phone || '');
  const pageUrl = lead.page_url || request.headers.get('referer') || '';
  if (!name || phone.replace(/\D/g, '').length < 7 || !pageUrl) {
    return json({ ok: false, error: 'name, phone and page_url are required' }, 400);
  }
  const honeypot = lead.website || '';

  // 1) existing enquiry email via Google Apps Script — same fields as before
  const appsScript = honeypot
    ? Promise.resolve(true) // spam-trap filled: don't email it
    : post(forms.appsScriptUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          form_type: lead.form_type || 'book_appointment',
          full_name: name,
          country_code: lead.country_code || '+91',
          phone_number: lead.phone_number || lead.phone || '',
          email: lead.email || '',
          message: lead.message || '',
          page_url: pageUrl,
        }),
      });

  // 2) DecentCare lead tracking
  if (usingDecentcarePlaceholder) console.warn('[lead] DecentCare webhook is the placeholder URL; set DECENTCARE_WEBHOOK_URL_PRAANAVAIDYA');
  const decentcare = post(forms.decentcareWebhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name,
      phone,
      page_url: pageUrl,
      page_title: lead.page_title || '',
      anonymous_id: lead.anonymous_id || '',
      session_id: lead.session_id || '',
      website: honeypot,
    }),
  });

  const [emailOk, decentcareOk] = await Promise.all([appsScript, decentcare]);
  // The enquiry email is what the hospital acts on; DecentCare is additional tracking.
  return json({ ok: emailOk, decentcare: decentcareOk }, emailOk ? 200 : 502);
};

export const ALL: APIRoute = () => json({ ok: false, error: 'method not allowed' }, 405);
