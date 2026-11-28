import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA, type ManifestOptions } from 'vite-plugin-pwa'
import { readPalettes, themeName } from './scripts/palettes.mjs'

const base = '/rezeptkiste/'

const manifest = (theme: string, bg: string): Partial<ManifestOptions> => ({
  // feste id: ein Wechsel des Manifests (anderes Farbthema) bleibt dieselbe App
  id: base,
  name: 'Rezeptkiste',
  short_name: 'Rezeptkiste',
  description: 'Familienrezepte – offline, geteilt, skalierbar.',
  lang: 'de',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: bg,
  theme_color: bg,
  icons: [
    { src: `icons/${theme}-192.png`, sizes: '192x192', type: 'image/png' },
    { src: `icons/${theme}-512.png`, sizes: '512x512', type: 'image/png' },
    { src: `icons/${theme}-maskable.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
})

/** Ein Manifest je Farbthema; src/lib/theme.ts verlinkt das passende, damit die
 *  installierte App das Icon des gewählten Themas bekommt. */
function themedManifests(): Plugin {
  return {
    name: 'themed-manifests',
    apply: 'build',
    generateBundle() {
      for (const t of readPalettes()) {
        const n = themeName(t)
        this.emitFile({
          type: 'asset',
          fileName: `manifest-${n}.webmanifest`,
          source: JSON.stringify(manifest(n, t.vars.bg)),
        })
      }
    },
  }
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Favicons offline vorhalten; die PNGs braucht es nur beim Installieren
      includeAssets: ['icons/*.svg'],
      manifest: manifest('terracotta-light', '#f7f1e6'),
    }),
    themedManifests(),
  ],
})
