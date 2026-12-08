import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {
    // sandbox:true 的渲染进程只认 CJS preload；type:module 默认产出 .mjs 会静默加载失败，
    // 桥（窗控/尺寸切换）全部丢失——显式钉死 CJS 输出
    build: {
      rollupOptions: {
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs'
        }
      }
    }
  },
  renderer: {
    plugins: [react()],
    server: {
      port: 4175,
      strictPort: true
    },
    resolve: {
      alias: {
        '@': new URL('./src/renderer/src', import.meta.url).pathname
      }
    }
  }
})

