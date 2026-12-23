# Praanavaidya: WordPress → Astro + Vercel migration report

Prepared 22 Dec 2026, branch `overall-testing`. Use it to check the site after the DNS switch.

**Status:** the site is ready to migrate, with one exception: the blog fixes (section 5) are still open by choice.

---

## 1. Quick post-migration check (run this first)

```sh
npm run verify:live                                   # checks https://www.praanavaidya.com
npm run verify:live -- https://<preview>.vercel.app   # the same checks on a Vercel preview
npm run verify:live -- --quick                        # tests 40 sitemap pages instead of all ~430
```

`scripts/verify-live.mjs` is read-only. It never sends a real lead. It checks:

| Area | What it checks |
|---|---|
| Sitemaps / pages | `sitemap_index.xml` and all 8 sitemaps load, and every listed URL returns 200 |
| Redirects | All 86 old WordPress URLs 301 to the right page; `/about-us` → `/about-us/` (308); unknown URLs → 404 |
| Old image URLs | `/wp-content/uploads/...` → `/images/...` (or the new `.webp`/`.jpg`), and anything else → blog host |
| Headers | Served by Vercel, HSTS, nosniff, X-Frame-Options, Referrer-Policy, CSP, 30-day image cache, `/favicon.ico` |
| Domain / SEO | praanavaidya.com → www (path kept), /sitemap.xml, every sitemap URL on www, http → https, robots.txt sitemap line, homepage canonical, no noindex, GTM present |
| Forms API | GET → 405, bot POST → 403, invalid phone → 400, spam-trap → 200 (not forwarded) |
| Blog | Blog REST API reachable (needed by every build); blog → main-site redirect (**WARN** until the blog fix) |

Before the switch, run against today's WordPress site: 11 pass, 19 fail (the Vercel-only checks). **After the switch, every check should pass except the one blog WARN.**

---

## 2. What was fixed

### Media (ffmpeg)
| | Before | After |
|---|---|---|
| Videos (43): 720p H.264, CRF 28, faststart | 1,062 MB | 219 MB |
| PNG/JPG images (241): WebP for pages, JPEG for share images | 99.7 MB | 25.4 MB |
| Favicon (was loaded twice per page) | 719 KB | 2–10 KB |
| Homepage weight (mobile) | 76 MB | 9 MB |
| Doctor page weight | 14 MB | 1.8 MB |
| Vercel static output | 1.5 GB | 578 MB |

- Every video has a poster image and `preload="none"`, so nothing downloads until it is played.
- The homepage hero loads only the desktop **or** the mobile video (`src/pages/index.astro`).
- Converted images keep their old URLs working through 301s (`src/data/image-redirects.json` and `scripts/vercel-postbuild.mjs`).

### Code
- **Links:**
  - 130 header and footer links now point straight at the final URLs.
  - 2 dead footer links (`/treatments/headache-migraine/`, `/treatment/rejuvenation-therapy/`) are fixed and redirected.
  - The fake `http://book-appointment-btn` link on 21 treatment pages is now `#`.
- **Enquiry API** (`src/pages/api/google-sheet-lead.ts`):
  - same-origin check (bots without an Origin header get 403)
  - server-side phone, name and email validation
  - 5 submissions per IP every 10 minutes
- **Job application form:** reads Apps Script's real reply. It no longer reports success when the submission failed.
- **Vercel headers** (`scripts/vercel-postbuild.mjs`, runs in `npm run build`):
  - security headers
  - 30-day cache for images, videos and fonts
  - redirects for old image URLs
- **Schema:** "PraanavaidyaAyurvedic" typo fixed and the dead site-search entry removed on 62 pages.
- **Accessibility** (Lighthouse 79–87 → 91–94):
  - labels for social icons, carousel buttons, city selects and 23 map iframes
  - an H1 on /our-services/
- **Popup copy:** the appointment popup's "discount / product launches" text is replaced with appointment copy.
- **Cleanup:**
  - removed `console.log` calls and dead WordPress form code
  - prefetch rules now use the new site's paths
  - added `rel="noopener"` to 152 links
  - added `/favicon.ico`
- **Dependencies:** `package-lock.json` is in sync again, so `npm ci` works. Astro is now 7.5.3.

---

## 3. Test results (before the switch)

| Test | Result |
|---|---|
| Production build | ✅ 555 pages, 327 posts from the blog API, 8 sitemaps |
| Live WordPress URLs kept | ✅ 422 / 424 (the 2 missing are blog posts, see section 5) |
| Redirect map | ✅ 86 redirects, no chains, no missing targets |
| Broken internal links (site pages) | ✅ none. The remaining ones are inside blog post content |
| Enquiry API (15 request tests) | ✅ blocks bots and foreign sites, validates, spam trap, rate limit |
| Browser tests (headless Chrome, leads intercepted) | ✅ appointment popup (desktop and mobile), Contact Us, job application, hero video choice, no JS errors |
| Lighthouse SEO | ✅ 92–100 |

---

## 4. Checklist

