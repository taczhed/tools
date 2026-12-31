import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { readTools, renderToolList } from './tools.ts'

let src: string

beforeEach(() => {
  src = mkdtempSync(join(tmpdir(), 'tools-'))
})

afterEach(() => {
  rmSync(src, { recursive: true })
})

function addTool(slug: string, meta?: unknown) {
  mkdirSync(join(src, slug))
  writeFileSync(join(src, slug, 'index.html'), '')
  if (meta !== undefined) writeFileSync(join(src, slug, 'tool.json'), JSON.stringify(meta))
}

test('collects tools and sorts them in Polish order', () => {
  addTool('zegar', { name: 'Zegar', description: 'Odlicza czas.' })
  addTool('lista', { name: 'Łączenie list', description: 'Scala listy.' })
  addTool('metronom', { name: 'Metronom', description: 'Wybija rytm.' })

  expect(readTools(src).map((tool) => tool.name)).toEqual(['Łączenie list', 'Metronom', 'Zegar'])
  expect(readTools(src)[0]).toEqual({ slug: 'lista', name: 'Łączenie list', description: 'Scala listy.' })
})

test('skips folders without index.html', () => {
  mkdirSync(join(src, 'shared'))
  expect(readTools(src)).toEqual([])
})

test('reports a missing tool.json or description and names the file', () => {
  addTool('zegar')
  expect(() => readTools(src)).toThrow('zegar/tool.json')
  writeFileSync(join(src, 'zegar', 'tool.json'), JSON.stringify({ name: 'Zegar', description: ' ' }))
  expect(() => readTools(src)).toThrow('zegar/tool.json')
})

test('renders links and escapes HTML', () => {
  const html = renderToolList([{ slug: 'kod', name: 'HTML <b> & "CSS"', description: 'Opis' }])
  expect(html).toContain('href="./kod/"')
  expect(html).toContain('HTML &lt;b&gt; &amp; &quot;CSS&quot;')
})

test('renders the empty state', () => {
  expect(renderToolList([])).toContain('Nie ma tu jeszcze żadnego narzędzia')
})
