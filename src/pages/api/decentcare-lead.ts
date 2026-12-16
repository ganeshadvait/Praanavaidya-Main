/**
 * POST /api/decentcare-lead/ — forwards a lead to DecentCare's website-form webhook.
 * The browser sends exactly DecentCare's payload, and it is forwarded unchanged:
 *   { name, phone, page_url, page_title, anonymous_id, session_id, website }
 * Required: name, phone, page_url. DecentCare's status and reply are passed back to the browser,
 * so they show in DevTools.
 */
import type { APIRoute } from 'astro';
import { forms, usingDecentcarePlaceholder } from '@/config/forms';
import { checkOrigin, readFields, missing, forward, json, parseBody } from './_shared';

export const prerender = false;

const DECENTCARE_FIELDS = ['name', 'phone', 'page_url', 'page_title', 'anonymous_id', 'session_id', 'website'] as const;

export const POST: APIRoute = async ({ request, url }) => {
  const blocked = checkOrigin(request, url);
  if (blocked) return blocked;

  const f = await readFields(request);
  const gaps = missing(f, ['name', 'phone', 'page_url']);
  if (gaps.length) return json({ ok: false, error: `missing: ${gaps.join(', ')}` }, 400);

  // exactly the 7 spec fields, values as received
  const payload: Record<string, string> = {};
  for (const k of DECENTCARE_FIELDS) payload[k] = f[k] ?? '';

  if (usingDecentcarePlaceholder) console.warn('[decentcare-lead] using the fallback webhook URL from src/config/forms.ts; set DECENTCARE_WEBHOOK_URL_PRAANAVAIDYA');
  const res = await forward(
    forms.decentcareWebhookUrl,
    { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) },
    'decentcare-lead',
  );
  // pass DecentCare's own status and reply through (a failed connection becomes 504)
  return json({ ok: res.ok, status: res.status, decentcare: parseBody(res.body) }, res.status || 502);
};

export const ALL: APIRoute = () => json({ ok: false, error: 'method not allowed' }, 405);
