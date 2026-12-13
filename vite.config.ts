import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import { publicPages } from './build/public-pages.tsx'
import { cloudflareAssets } from './build/cloudflare-assets.ts'
import { prerenderNotFound } from './build/prerender-not-found.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    publicPages(),
    cloudflare({
      auxiliaryWorkers: [{ configPath: 'wrangler.summaries.jsonc' }],
    }),
    prerenderNotFound(),
    cloudflareAssets(),
  ],
  environments: {
    client: { input: ['index.html', '404.html'] },
  },
})
