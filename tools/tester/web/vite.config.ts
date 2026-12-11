import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base: the same build is served by server.py at / and copied into the static site.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: {
    proxy: { '/options': 'http://127.0.0.1:8765', '/check': 'http://127.0.0.1:8765', '/lists': 'http://127.0.0.1:8765', '/clf/mask.json': 'http://127.0.0.1:8765' },
    // matcher.js and the smart filter's shared code live outside web/ (tools/tester and the classifier's js folder)
    fs: { allow: ['.', '../matcher.js', '../clf'] },
  },
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
})
