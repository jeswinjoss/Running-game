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
    const isAbout = file === 'about.html';
    const img = `${SITE}og-image.jpg`;
    const alt = 'Temple Runner: a 3D endless runner game with Explorer Jay running through a jungle temple';
    const tags = [
      `<link rel="canonical" href="${pageUrl}" />`,
      `<link rel="alternate" hreflang="en" href="${pageUrl}" />`,
      `<link rel="alternate" hreflang="x-default" href="${pageUrl}" />`,
      `<meta property="og:url" content="${pageUrl}" />`,
      `<meta property="og:image" content="${img}" />`,
      `<meta property="og:image:secure_url" content="${img}" />`,
      `<meta property="og:image:type" content="image/jpeg" />`,
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="630" />`,
      `<meta property="og:image:alt" content="${alt}" />`,
      `<meta name="twitter:image" content="${img}" />`,
      `<meta name="twitter:image:alt" content="${alt}" />`,
      `<link rel="image_src" href="${img}" />`,
    ].join('\n  ');
    // one connected schema.org graph per page: the site, the page, who made it and (on About) the breadcrumb trail
    const graph = [
      { '@type': 'WebSite', '@id': `${SITE}#website`, url: SITE, name: 'Temple Runner', alternateName: ['Temple Runner Online', 'Temple Runner free browser game'], inLanguage: 'en', publisher: { '@id': `${SITE}#author` } },
      { '@type': 'Person', '@id': `${SITE}#author`, name: 'Jeswin Jose', url: 'https://www.jeswinjose.online' },
      { '@type': isAbout ? 'AboutPage' : 'WebPage', '@id': `${pageUrl}#webpage`, url: pageUrl, name: isAbout ? 'How to Play Temple Runner' : 'Temple Runner: Free Online Endless Runner Game', isPartOf: { '@id': `${SITE}#website` }, primaryImageOfPage: { '@type': 'ImageObject', url: img, width: 1200, height: 630 }, inLanguage: 'en' },
    ];
    if (isAbout) graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Play Temple Runner', item: SITE }, { '@type': 'ListItem', position: 2, name: 'How to play', item: pageUrl }] });
    const schema = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })}</script>`;
    return html.replace('<!--SEO_URLS-->', tags).replace('<!--SEO_SCHEMA-->', schema);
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
