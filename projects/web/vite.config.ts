import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const envDir = fileURLToPath(new URL('../..', import.meta.url))
  const fileEnv = loadEnv(mode, envDir, '')
  const webHost = process.env.WEB_HOST || fileEnv.WEB_HOST || '0.0.0.0'
  const webPort = parsePort(process.env.WEB_PORT || fileEnv.WEB_PORT || '13100')
  return {
    envDir,
    plugins: [react()],
    server: {
      host: webHost,
      port: webPort,
      strictPort: true,
    },
    preview: {
      host: webHost,
      port: webPort,
      strictPort: true,
    },
  }
})

function parsePort(value: string): number {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('WEB_PORT 必须是 1 到 65535 之间的整数。')
  }
  return port
}
