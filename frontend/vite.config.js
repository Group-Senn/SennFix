import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// La app de Android (vite build --mode android) no lleva AdSense: Google no lo permite dentro de apps
const stripAdSenseForAndroid = (mode) => ({
  name: 'strip-adsense-android',
  transformIndexHtml: (html) =>
    mode === 'android' ? html.replace(/\s*<!-- Google AdSense -->[\s\S]*?<\/script>/, '') : html,
})

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), stripAdSenseForAndroid(mode)],
  server: {
    host: '0.0.0.0',
    port: 5173,
    cors: true,
  }
}))
