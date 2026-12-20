import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': resolve(root, 'ui/src'),
      '@public': resolve(root, 'public'),
    },
  },
  build: {
    outDir: resolve(root, 'public'),
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    rollupOptions: {
      // Bun serves these art files directly from public, outside Vite's asset graph.
      external: [/^\/lab-[a-z-]+\.webp$/],
      input: {
        'app-ui': resolve(root, 'ui/src/entries/app.tsx'),
        'video-ui': resolve(root, 'ui/src/entries/video.tsx'),
        'recording-ui': resolve(root, 'ui/src/entries/recording.tsx'),
      },
      output: {
        format: 'es',
        entryFileNames: '[name].mjs',
        chunkFileNames(chunkInfo) {
          const safe = chunkInfo.name.replace(/[^a-z0-9_-]/gi, '-').toLowerCase()
          return safe.startsWith('ui-') || safe === 'rolldown-runtime'
            ? `${safe}.mjs`
            : `ui-chunk-${safe}.mjs`
        },
        manualChunks(id) {
          if (id.includes('node_modules/pixi.js')) return 'ui-pixi'
          if (id.includes('node_modules')) return 'ui-vendor'
          if (id.includes('/ui/src/components/ui/') || id.includes('/ui/src/lib/')) return 'ui-kit'
          if (id.includes('/ui/src/components/common/') || id.includes('/public/')) return 'ui-shared'
        },
        assetFileNames(assetInfo) {
          const names = assetInfo.names ?? (assetInfo.name ? [assetInfo.name] : [])
          if (names.some(n => n.endsWith('.css'))) return 'shadcn.css'
          return 'ui-asset-[name][extname]'
        },
      },
    },
  },
})
