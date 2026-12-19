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
      input: {
        'app-ui': resolve(root, 'ui/src/entries/app.jsx'),
        'video-ui': resolve(root, 'ui/src/entries/video.jsx'),
      },
      output: {
        format: 'es',
        entryFileNames: '[name].mjs',
        chunkFileNames: '[name].mjs',
        manualChunks(id) {
          if (id.includes('node_modules')) return 'ui-vendor'
          if (id.includes('/ui/src/components/ui/') || id.includes('/ui/src/lib/')) return 'ui-kit'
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
