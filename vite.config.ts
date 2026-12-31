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
    rollupOptions: {
      input: [join(src, 'index.html'), ...readTools(src).map((tool) => join(src, tool.slug, 'index.html'))],
    },
  },
  plugins: [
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
