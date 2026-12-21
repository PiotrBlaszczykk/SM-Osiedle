import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

function zarzadcaRewritePlugin() {
  return {
    name: 'zarzadca-route-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url || '';
        const pathname = url.split('?')[0];
        if (pathname === '/zarzadca' || pathname === '/zarzadca/') {
          const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
          req.url = `/zarzadca.html${query}`;
        } else if (pathname === '/mieszkaniec' || pathname === '/mieszkaniec/') {
          const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
          req.url = `/mieszkaniec.html${query}`;
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url || '';
        const pathname = url.split('?')[0];
        if (pathname === '/zarzadca' || pathname === '/zarzadca/') {
          const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
          req.url = `/zarzadca.html${query}`;
        } else if (pathname === '/mieszkaniec' || pathname === '/mieszkaniec/') {
          const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
          req.url = `/mieszkaniec.html${query}`;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [zarzadcaRewritePlugin()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2020',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        zarzadca: resolve(__dirname, 'zarzadca.html'),
        mieszkaniec: resolve(__dirname, 'mieszkaniec.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/gsap') || id.includes('node_modules/lenis')) return 'motion';
        },
      },
    },
  },
});
