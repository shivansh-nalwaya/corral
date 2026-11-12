import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          // Electron main process (window, tray, shortcuts).
          index: resolve('src/main/index.ts'),
          // corrald: background helper that owns PTYs and servers.
          // Run with ELECTRON_RUN_AS_NODE=1 so it is plain Node inside the Electron binary.
          helper: resolve('src/helper/index.ts')
        }
      }
    }
  },
  preload: {},
  renderer: {
    plugins: [react()]
  }
})
