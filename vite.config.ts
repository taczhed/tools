import { join } from 'node:path'
import { defineConfig } from 'vitest/config'
import { readTools, renderToolList } from './build/tools.ts'

const src = join(import.meta.dirname, 'src')

export default defineConfig({
  root: src,
  // Relative paths work whatever the GitHub Pages repository is called.
  base: './',
  appType: 'mpa',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // The polyfill would add a fetch call, and inlined assets would need data: in the CSP.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: {
      input: [join(src, 'index.html'), ...readTools(src).map((tool) => join(src, tool.slug, 'index.html'))],
    },
  },
  plugins: [
    {
      // Hot reload needs a connection to the dev server and inline styles. The published CSP stays strict.
      name: 'dev-csp',
      apply: 'serve',
      transformIndexHtml: (html) =>
        html.replace("connect-src 'none'", "connect-src 'self'").replace("style-src 'self'", "style-src 'self' 'unsafe-inline'"),
    },
    {
      name: 'tool-list',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => html.replace('<!-- tool-list -->', () => renderToolList(readTools(src))),
      },
    },
  ],
  test: { root: import.meta.dirname },
})
