import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { documentsApi } from './server/plugin.ts'

export default defineConfig({
  plugins: [react(), documentsApi()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 5173,
  },
})
