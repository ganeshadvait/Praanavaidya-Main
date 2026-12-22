/**
 * POST /api/google-sheet-lead/ — forwards an enquiry to the hospital's Google Apps Script
 * (enquiry email / Sheet row). Same fields the forms always sent:
 *   form_type, full_name, country_code, phone_number, email, message, page_url
 * plus `website` (honeypot): when it is filled the lead is not emailed.
 */
import type { APIRoute } from 'astro';
import { forms } from '@/config/forms';
import { requireSameOrigin, rateLimited, readFields, missing, forward, json } from './_shared';

export const prerender = false;

const SHEET_FIELDS = ['form_type', 'full_name', 'country_code', 'phone_number', 'email', 'message', 'page_url'];

export const POST: APIRoute = async ({ request, url }) => {
  // only this site's own pages may post (a missing Origin = script/bot)
  const blocked = requireSameOrigin(request, url);
  if (blocked) return blocked;
  if (rateLimited(request)) return json({ ok: false, error: 'too many requests' }, 429);

  const f = await readFields(request);
  const gaps = missing(f, ['full_name', 'phone_number', 'page_url']);
  if (gaps.length) return json({ ok: false, error: `missing: ${gaps.join(', ')}` }, 400);

  // basic server-side validation (the browser checks too, but bots skip the browser)
  const digits = f.phone_number.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return json({ ok: false, error: 'invalid phone_number' }, 400);
  if (f.full_name.length > 100) return json({ ok: false, error: 'invalid full_name' }, 400);
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return json({ ok: false, error: 'invalid email' }, 400);

  // spam trap filled: answer success so bots learn nothing, but don't email it
  if (f.website) return json({ ok: true });

  const body = new URLSearchParams();
  for (const k of SHEET_FIELDS) body.set(k, f[k] ?? '');
  if (!body.get('form_type')) body.set('form_type', 'book_appointment');
  if (!body.get('country_code')) body.set('country_code', '+91');

  const res = await forward(
    forms.appsScriptUrl,
    { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body },
    'google-sheet-lead',
  );
  return json({ ok: res.ok }, res.ok ? 200 : 502);
};

export const ALL: APIRoute = () => json({ ok: false, error: 'method not allowed' }, 405);
