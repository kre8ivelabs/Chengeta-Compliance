import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { MARKETING_PAGES, type MarketingPage } from '../src/features/marketing/pages';
import { indexable, loadSiteConfig } from '../site/src/config';

/**
 * Build step for the public website. After `vite build` it writes:
 *  - one HTML file per public page (dist/<path>/index.html) whose head already
 *    carries that page's title, description, robots, canonical and Open Graph
 *    tags, so crawlers and link previews do not depend on JavaScript;
 *  - dist/app-shell.html: the same app with a neutral, noindex head, for the
 *    host to serve for every other route (the signed-in application);
 *  - robots.txt and, for an indexable production build, sitemap.xml.
 *
 * A build is indexable only with VITE_SITE_ENV=production and VITE_SITE_URL
 * set. Any other build is noindex everywhere and robots.txt disallows all.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function siteSeoPlugin(): Plugin {
  let outDir = 'dist';
  let mode = 'production';
  let root = process.cwd();
  return {
    name: 'chengeta-site-seo',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
      mode = c.mode;
      root = c.root;
    },
    closeBundle() {
      const env = loadEnv(mode, root, 'VITE_SITE_');
      // Same variables as src/features/marketing/siteConfig.ts, without the VITE_ prefix.
      const siteEnv = Object.fromEntries(Object.entries(env).map(([k, v]) => [k.replace(/^VITE_/, ''), v]));
      siteEnv.SITE_APP_URL = siteEnv.SITE_URL;
      let config;
      try {
        config = loadSiteConfig(siteEnv);
      } catch (e) {
        // A production website must not ship with a broken configuration.
        if (siteEnv.SITE_ENV === 'production') this.error((e as Error).message);
        this.warn(`Website configuration is invalid, building as not indexable: ${(e as Error).message}`);
        config = loadSiteConfig({});
      }
      const live = indexable(config);
      const base = config.siteUrl;
      const template = readFileSync(join(outDir, 'index.html'), 'utf8');
      const headFor = (p: MarketingPage | null) => {
        const robots = live && p?.indexable ? 'index, follow' : 'noindex, nofollow';
        if (!p) return `<title>CHENGETA Compliance</title>\n    <meta name="robots" content="${robots}" />`;
        const url = base ? `${base}${p.path}` : null;
        const tags = [
          `<title>${esc(p.title)}</title>`,
          `<meta name="description" content="${esc(p.description)}" />`,
          `<meta name="robots" content="${robots}" />`,
          url && `<link rel="canonical" href="${esc(url)}" />`,
          `<meta property="og:type" content="website" />`,
          `<meta property="og:site_name" content="CHENGETA TECHNOLOGIES" />`,
          `<meta property="og:title" content="${esc(p.title)}" />`,
          `<meta property="og:description" content="${esc(p.description)}" />`,
          url && `<meta property="og:url" content="${esc(url)}" />`,
          base && `<meta property="og:image" content="${esc(base)}/og-image.png" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
          `<meta name="twitter:title" content="${esc(p.title)}" />`,
          `<meta name="twitter:description" content="${esc(p.description)}" />`,
        ].filter(Boolean);
        return tags.join('\n    ');
      };
      const render = (p: MarketingPage | null) =>
        template
          .replace(/<title>[\s\S]*?<\/title>/, '')
          .replace(/\s*<meta name="description"[^>]*>/, '')
          .replace('</head>', `    ${headFor(p)}\n  </head>`);

      for (const page of Object.values(MARKETING_PAGES)) {
        const dir = page.path === '/' ? outDir : join(outDir, page.path);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'index.html'), render(page));
      }
      writeFileSync(join(outDir, 'app-shell.html'), render(null));

      const robots = live
        ? ['User-agent: *', 'Allow: /', ...['/dashboard', '/fleet/', '/compliance/', '/admin/', '/control-centre', '/onboarding', '/register/verify', '/verify-email', '/invitation', '/reset-password'].map((d) => `Disallow: ${d}`), '', `Sitemap: ${base}/sitemap.xml`, '']
        : ['# Not a production build: nothing here should be indexed.', 'User-agent: *', 'Disallow: /', ''];
      writeFileSync(join(outDir, 'robots.txt'), robots.join('\n'));
      if (live) {
        const urls = Object.values(MARKETING_PAGES)
          .filter((p) => p.indexable)
          .map((p) => `  <url><loc>${esc(`${base}${p.path}`)}</loc></url>`);
        writeFileSync(join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
      }
    },
  };
}
