import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'server',
  session: false,
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      // React 19 + Cloudflare Workers edge compatibility (pure-JS SVG qrcode avoids Node pngjs/createRequire)
      alias: {
        qrcode: 'qrcode/lib/browser.js',
        ...(import.meta.env.PROD ? { 'react-dom/server': 'react-dom/server.edge' } : {}),
      },
    },
  },
});
