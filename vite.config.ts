import { defineConfig } from 'vitest/config'
export default defineConfig({
  base: './',
  build: { outDir: 'dist/ui', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
