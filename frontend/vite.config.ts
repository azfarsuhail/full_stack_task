import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  // MapLibre alone is ~1 MB and the map is the first thing on screen, so splitting it buys nothing.
  build: { chunkSizeWarningLimit: 1400 },
  server: {
    // In development the Django API runs separately; proxy keeps requests same-origin.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
})
