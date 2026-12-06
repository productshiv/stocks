import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    // Split heavy vendors into separate chunks so Rollup can finalize + GC each one.
    // Keeps peak build memory low (avoids OOM on constrained deploy boxes) and
    // clears the single ~1MB chunk warning.
    rollupOptions: {
      output: {
        // React is self-contained (no deps on other vendors), so splitting it out is
        // acyclic. Everything else stays in one vendor chunk to avoid circular chunks.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          // Keep the in-browser LLM runtime in its own chunk: it is only ever
          // dynamically imported (Agent dock), so it must not land in the eager
          // vendor chunk and bloat first paint.
          if (/[\\/]node_modules[\\/]@mlc-ai[\\/]/.test(id)) return 'webllm'
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|@react-oauth)[\\/]/.test(id)) return 'vendor-react'
          return 'vendor'
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
})
