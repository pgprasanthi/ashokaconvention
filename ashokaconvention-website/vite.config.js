import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Static hosts (Render included) serve a directory request like
// /tirupati/website/services/ by resolving its index.html themselves -
// Vite's own dev server doesn't, so without this, a page that works once
// deployed would 404 locally. Dev-only: production never runs this plugin.
function serveStaticDirectoryIndex() {
  return {
    name: 'serve-static-directory-index',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/tirupati/') && req.url.endsWith('/')) {
          req.url += 'index.html'
        }
        next()
      })
    }
  }
}

// appType 'mpa' turns off Vite's SPA fallback (serving /index.html for any
// unmatched path) - needed because / is now the static marketing site's own
// index.html, not the React app, so a miss on e.g. /tirupati/website/foo
// should 404, never silently serve the React app instead.
export default defineConfig({
  plugins: [react(), serveStaticDirectoryIndex()],
  appType: 'mpa',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html')
      }
    }
  }
})
