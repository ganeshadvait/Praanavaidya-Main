/**
 * Checks and helpers shared by the lead proxy routes:
 *   /api/google-sheet-lead/  -> Google Apps Script (enquiry email / Sheet row)
 *   /api/decentcare-lead/    -> DecentCare website-form webhook
 * Files starting with "_" in src/pages are not routes.
 */

export const TIMEOUT_MS = 10_000;
const MAX_FIELD = 2000;

export type Fields = Record<string, string>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

/** Only this site's own pages may post. Returns an error response, or null when allowed. */
export function checkOrigin(request: Request, url: URL): Response | null {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== url.host) return json({ ok: false, error: 'forbidden' }, 403);
    } catch {
      return json({ ok: false, error: 'forbidden' }, 403);
    }
  }
  return null;
}

/**
 * Stricter than checkOrigin: the request must come from this site's own pages. Browsers always
 * send an Origin header on a POST made with fetch(), so a missing Origin means a script/bot
 * (curl, etc.) and is refused. Returns an error response, or null when allowed.
 */
export function requireSameOrigin(request: Request, url: URL): Response | null {
  const origin = request.headers.get('origin');
  if (!origin) {
    // some privacy tools strip Origin; accept them only when the browser says it is same-origin
    return request.headers.get('sec-fetch-site') === 'same-origin' ? null : json({ ok: false, error: 'forbidden' }, 403);
  }
  return checkOrigin(request, url);
}

/**
 * Best-effort rate limit per client IP (per serverless instance, so not exact across instances).
 * For a hard limit add a Vercel Firewall rate-limit rule on /api/*.
 */
const hits = new Map<string, number[]>();
export function rateLimited(request: Request, max = 5, windowMs = 10 * 60_000): boolean {
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  if (!ip) return false;
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > windowMs) hits.delete(k);
  return recent.length > max;
}

/** Reads a JSON or form-encoded body into trimmed string fields. */
export async function readFields(request: Request): Promise<Fields> {
  const type = request.headers.get('content-type') || '';
  const out: Fields = {};
  if (type.includes('application/json')) {
    const data = await request.json().catch(() => null);
    if (data && typeof data === 'object') {
      for (const [k, v] of Object.entries(data)) if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
    }
  } else {
    const data = await request.formData().catch(() => null);
    data?.forEach((v, k) => { if (typeof v === 'string') out[k] = v; });
  }
  for (const k of Object.keys(out)) out[k] = out[k].trim().slice(0, MAX_FIELD);
  return out;
}

/** Names of required fields that are missing or empty. */
export function missing(fields: Fields, required: string[]): string[] {
  return required.filter((k) => !fields[k]);
}

export interface ForwardResult {
  ok: boolean;
  status: number;
  body: string;
}

/** POST to an upstream service with a timeout; never throws. */
export async function forward(target: string, init: RequestInit, label: string): Promise<ForwardResult> {
  try {
    const res = await fetch(target, { ...init, method: 'POST', redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = await res.text();
    if (!res.ok) console.error(`[${label}] upstream responded ${res.status}: ${body.slice(0, 300)}`);
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    console.error(`[${label}] upstream request failed:`, err);
    return { ok: false, status: 504, body: '' };
  }
}

/** Upstream body as JSON when it is JSON, else as text (trimmed). */
export function parseBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return body.slice(0, 1000);
  }
}
