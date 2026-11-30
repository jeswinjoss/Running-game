import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (name) => fileURLToPath(new URL(name, import.meta.url));

/**
 * SEO helper. Set the public address of the deployed game when you build and the build will:
 *  - add <link rel="canonical">, og:url, og:image and twitter:image (these must be absolute URLs)
 *  - write sitemap.xml and point robots.txt at it
 *
 *   SITE_URL=https://templerunner.online/ npm run build            (macOS / Linux)
 *   $env:SITE_URL="https://templerunner.online/"; npm run build    (Windows PowerShell)
 *
 * Without SITE_URL everything still works, those absolute-URL tags are just left out.
 */
const rawSite = (process.env.SITE_URL || '').trim();
const SITE = rawSite ? rawSite.replace(/\/+$/, '') + '/' : '';

const seoPlugin = () => ({
  name: 'temple-runner-seo',
  transformIndexHtml(html, ctx) {
    const file = (ctx.filename || '').replace(/\\/g, '/').split('/').pop();
    const pageUrl = SITE + (file === 'about.html' ? 'about.html' : '');
    const tags = SITE
      ? [
          `<link rel="canonical" href="${pageUrl}" />`,
          `<meta property="og:url" content="${pageUrl}" />`,
          `<meta property="og:image" content="${SITE}og-image.jpg" />`,
          `<meta name="twitter:image" content="${SITE}og-image.jpg" />`,
        ].join('\n  ')
      : '';
    return html.replace('<!--SEO_URLS-->', tags);
  },
  generateBundle() {
    const lastmod = new Date().toISOString().slice(0, 10);
    if (SITE) {
      this.emitFile({
        type: 'asset', fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          [['', '1.0', 'weekly'], ['about.html', '0.7', 'monthly']]
            .map(([p, pr, cf]) => `  <url><loc>${SITE}${p}</loc><lastmod>${lastmod}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join('\n') +
          `\n</urlset>\n`,
      });
    } else {
      console.warn('\n[seo] SITE_URL is not set: canonical tags and sitemap.xml were skipped. See README.\n');
    }
    this.emitFile({
      type: 'asset', fileName: 'robots.txt',
      source: `User-agent: *\nAllow: /\n${SITE ? `\nSitemap: ${SITE}sitemap.xml\n` : ''}`,
    });
  },
});

export default defineConfig({
  base: './', // relative asset paths so it works on GitHub Pages subpaths (/Running-game/)
  plugins: [seoPlugin()],
  // public/ is copied to the site root as-is: that is where the Google Search Console
  // verification file (googlef4b28a59ab1b6810.html) lives, so it is served at /googlef4b28a59ab1b6810.html
  publicDir: 'public',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
    cssCodeSplit: true,
    reportCompressedSize: false,
    rollupOptions: {
      // two pages: the game and the standalone About page (opened from the game's menu)
      input: { main: page('index.html'), about: page('about.html') },
      // three.js in its own long-cacheable chunk, so game updates don't re-download the engine
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
