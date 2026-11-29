import { execSync } from 'node:child_process'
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
  // Android: Links aus dem Browser per „Teilen“ an die App schicken -> Rezept-Import
  // (Parameternamen wie SHARE_PARAMS in src/lib/recipeImport.ts)
  share_target: {
    action: './',
    method: 'GET',
    params: { title: 'share_title', text: 'share_text', url: 'share_url' },
  },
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

const git = (cmd: string) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

/** Welcher Stand gebaut wurde – die App vergleicht das mit version.json auf dem Server */
const build = {
  version: process.env.npm_package_version ?? '0.1.0',
  commit: (process.env.GITHUB_SHA ?? git('rev-parse HEAD')).slice(0, 7),
  date: git('log -1 --format=%cI') || new Date().toISOString(),
  built: new Date().toISOString(),
}

/** version.json neben der App ausliefern (Build und Dev-Server) */
function versionFile(): Plugin {
  const json = JSON.stringify(build)
  return {
    name: 'version-file',
    configureServer(server) {
      server.middlewares.use(`${base}version.json`, (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        res.end(json)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: json })
    },
  }
}

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(build) },
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Favicons offline vorhalten; die PNGs braucht es nur beim Installieren
      includeAssets: ['icons/*.svg'],
      // version.json nie aus dem Cache: daran erkennt die App neue Versionen
      workbox: { globIgnores: ['**/version.json'] },
      manifest: manifest('terracotta-light', '#f7f1e6'),
    }),
    themedManifests(),
    versionFile(),
  ],
})
