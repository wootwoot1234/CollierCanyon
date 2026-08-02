// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://guide.colliercanyon.com',
  output: 'static',
  trailingSlash: 'ignore',
  compressHTML: true,
  build: {
    // Small sheets get inlined; the page is one document so this is nearly all
    // of it. One request, no render-blocking stylesheet.
    inlineStylesheets: 'auto',
  },
  devToolbar: { enabled: false },
  vite: {
    build: {
      // Leaflet is the only real dependency. Keeping it in one chunk beats
      // three round trips on hotel wifi.
      chunkSizeWarningLimit: 800,
    },
  },
});
