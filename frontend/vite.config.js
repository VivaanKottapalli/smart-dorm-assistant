import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/testSetup.js'],
    restoreMocks: true
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/(recharts|d3-|victory-vendor|react-is)/.test(id)) return 'charts'
          if (/(framer-motion|motion-dom|motion-utils|gsap|lenis)/.test(id)) return 'motion'
          if (/(react-dom|scheduler|node_modules[\\/]react[\\/])/.test(id)) return 'react'
          return 'vendor'
        }
      }
    }
  }
})
