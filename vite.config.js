import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (name) => fileURLToPath(new URL(name, import.meta.url));

/**
 * SEO helper: adds canonical, og:url, og:image and twitter:image (absolute URLs) to each page.
 * sitemap.xml and robots.txt are plain files in public/. To use another domain, set SITE_URL
 * when building and edit those two files.
 */
const SITE = (process.env.SITE_URL || 'https://www.templerunner.online').replace(/\/+$/, '') + '/';

const seoPlugin = () => ({
  name: 'temple-runner-seo',
  transformIndexHtml(html, ctx) {
    const file = (ctx.filename || '').replace(/\\/g, '/').split('/').pop();
    const pageUrl = SITE + (file === 'about.html' ? 'about' : '');
    const tags = [
      `<link rel="canonical" href="${pageUrl}" />`,
      `<meta property="og:url" content="${pageUrl}" />`,
      `<meta property="og:image" content="${SITE}og-image.jpg" />`,
      `<meta name="twitter:image" content="${SITE}og-image.jpg" />`,
    ].join('\n  ');
    return html.replace('<!--SEO_URLS-->', tags);
  },
});

/**
 * Performance helper: inlines the (small) built stylesheet into index.html so the first paint does not wait for a
 * second request. Runs after Vite's own HTML step; if anything looks unexpected it leaves the page untouched.
 */
const inlineCssPlugin = () => ({
  name: 'temple-runner-inline-css',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    try {
      const text = (src) => (typeof src === 'string' ? src : Buffer.from(src).toString('utf8'));
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type !== 'asset' || !name.endsWith('.html')) continue;
        const html = text(file.source);
        const out = html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) => {
          const m = tag.match(/\bhref="([^"]+\.css)"/);
          if (!m) return tag;
          const base = m[1].split('/').pop();
          const key = Object.keys(bundle).find((k) => k.split('/').pop() === base);
          const css = key && bundle[key].type === 'asset' ? text(bundle[key].source) : null;
          return css && !css.includes('</style') ? `<style>${css}</style>` : tag;
        });
        if (out !== html) file.source = out;
      }
    } catch (err) {
      this.warn(`inline CSS skipped: ${err.message}`);
    }
  },
});

export default defineConfig({
  base: './', // relative asset paths so it works on GitHub Pages subpaths (/Running-game/)
  plugins: [seoPlugin(), inlineCssPlugin()],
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
