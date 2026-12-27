import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: false,
  server: {
    host: true,
    port: 5173,
  },
})
