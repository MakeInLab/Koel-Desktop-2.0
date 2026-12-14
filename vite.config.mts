import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
export default defineConfig({
  root: 'src/renderer', plugins: [vue()],
  resolve: { alias: { '@': resolve('src/renderer/src') } },
  build: { outDir: '../../dist', emptyOutDir: true, target: ['es2021','safari15'] }
})
