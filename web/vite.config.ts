import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `npm run build` inlines everything into one index.html in server/web/, which the Go server embeds.
// `npm run dev` proxies the API and the WebSocket to a server on :8080 (CONNECT_TOKEN=dev go run . in server/).
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // The build is a single file, so nothing stale piles up; emptying the folder would delete its committed .gitignore.
  build: { outDir: '../server/web', emptyOutDir: false },
  server: { proxy: { '/api': 'http://localhost:8080', '/ws': { target: 'ws://localhost:8080', ws: true } } },
})
