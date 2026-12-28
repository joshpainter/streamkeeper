import { defineConfig } from 'vite'
import wasm from 'vite-plugin-wasm'
export default defineConfig({
  base: './',
  plugins: [wasm()],
  optimizeDeps: { exclude: ['chia-wallet-sdk-wasm'] },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
})
