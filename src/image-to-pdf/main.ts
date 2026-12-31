import { shrink } from './canvas.ts'
import { byId } from './dom.ts'
import { editPage } from './editor.ts'
import type { Mode } from './enhance.ts'
import { buildPdf } from './pdf.ts'
import { detectCorners, loadPhoto, renderPage, straighten, toJpeg, type Rotation } from './scan.ts'
import { deleteAllPages, deletePage, loadPages, savePages, type Page } from './store.ts'

const PHOTO_QUALITY = 0.9
const PAGE_QUALITY = 0.8
const THUMBNAIL_SIDE = 480

const list = byId<HTMLOListElement>('pages')
const status = byId('status')
const shareButton = byId<HTMLButtonElement>('share')
const newDocument = byId<HTMLButtonElement>('new-document')

let pages: Page[] = []
let busy = false
let thumbnailUrls: string[] = []

// ---------- Page list ----------

function render() {
  thumbnailUrls.forEach((url) => URL.revokeObjectURL(url))
  thumbnailUrls = []
  list.replaceChildren(...pages.map(renderItem))

  const empty = pages.length === 0
  byId('intro').hidden = !empty
  byId('export').hidden = empty
  newDocument.hidden = empty
  if (empty) return

  const pdf = createPdf()
  byId('summary').textContent = `${pageCount(pages.length)}, ${formatSize(pdf.size)}`
  const canShare = navigator.canShare?.({ files: [pdf] }) ?? false
  shareButton.hidden = !canShare
  byId('download').classList.toggle('primary', !canShare)
}

function renderItem(page: Page, index: number): HTMLLIElement {
  const number = index + 1
  const item = document.createElement('li')

  const open = document.createElement('button')
  open.type = 'button'
  open.className = 'page'
  open.setAttribute('aria-label', `Edytuj stronę ${number}`)
  open.addEventListener('click', () => edit(page, page.cornersOk ? 'look' : 'corners'))
  const image = document.createElement('img')
  image.alt = ''
  image.src = URL.createObjectURL(page.thumbnail)
  thumbnailUrls.push(image.src)
  open.append(image)
  if (!page.cornersOk) {
    const warning = document.createElement('span')
    warning.className = 'warning'
    warning.textContent = 'Sprawdź rogi'
    open.append(warning)
  }

  const actions = document.createElement('div')
  actions.className = 'page-actions'
  const label = document.createElement('span')
  label.textContent = String(number)
  actions.append(
    iconButton('M15 5l-7 7 7 7', `Przesuń stronę ${number} wcześniej`, () => move(index, -1), index === 0),
    label,
    iconButton('M9 5l7 7-7 7', `Przesuń stronę ${number} dalej`, () => move(index, 1), index === pages.length - 1),
    iconButton('M6 6l12 12M18 6L6 18', `Usuń stronę ${number}`, () => remove(page, number)),
  )

  item.append(open, actions)
  return item
}

