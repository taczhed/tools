import { createCornerEditor, type CornerEditor } from './corner-editor.ts'
import type { Mode } from './enhance.ts'
import type { Corners } from './geometry.ts'
import { fullFrame, loadPhoto, renderPage, straighten, type Rotation } from './scan.ts'
import type { Page } from './store.ts'
import { byId } from './dom.ts'

export interface Edit {
  straight: HTMLCanvasElement
  corners: Corners
  mode: Mode
  rotation: Rotation
}

type Step = 'corners' | 'look'

const PREVIEW_SIDE = 1100
const HANDLE_LABELS = ['Lewy górny róg', 'Prawy górny róg', 'Prawy dolny róg', 'Lewy dolny róg']

const dialog = byId<HTMLDialogElement>('editor')
const title = byId('editor-title')
const next = byId<HTMLButtonElement>('editor-next')
const host = byId('corners')
const preview = byId<HTMLCanvasElement>('preview')
const cornerControls = byId('corner-controls')
const lookControls = byId('look-controls')
const modes = byId<HTMLFieldSetElement>('modes')

/** Opens the page editor. Returns the changes, or `null` when the user cancels. */
export async function editPage(page: Page, firstStep: Step): Promise<Edit | null> {
  const photo = await loadPhoto(page.photo)
  let { corners, mode, rotation } = page
  let straight = straighten(photo, corners)
  let step: Step = firstStep
  let cornerEditor: CornerEditor | undefined

  const drawPreview = () => {
    const rendered = renderPage(straight, mode, rotation, PREVIEW_SIDE)
    preview.width = rendered.width
    preview.height = rendered.height
    preview.getContext('2d')!.drawImage(rendered, 0, 0)
  }

  const closeCorners = () => {
    cornerEditor?.destroy()
    cornerEditor = undefined
  }

  const show = (target: Step) => {
    step = target
    const isCorners = step === 'corners'
    host.hidden = cornerControls.hidden = !isCorners
    preview.hidden = lookControls.hidden = isCorners
    title.textContent = isCorners ? 'Rogi dokumentu' : 'Wygląd strony'
    next.textContent = isCorners ? 'Dalej' : 'Gotowe'
    closeCorners()

    if (!isCorners) return drawPreview()
    byId('corner-hint').textContent = page.cornersOk
      ? 'Przeciągnij rogi, jeśli nie pokrywają się z kartką.'
      : 'Nie mam pewności, gdzie jest kartka. Przeciągnij rogi na jej narożniki.'
    cornerEditor = createCornerEditor(host, photo, corners, HANDLE_LABELS)
  }

  const events = new AbortController()
  const on = (element: HTMLElement, type: string, listener: () => void) =>
    element.addEventListener(type, listener, { signal: events.signal })

  modes.querySelector<HTMLInputElement>(`[value="${mode}"]`)!.checked = true
  dialog.showModal()
  // The corner editor measures its container, so create it only once the dialog is open.
  show(step)

  return new Promise((resolve) => {
    let result: Edit | null = null

    on(next, 'click', () => {
      if (step === 'look') {
        result = { straight, corners, mode, rotation }
        dialog.close()
        return
      }
      corners = cornerEditor!.getCorners()
      straight = straighten(photo, corners)
      show('look')
    })
    on(byId('editor-cancel'), 'click', () => dialog.close())
    on(byId('full-frame'), 'click', () => cornerEditor?.setCorners(fullFrame(photo)))
    on(byId('edit-corners'), 'click', () => show('corners'))
    on(byId('rotate'), 'click', () => {
      rotation = ((rotation + 90) % 360) as Rotation
      drawPreview()
    })
    on(modes, 'change', () => {
      mode = modes.querySelector<HTMLInputElement>(':checked')!.value as Mode
      drawPreview()
    })
    on(dialog, 'close', () => {
      events.abort()
      closeCorners()
      resolve(result)
    })
  })
}