### Before the switch
- [ ] Merge the PR and let Vercel deploy.
- [ ] Vercel plan is **Pro** (commercial site).
- [ ] Settings → Build Command is `npm run build`. Not `astro build`, which would skip the headers and image redirects.
- [ ] Environment variables (Production and Preview): `APPS_SCRIPT_URL_PRAANAVAIDYA`, `DECENTCARE_WEBHOOK_URL_PRAANAVAIDYA`.
- [ ] `npm run verify:live -- https://<preview>.vercel.app` passes, apart from the domain checks (those run on production only) and the blog WARN.
- [ ] On the preview, submit each form once **for real**:
  - appointment popup → email/Sheet row arrives, and the lead appears in DecentCare
  - Contact Us → email/Sheet row arrives
  - job application → application arrives
- [ ] Click through the menus, popup and carousels on a real iPhone and Android phone.
- [ ] Lower the DNS TTL to about 5 minutes, one day ahead.

### Switch
- [ ] Vercel → Domains: add `praanavaidya.com` and `www.praanavaidya.com` — **www is primary**; `praanavaidya.com` redirects (308) to `www.praanavaidya.com`.
- [ ] Change the DNS records to the values Vercel shows. **Leave `blog.praanavaidya.com` pointing at Hostinger.**
- [ ] Wait for Vercel to issue the SSL certificate.

### Right after
- [ ] `npm run verify:live` → all PASS except the blog WARN.
- [ ] One real enquiry from the live domain.
- [ ] Google Search Console: submit `https://www.praanavaidya.com/sitemap_index.xml` (also served as `/sitemap.xml`).
- [ ] GTM / GA4 real-time view shows visits; the Meta pixel fires.
- [ ] Publish or update a test post on the blog, and check that Vercel rebuilds and the post appears. This needs the Vercel Deploy Hook URL in the blog's `wp-config.php` (`PV_BUILD_HOOK_URL`).

### First 2–4 weeks
- [ ] Search Console → Pages: watch for new 404s and add redirects to `src/data/redirects.json` if needed.
- [ ] Keep the old WordPress hosting for the main domain until then. **Rollback = point DNS back.**

---

## 5. Still open

### Blog (deliberately not done yet)
1. **Duplicate content:** blog.praanavaidya.com serves all ~328 posts publicly (indexable, self-canonical, own sitemap). Fix: a mu-plugin on the blog that 301s public pages to praanavaidya.com, keeping wp-admin, wp-json and uploads working. Also turn off Yoast XML sitemaps on the blog.
2. **Post SEO tags come from the blog's Yoast:**
   - author "admin"
   - `og:site_name` "blog.praanavaidya.com"
   - no og:image
   - organization-name typo
   - schema image URLs on `praanavaidya.com/wp-content/...`

   Fix: in `src/lib/wordpress.ts`, prefer `post-seo.json`, keep image URLs on the blog host, and set the correct site name and author.
3. **2 live posts not on the blog:** `/shirobasti-treatment/` and `/dhoomapana-therapy/`. Re-publish them on the blog, or redirect them.
4. **`/feed/` (RSS) is a 404.**
5. **Inside post content:**
   - `/contact` links in 41 posts (2 redirect hops)
   - a 404 link to `/doctors/dr-sharanbasappa/`
   - two URLs glued together in `/ayurvedic-treatment-for-back-pain-in-bangalore/`
6. **Blog archives:**
   - `/blogs/page/N/` canonicals point to page 1, and the pages share duplicate titles
   - duplicate category archives (fissure, thyroid)
   - a dead `via.placeholder.com` image fallback
   - 11 posts with 2 H1s

### Owner actions
- **DecentCare** (excluded from this work): rotate the webhook token committed in `src/config/forms.ts` (it's in git history), and remove the fallback. Its API route still accepts posts without an Origin header.
- **Delete unused files in `public/`** (about 270 MB, nothing references them):
  - `dr talks about cancer.mp4`, `dr talks about gastric.webm`, `dr talks about headache.mp4`
  - `dr talks about joint pain.mp4`, `dr talks about thyroid.mp4`, `dr tlaks about pcos.mp4`
  - `genaral patient talk.mp4`, `knee and body pain patient talk.mp4`, `piles dr talks.mp4`
  - `scalp psorioasis patient talk.mp4`, `dr nikhil.png`
- **Vercel Firewall:** add a rate-limit rule on `/api/*`. The built-in limit is per instance and best-effort.
- **Design:** white text on the brand blue `#0595C4` is 3.44:1 contrast, below the WCAG 4.5:1 minimum. A slightly darker blue (around `#037DA6`) would pass.
- **Performance:** scores are still 32–48 on mobile. Images and videos are no longer the problem. JavaScript is:
  - DecentCare's fingerprint script (about 2 s)
  - homepage inline carousel scripts
  - GTM, Meta pixel and Clarity
- **npm audit:** remaining advisories are inside Vercel's build tooling (`@vercel/nft` → `tar`, `@vercel/routing-utils` → `path-to-regexp`). They aren't shipped to visitors. Recheck when `@astrojs/vercel` updates.
