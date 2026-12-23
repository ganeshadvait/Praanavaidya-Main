// Post-migration check of the live site (or a Vercel preview URL).
//
//   npm run verify:live                                  -> checks https://www.praanavaidya.com
//   npm run verify:live -- https://my-preview.vercel.app -> checks a preview deployment
//   add --quick to test only 40 sitemap URLs instead of all
//
// Read-only: it never submits a real lead (API checks use requests the server rejects before
// forwarding anything, or the spam-trap field, which is never forwarded).
import fs from 'node:fs';

const args = process.argv.slice(2);
const BASE = (args.find((a) => a.startsWith('http')) || 'https://www.praanavaidya.com').replace(/\/$/, '');
const QUICK = args.includes('--quick');
const isProd = /^https:\/\/www\.praanavaidya\.com$/.test(BASE);
const redirects = JSON.parse(fs.readFileSync(new URL('../src/data/redirects.json', import.meta.url), 'utf8'));
const imageRedirects = JSON.parse(fs.readFileSync(new URL('../src/data/image-redirects.json', import.meta.url), 'utf8'));

const results = [];
const check = (group, name, pass, info = '', warn = false) => results.push({ group, name, pass, info, warn });
const get = (url, opts = {}) => fetch(url, { redirect: 'manual', headers: { 'user-agent': 'praanavaidya-verify' }, signal: AbortSignal.timeout(30000), ...opts });
const loc = (r) => (r.headers.get('location') || '').replace(BASE, '');
async function pool(items, n, fn) { const q = [...items]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

console.log(`Checking ${BASE}${QUICK ? ' (quick)' : ''} …\n`);

// 1. sitemaps + every listed page returns 200
let urls = [];
{
  const r = await get(`${BASE}/sitemap_index.xml`);
  const xml = await r.text();
  const maps = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  check('Sitemaps', 'sitemap_index.xml loads with 8 sitemaps', r.status === 200 && maps.length >= 8, `HTTP ${r.status}, ${maps.length} sitemaps`);
  for (const m of maps) {
    const s = await get(m.replace('https://www.praanavaidya.com', BASE));
    const body = await s.text();
    urls.push(...[...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((x) => x[1]));
    if (s.status !== 200) check('Sitemaps', m, false, `HTTP ${s.status}`);
  }
  check('Sitemaps', 'URLs listed', urls.length > 400, `${urls.length} URLs`);
  const sm = await get(`${BASE}/sitemap.xml`);
  check('Sitemaps', '/sitemap.xml loads (same index)', sm.status === 200 && /<sitemapindex/.test(await sm.text()), `HTTP ${sm.status}`);
  const offHost = urls.filter((u) => !u.startsWith('https://www.praanavaidya.com/'));
  check('Sitemaps', 'Every sitemap URL is https://www.praanavaidya.com/…', urls.length > 0 && offHost.length === 0, urls.length ? offHost.slice(0, 5).join(' ') : 'no URLs to check');
}
{
  const list = QUICK ? urls.filter((_, i) => i % Math.ceil(urls.length / 40) === 0) : urls;
  const bad = [];
  await pool(list, 8, async (u) => {
    const r = await get(u.replace('https://www.praanavaidya.com', BASE)).catch((e) => ({ status: 'ERR ' + e.message }));
    if (r.status !== 200) bad.push(`${u} -> ${r.status}${r.headers?.get?.('location') ? ' ' + r.headers.get('location') : ''}`);
  });
  check('Pages', `All ${list.length} sitemap URLs return 200`, list.length > 0 && bad.length === 0, list.length ? bad.slice(0, 10).join('\n      ') : 'no URLs to check');
}

// 2. redirects
{
  const bad = [];
  await pool(Object.entries(redirects), 8, async ([from, to]) => {
    const r = await get(BASE + from);
    if (r.status !== 301 || loc(r) !== to) bad.push(`${from} -> ${r.status} ${loc(r)} (expected 301 ${to})`);
  });
  check('Redirects', `All ${Object.keys(redirects).length} old WordPress URLs 301 to the new page`, bad.length === 0, bad.slice(0, 10).join('\n      '));
  const r1 = await get(`${BASE}/about-us`);
  check('Redirects', 'Missing trailing slash -> 308 to /about-us/', r1.status === 308 && loc(r1) === '/about-us/', `${r1.status} ${loc(r1)}`);
  const r2 = await get(`${BASE}/this-page-does-not-exist-xyz/`);
  check('Redirects', 'Unknown URL returns the 404 page with status 404', r2.status === 404, `HTTP ${r2.status}`);
}

// 3. old image URLs
{
  const [renamedFrom, renamedTo] = Object.entries(imageRedirects)[0];
  const tests = [
    [renamedFrom.replace('/images/', '/wp-content/uploads/'), renamedTo, 'old upload URL of a converted image -> new file'],
    [renamedFrom, renamedTo, 'old /images/ .png URL -> converted .webp/.jpg'],
    ['/wp-content/uploads/2026/02/nabh-logo.avif', '/images/2026/02/nabh-logo.avif', 'old upload URL -> /images/ copy'],
    ['/wp-content/uploads/2026/11/21-Day-Panchakarma-Treatment.png', 'https://blog.praanavaidya.com/wp-content/uploads/2026/11/21-Day-Panchakarma-Treatment.png', 'blog post image (not on this site) -> blog host'],
  ];
  for (const [from, to, name] of tests) {
    const r = await get(BASE + from);
    check('Old images', name, r.status === 301 && loc(r) === to, `${from} -> ${r.status} ${loc(r)}`);
  }
  const t = await get(BASE + renamedTo);
  check('Old images', 'converted image itself loads', t.status === 200, `${renamedTo} -> ${t.status}`);
}

// 4. headers, HTTPS, domain
{
  const r = await get(`${BASE}/`);
  const h = (k) => r.headers.get(k) || '';
  check('Headers', 'Served by Vercel', /vercel/i.test(h('server')) || !!h('x-vercel-id'), `server: ${h('server')}`);
  check('Headers', 'HSTS (Strict-Transport-Security)', !!h('strict-transport-security'), h('strict-transport-security'));
  check('Headers', 'X-Content-Type-Options: nosniff', h('x-content-type-options') === 'nosniff');
  check('Headers', 'X-Frame-Options: SAMEORIGIN', h('x-frame-options') === 'SAMEORIGIN');
  check('Headers', 'Referrer-Policy set', !!h('referrer-policy'), h('referrer-policy'));
  check('Headers', 'Content-Security-Policy (frame-ancestors)', /frame-ancestors/.test(h('content-security-policy')), h('content-security-policy'));
  const img = await get(`${BASE}/images/2026/02/nabh-logo.avif`);
  check('Headers', 'Images cached 30 days', /max-age=2592000/.test(img.headers.get('cache-control') || ''), img.headers.get('cache-control'));
  const fav = await get(`${BASE}/favicon.ico`);
  check('Headers', '/favicon.ico exists', fav.status === 200, `HTTP ${fav.status}`);
  const robots = await (await get(`${BASE}/robots.txt`)).text();
  check('SEO', 'robots.txt points to sitemap_index.xml', /Sitemap: https:\/\/www\.praanavaidya\.com\/sitemap_index\.xml/.test(robots));
  const home = await r.text();
  check('SEO', 'Homepage canonical is https://www.praanavaidya.com/', /<link rel="canonical" href="https:\/\/www\.praanavaidya\.com\/"/.test(home));
  check('SEO', 'Homepage has no noindex', !/<meta name="robots" content="[^"]*noindex/.test(home));
  check('SEO', 'Google Tag Manager present', /GTM-TNRHSLB7/.test(home));
  if (isProd) {
    const apex = await get('https://praanavaidya.com/contact-us/');
    check('Domain', 'praanavaidya.com redirects to www (path kept)', [301, 308].includes(apex.status) && /^https:\/\/www\.praanavaidya\.com\/contact-us\/?$/.test(apex.headers.get('location') || ''), `${apex.status} ${apex.headers.get('location')}`);
    const http = await get('http://www.praanavaidya.com/');
    check('Domain', 'http:// redirects to https://', [301, 308].includes(http.status) && /^https:/.test(http.headers.get('location') || ''), `${http.status} ${http.headers.get('location')}`);
  }
}

// 5. enquiry form API (no real lead is sent)
{
  const api = `${BASE}/api/google-sheet-lead/`;
  const form = (o) => new URLSearchParams(o).toString();
  const ct = { 'content-type': 'application/x-www-form-urlencoded' };
  const g = await get(api);
  check('Forms API', 'GET is refused (405)', g.status === 405, `HTTP ${g.status}`);
  const bot = await get(api, { method: 'POST', headers: ct, body: form({ full_name: 'Verify', phone_number: '9876543210', page_url: 'x' }) });
  check('Forms API', 'POST without Origin (bot) is refused (403)', bot.status === 403, `HTTP ${bot.status}`);
  const bad = await get(api, { method: 'POST', headers: { ...ct, origin: BASE }, body: form({ full_name: 'Verify', phone_number: '12', page_url: 'x' }) });
  check('Forms API', 'Invalid phone is rejected (400)', bad.status === 400, `HTTP ${bad.status}`);
  const trap = await get(api, { method: 'POST', headers: { ...ct, origin: BASE }, body: form({ full_name: 'Verify', phone_number: '9876543210', page_url: 'x', website: 'verify-script' }) });
  check('Forms API', 'Spam-trap submission answered OK and not forwarded', trap.status === 200, `HTTP ${trap.status}`);
}

// 6. blog subdomain (pending: fixed by the blog redirect plugin)
{
  const b = await get('https://blog.praanavaidya.com/5-types-of-panchakarma/').catch(() => null);
  check('Blog', 'blog.praanavaidya.com posts 301 to praanavaidya.com (avoids duplicate content)', b && b.status === 301 && /^https:\/\/praanavaidya\.com\//.test(b.headers.get('location') || ''), b ? `${b.status} ${b.headers.get('location') || ''}` : 'unreachable', true);
  const api = await get('https://blog.praanavaidya.com/wp-json/wp/v2/posts?per_page=1&_fields=id').catch(() => null);
  check('Blog', 'Blog REST API reachable (needed by every site build)', api && api.status === 200, api ? `HTTP ${api.status}` : 'unreachable');
}

// report
let fails = 0, warns = 0, group = '';
for (const r of results) {
  if (r.group !== group) { group = r.group; console.log(`\n${group}`); }
  const mark = r.pass ? 'PASS' : r.warn ? 'WARN' : 'FAIL';
  if (!r.pass) r.warn ? warns++ : fails++;
  console.log(`  ${mark}  ${r.name}${r.info && !r.pass ? `\n      ${r.info}` : r.info && r.pass ? `  (${r.info})` : ''}`);
}
console.log(`\n${results.length - fails - warns} passed, ${fails} failed, ${warns} warnings`);
process.exit(fails ? 1 : 0);
