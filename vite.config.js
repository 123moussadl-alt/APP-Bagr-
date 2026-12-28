import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'esbuild',
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          jspdf: ['jspdf'],
          html2canvas: ['html2canvas'],
          xlsx: ['xlsx'],
          supabase: ['@supabase/supabase-js']
        }
      }
    }
  },
  server: {
    port: 8080,
    open: true
  }
})