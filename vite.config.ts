import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// `vite build`                → normal multi-file production build (Vercel), output in dist/
// `vite build --mode single`  → one self-contained HTML file (claude.ai artifact), output in dist-single/
export default defineConfig(({ mode }) =>
  mode === 'single'
    ? {
        plugins: [viteSingleFile()],
        build: { outDir: 'dist-single', target: 'es2022', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 10000 },
      }
    : {
        build: {
          target: 'es2022',
          sourcemap: false,
          chunkSizeWarningLimit: 1500,
          rollupOptions: {
            input: {
              main: fileURLToPath(new URL('./index.html', import.meta.url)),
              status: fileURLToPath(new URL('./status.html', import.meta.url)),
            },
            output: {
              manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : id.includes('node_modules/pdfjs-dist') ? 'pdfjs' : undefined),
            },
          },
        },
      },
)
