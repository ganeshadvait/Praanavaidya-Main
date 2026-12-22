// Runs after `astro build` (see package.json "build"). Edits .vercel/output/config.json, which the
// Astro Vercel adapter writes itself (it does not merge the routes/headers of a vercel.json).
//
// 1. Security + cache headers for every static file.
// 2. Old image URLs keep working after the move from WordPress:
//    - /images/<old>.png|jpg that were converted to .webp/.jpg      -> 301 to the new file
//    - /wp-content/uploads/<path> of a file this site has           -> 301 to /images/<path> (or its new name)
//    - /wp-content/uploads/<anything else> (blog post images)      -> 301 to the same file on blog.praanavaidya.com
//
// All routes go before the "filesystem" handle; header routes use `continue: true`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const configFile = path.join(root, '.vercel/output/config.json');
const staticDir = path.join(root, '.vercel/output/static');
if (!fs.existsSync(configFile)) {
  console.warn('[vercel-postbuild] .vercel/output/config.json not found, skipped');
  process.exit(0);
}
const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const routes = config.routes; // written fresh by every `astro build`
const BLOG = 'https://blog.praanavaidya.com';

// ---------- 1. headers
const security = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)',
  // Only directives that cannot break GTM / Meta pixel / DecentCare / Google Maps embeds.
  'Content-Security-Policy': "upgrade-insecure-requests; frame-ancestors 'self'",
};
// Files in public/ keep their names when they change, so cache them for a while, not forever.
const media = 'public, max-age=2592000, stale-while-revalidate=86400'; // 30 days
const scripts = 'public, max-age=3600, stale-while-revalidate=86400'; // 1 hour
const headerRoutes = [
  { src: '^/(.*)$', headers: security, continue: true },
  { src: '^/(?:images|videos|fonts)/(.*)$', headers: { 'Cache-Control': media }, continue: true },
  { src: '^/(?:favicon\\.ico|favicon-[^/]+\\.png|apple-touch-icon\\.png)$', headers: { 'Cache-Control': media }, continue: true },
  { src: '^/assets/(.*)$', headers: { 'Cache-Control': scripts }, continue: true },
];

// ---------- 2. old image URLs
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const redirect = (src, location) => ({ src, headers: { Location: location }, status: 301 });

const renamed = JSON.parse(fs.readFileSync(path.join(root, 'src/data/image-redirects.json'), 'utf8')); // "/images/x.png": "/images/x.webp"
const imageRoutes = [];
for (const [from, to] of Object.entries(renamed)) {
  const rel = from.replace(/^\/images\//, '');
  imageRoutes.push(redirect(`^/(?:images|wp-content/uploads)/${esc(rel)}$`, to));
}
// files this site has under /images, grouped per folder into one route each
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const byDir = new Map();
for (const f of walk(path.join(staticDir, 'images'))) {
  const rel = path.relative(path.join(staticDir, 'images'), f).split(path.sep).join('/');
  const dir = path.posix.dirname(rel);
  if (!byDir.has(dir)) byDir.set(dir, []);
  byDir.get(dir).push(path.posix.basename(rel));
}
for (const [dir, names] of [...byDir].sort()) {
  imageRoutes.push(redirect(`^/wp-content/uploads/(${esc(dir)}/(?:${names.map(esc).join('|')}))$`, '/images/$1'));
}
imageRoutes.push(redirect('^/wp-content/uploads/(.*)$', `${BLOG}/wp-content/uploads/$1`));

const at = routes.findIndex((r) => r.handle === 'filesystem');
if (at === -1) throw new Error('[vercel-postbuild] no "filesystem" handle in config.json');
routes.splice(at, 0, ...headerRoutes, ...imageRoutes);
fs.writeFileSync(configFile, JSON.stringify(config, null, '\t'));
console.log(`[vercel-postbuild] added ${headerRoutes.length} header routes and ${imageRoutes.length} old-image redirect routes`);
