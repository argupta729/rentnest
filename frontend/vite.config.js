import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { env } from 'node:process'

const apiPort = Number(env.RENTNEST_VITE_API_PORT || 5002)

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(env.RENTNEST_VITE_WEB_PORT || 5174),
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:' + apiPort },
  },
  build: {
    sourcemap: false,
  },
})
