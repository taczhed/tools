import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Tool {
  slug: string
  name: string
  description: string
}

/** Every folder in `src` with its own `index.html` is a tool. */
export function readTools(srcDir: string): Tool[] {
  return readdirSync(srcDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(srcDir, entry.name, 'index.html')))
    .map((entry) => readTool(srcDir, entry.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

function readTool(srcDir: string, slug: string): Tool {
  const file = join(srcDir, slug, 'tool.json')
  if (!existsSync(file)) throw new Error(`Missing ${file} with "name" and "description".`)

  const { name, description } = JSON.parse(readFileSync(file, 'utf8')) as Partial<Tool>
  if (!name?.trim() || !description?.trim()) throw new Error(`Fill in "name" and "description" in ${file}.`)

  return { slug, name, description }
}

export function renderToolList(tools: Tool[]): string {
  if (tools.length === 0) {
    return '<p class="empty">Nie ma tu jeszcze żadnego narzędzia. Pierwsze pojawi się w tym miejscu.</p>'
  }

  const items = tools.map(
    ({ slug, name, description }) =>
      `<li><a href="./${encodeURIComponent(slug)}/"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(description)}</span></a></li>`,
  )
  return `<ul class="tools" role="list">${items.join('')}</ul>`
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