function iconButton(path: string, label: string, action: () => void, disabled = false): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'icon'
  button.disabled = disabled
  button.setAttribute('aria-label', label)
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg>`
  button.addEventListener('click', action)
  return button
}

async function move(index: number, offset: -1 | 1) {
  const [page, other] = [pages[index], pages[index + offset]]
  ;[page.position, other.position] = [other.position, page.position]
  pages[index] = other
  pages[index + offset] = page
  render()

  // The list is rebuilt, so restore focus on the moved page.
  const buttons = list.children[index + offset].querySelectorAll<HTMLButtonElement>('.icon')
  const [back, forward] = buttons
  const preferred = offset < 0 ? back : forward
  ;(preferred.disabled ? (offset < 0 ? forward : back) : preferred).focus()
  await keepDraft(savePages(page, other))
}

async function remove(page: Page, number: number) {
  if (!(await confirmAction(`Usunąć stronę ${number}?`, 'Usuń stronę'))) return
  pages = pages.filter(({ id }) => id !== page.id)
  render()
  await keepDraft(deletePage(page.id))
}

newDocument.addEventListener('click', async () => {
  if (!(await confirmAction('Usunąć wszystkie strony z tego urządzenia i zacząć nowy dokument?', 'Usuń wszystkie'))) return
  pages = []
  status.textContent = ''
  render()
  await keepDraft(deleteAllPages())
})

// ---------- Adding and editing ----------

for (const id of ['camera', 'gallery']) {
  const input = byId<HTMLInputElement>(id)
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])]
    // Without the reset, picking the same file again fires no event.
    input.value = ''
    await addFiles(files)
  })
}

async function addFiles(files: File[]) {
  if (busy || files.length === 0) return
  setBusy(true)
  const added: Page[] = []
  const failed: string[] = []

  for (const [i, file] of files.entries()) {
    status.textContent = files.length === 1 ? 'Przetwarzam zdjęcie…' : `Przetwarzam zdjęcie ${i + 1} z ${files.length}…`
    await nextFrame()
    try {
      const page = await createPage(file)
      pages.push(page)
      added.push(page)
      render()
      await keepDraft(savePages(page))
    } catch (error) {
      console.error(error)
      failed.push(file.name)
    }
  }

  setBusy(false)
  if (failed.length > 0) {
    status.textContent = `Nie udało się otworzyć: ${failed.join(', ')}. Użyj zdjęcia w formacie JPG lub PNG.`
  } else if (draftWorks) {
    status.textContent = ''
  }
  if (files.length === 1 && added.length === 1) await edit(added[0], 'corners')
}

async function createPage(file: File): Promise<Page> {
  const photo = await loadPhoto(file)
  const { corners, sure } = detectCorners(photo)
  const straight = straighten(photo, corners)
  return {
    // crypto.randomUUID is unavailable over HTTP, as in a phone preview on the local network.
    id: `${Date.now()}-${Math.random()}`,
    position: (pages.at(-1)?.position ?? 0) + 1,
    photo: await toJpeg(photo, PHOTO_QUALITY),
    corners,
    cornersOk: sure,
    ...(await finish(straight, 'color', 0)),
  }
}

async function finish(straight: HTMLCanvasElement, mode: Mode, rotation: Rotation) {
  const canvas = renderPage(straight, mode, rotation)
  const [jpeg, thumbnail] = await Promise.all([
    toJpeg(canvas, PAGE_QUALITY),
    toJpeg(shrink(canvas, THUMBNAIL_SIDE), PAGE_QUALITY),
  ])
  return { mode, rotation, jpeg, thumbnail, width: canvas.width, height: canvas.height }
}

async function edit(page: Page, step: 'corners' | 'look') {
  if (busy) return
  setBusy(true)
  try {
    const result = await editPage(page, step)
    if (!result) return
    const { straight, corners, mode, rotation } = result
    Object.assign(page, { corners, cornersOk: true, ...(await finish(straight, mode, rotation)) })
    render()
    await keepDraft(savePages(page))
  } catch (error) {
    console.error(error)
    status.textContent = 'Nie udało się przetworzyć tej strony. Usuń ją i dodaj zdjęcie jeszcze raz.'
  } finally {
    setBusy(false)
  }
}

// ---------- PDF ----------

function createPdf(): File {
  const now = new Date()
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  return new File([buildPdf(pages)], `skan-${date}.pdf`, { type: 'application/pdf' })
}

shareButton.addEventListener('click', async () => {
  try {
    await navigator.share({ files: [createPdf()] })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    console.error(error)
    status.textContent = 'Nie udało się udostępnić pliku. Pobierz PDF i dołącz go do wiadomości.'
  }
})

byId('download').addEventListener('click', () => {
  const file = createPdf()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
})

// ---------- Helpers ----------

let draftWorks = true

/** Without IndexedDB (e.g. in private mode) the tool still works, it just forgets the draft. */
async function keepDraft(operation: Promise<unknown>) {
  try {
    await operation
  } catch (error) {
    console.warn(error)
    draftWorks = false
    status.textContent = 'Przeglądarka nie pozwala zapisać szkicu. Nie zamykaj tej strony przed pobraniem PDF.'
  }
}

function setBusy(value: boolean) {
  busy = value
  document.body.classList.toggle('busy', value)
  for (const id of ['camera', 'gallery']) byId<HTMLInputElement>(id).disabled = value
}

function confirmAction(text: string, action: string): Promise<boolean> {
  const dialog = byId<HTMLDialogElement>('confirm')
  byId('confirm-text').textContent = text
  byId('confirm-ok').textContent = action
  dialog.returnValue = 'cancel'
  dialog.showModal()
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true })
  })
}

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 30))

function pageCount(count: number): string {
  const form = { one: 'strona', few: 'strony' }[new Intl.PluralRules('pl').select(count) as string] ?? 'stron'
  return `${count} ${form}`
}

function formatSize(bytes: number): string {
  const megabytes = bytes / 1_000_000
  return megabytes < 0.1
    ? `${Math.ceil(bytes / 1000)} KB`
    : `${megabytes.toLocaleString('pl', { maximumFractionDigits: 1 })} MB`
}

loadPages()
  .then((saved) => {
    pages = [...saved, ...pages]
    render()
  })
  .catch(() => keepDraft(Promise.reject(new Error('IndexedDB unavailable'))))
