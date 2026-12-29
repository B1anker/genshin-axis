import { defineConfig, normalizePath } from 'vite'
import formulaData from './lib/formula-data.ts'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  publicDir: false,
  plugins: [react({ jsxImportSource: '@/lib/i18n' }), tailwindcss()],
  worker: {
    format: 'es',
    plugins: () => [
      {
        name: 'axis-formula-data',
        load(id) {
          if (id === normalizePath(resolve(root, 'lib/active-formulas.ts'))) {
            return 'export default { characters: {}, weapons: {} }'
          }
          if (id === normalizePath(resolve(root, 'lib/formula-data.ts'))) {
            return 'export default ' + JSON.stringify(formulaData)
          }
        },
      },
    ],
    rollupOptions: {
      output: {
        entryFileNames: 'ui-asset-[name]-[hash].mjs',
        chunkFileNames: 'ui-asset-axis-worker-[hash].mjs',
      },
    },
  },
  resolve: {
    alias: {
      '@': resolve(root, 'ui/src'),
      '@lib': resolve(root, 'lib'),
      '@shared': resolve(root, 'shared'),
    },
  },
  build: {
    outDir: resolve(root, 'public'),
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        'app-ui': resolve(root, 'ui/src/entries/app.tsx'),
        'video-ui': resolve(root, 'ui/src/entries/video.tsx'),
        'recording-ui': resolve(root, 'ui/src/entries/recording.tsx'),
        'label-ui': resolve(root, 'ui/src/entries/label.tsx'),
        'review-ui': resolve(root, 'ui/src/entries/review.tsx'),
        'combat-ui': resolve(root, 'ui/src/entries/combat.tsx'),
      },
      output: {
        format: 'es',
        entryFileNames: '[name].mjs',
        chunkFileNames(chunkInfo) {
          const safe = chunkInfo.name.replace(/[^a-z0-9_-]/gi, '-').toLowerCase()
          return safe.startsWith('ui-') || safe === 'rolldown-runtime' ? `${safe}.mjs` : `ui-chunk-${safe}.mjs`
        },
        manualChunks(id) {
          if (id.includes('node_modules/pixi.js')) return 'ui-pixi'
          if (id.includes('node_modules')) return 'ui-vendor'
          // Loaded with the game text of the chosen language only.
          if (id.includes('/ui/src/lib/locales/game-phrases')) return
          if (id.includes('/ui/src/components/ui/') || id.includes('/ui/src/lib/')) return 'ui-kit'
          if (id.includes('/ui/src/components/common/') || id.includes('/shared/')) return 'ui-shared'
        },
        assetFileNames(assetInfo) {
          const names = assetInfo.names ?? (assetInfo.name ? [assetInfo.name] : [])
          if (names.some((n) => n.endsWith('.css'))) return 'shadcn.css'
          return 'ui-asset-[name][extname]'
        },
      },
    },
  },
})
