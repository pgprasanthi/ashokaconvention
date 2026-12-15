import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Static hosts (Render included) serve a directory request like /services/
// by resolving its index.html themselves - Vite's own dev server doesn't,
// so without this, a page that works once deployed would 404 locally.
// Covers every top-level static page folder (services/, gallery/, etc.)
// plus /app/, which Vite would otherwise already handle as a build entry
// but not as a bare directory request in dev. Dev-only: production never
// runs this plugin - deployment relies on the host's own behavior instead.
function serveStaticDirectoryIndex() {
  return {
    name: 'serve-static-directory-index',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.endsWith('/')) {
          req.url += 'index.html'
        }
        next()
      })
    }
  }
}

// appType 'mpa' turns off Vite's SPA fallback (serving /index.html for any
// unmatched path) - needed because / is now the static marketing site's own
// index.html, not the React app, so a miss on e.g. /services/foo should
// 404, never silently serve the React app instead.
//
// The marketing site lives entirely in public/ (plain HTML, no module imports).
// Vite copies publicDir as-is during build, so public/index.html doesn't need
// to be an explicit rollup entry. Only the React admin app needs Vite's pipeline.
export default defineConfig({
  plugins: [react(), serveStaticDirectoryIndex()],
  appType: 'mpa',
  build: {
    rollupOptions: {
      input: {
        app: resolve(__dirname, 'app/index.html')
      }
    }
  }
})
