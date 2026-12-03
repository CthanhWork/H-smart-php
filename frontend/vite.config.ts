import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', restoreMocks: true },
  server: {
    allowedHosts: ['.trycloudflare.com', 'hsmart.thatcherdev.id.vn'],
    proxy: { '/api': process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000' },
  },
})
