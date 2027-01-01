import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { guitarxAiDbPlugin } from './server/sqlitePlugin.ts'

// https://vite.dev/config/
export default defineConfig(async () => {
  const host = process.env.TAURI_DEV_HOST

  return {
    plugins: [react(), tailwindcss(), guitarxAiDbPlugin()],
    resolve: {
      alias: { '@': path.resolve(__dirname, './src') },
    },
    // Tauri expects a fixed port and warns on clearScreen
    clearScreen: false,
    server: {
      port: 1420,
      strictPort: true,
      host: host || false,
      hmr: host
        ? { protocol: 'ws', host, port: 1421 }
        : undefined,
      watch: { ignored: ['**/src-tauri/**'] },
    },
    envPrefix: ['VITE_', 'TAURI_ENV_*'],
    build: {
      target:
        process.env.TAURI_ENV_PLATFORM === 'windows'
          ? 'chrome105'
          : process.env.TAURI_ENV_PLATFORM === 'darwin'
            ? 'safari13'
            : 'es2022',
      minify: !process.env.TAURI_ENV_DEBUG,
      sourcemap: !!process.env.TAURI_ENV_DEBUG,
    },
  }
})
