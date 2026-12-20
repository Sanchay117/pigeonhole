import { defineConfig } from 'vite'
import { resolve } from 'node:path'
export default defineConfig({
  build: {
    rolldownOptions: {
      input: { inbox: resolve('index.html'), recover: resolve('recover.html') },
    },
  },
})
