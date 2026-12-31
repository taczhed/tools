import { CORNER_NAMES, isConvex, toPoints, type Corners, type Point } from './geometry.ts'
import { shrink } from './canvas.ts'

export interface CornerEditor {
  getCorners(): Corners
  setCorners(corners: Corners): void
  destroy(): void
}

/** Space around the photo, so handles at its very edge can still be grabbed. */
const INSET = 24
const MAGNIFIER_SIZE = 128
const MAGNIFIER_ZOOM = 2.5
/** Distance of the magnifier's centre from the finger. */
const MAGNIFIER_OFFSET = 104
const SVG = 'http://www.w3.org/2000/svg'

/** Shows the photo with four draggable corners. The container must already have its final size. */
export function createCornerEditor(
  container: HTMLElement,
  photo: HTMLCanvasElement,
  initial: Corners,
  labels: readonly string[],
): CornerEditor {
  let corners = structuredClone(initial)
  let scale = 1
  let origin: Point = { x: 0, y: 0 }

  const image = document.createElement('div')
  image.className = 'corner-photo'
  const outline = document.createElementNS(SVG, 'svg')
  outline.setAttribute('class', 'corner-outline')
  outline.setAttribute('aria-hidden', 'true')
  const polygon = document.createElementNS(SVG, 'polygon')
  outline.append(polygon)
  const magnifier = document.createElement('canvas')
  magnifier.className = 'corner-magnifier'
  magnifier.hidden = true
  const handles = CORNER_NAMES.map((name, i) => createHandle(name, labels[i]))
  container.replaceChildren(image, outline, ...handles, magnifier)

  const toScreen = ({ x, y }: Point): Point => ({ x: origin.x + x * scale, y: origin.y + y * scale })

  function layout() {
    const { clientWidth, clientHeight } = container
    if (clientWidth === 0 || clientHeight === 0) return
    scale = Math.max(0.01, Math.min((clientWidth - 2 * INSET) / photo.width, (clientHeight - 2 * INSET) / photo.height))
    const [width, height] = [photo.width * scale, photo.height * scale]
    origin = { x: (clientWidth - width) / 2, y: (clientHeight - height) / 2 }

    const scaled = shrink(photo, Math.max(width, height) * devicePixelRatio)
    image.replaceChildren(scaled)
    Object.assign(image.style, { left: `${origin.x}px`, top: `${origin.y}px`, width: `${width}px`, height: `${height}px` })
    outline.setAttribute('viewBox', `0 0 ${clientWidth} ${clientHeight}`)
    draw()
  }

  function draw() {
    const points = toPoints(corners).map(toScreen)
    polygon.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '))
    handles.forEach((handle, i) => {
      handle.style.left = `${points[i].x}px`
      handle.style.top = `${points[i].y}px`
    })
  }

  /** Moves a corner unless that would fold the shape. */
  function moveCorner(name: keyof Corners, { x, y }: Point) {
    const moved = {
      ...corners,
      [name]: { x: Math.min(photo.width, Math.max(0, x)), y: Math.min(photo.height, Math.max(0, y)) },
    }
    if (!isConvex(moved)) return
    corners = moved
    draw()
  }

  function createHandle(name: keyof Corners, label: string): HTMLButtonElement {
    const handle = document.createElement('button')
    handle.type = 'button'
    handle.className = 'corner-handle'
    handle.setAttribute('aria-label', label)

    let grab: Point | null = null
    handle.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return
      handle.setPointerCapture(event.pointerId)
      const at = toScreen(corners[name])
      grab = { x: event.clientX - at.x, y: event.clientY - at.y }
      showMagnifier(name)
    })
    handle.addEventListener('pointermove', (event) => {
      if (!grab) return
      moveCorner(name, {
        x: (event.clientX - grab.x - origin.x) / scale,
        y: (event.clientY - grab.y - origin.y) / scale,
      })
      showMagnifier(name)
    })
    handle.addEventListener('lostpointercapture', () => {
      grab = null
      magnifier.hidden = true
    })
    handle.addEventListener('keydown', (event) => {
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (!direction) return
      event.preventDefault()
      const step = (event.shiftKey ? 10 : 1) / scale
      moveCorner(name, { x: corners[name].x + direction[0] * step, y: corners[name].y + direction[1] * step })
    })
    return handle
  }

  /** Enlarges the area under the finger and shows it above, or below when there is no room. */
  function showMagnifier(name: keyof Corners) {
    const corner = corners[name]
    const at = toScreen(corner)
    const half = MAGNIFIER_SIZE / 2
    const above = at.y - MAGNIFIER_OFFSET >= half
    const x = Math.min(container.clientWidth - half, Math.max(half, at.x))
    magnifier.hidden = false
    magnifier.style.left = `${x}px`
    magnifier.style.top = `${at.y + (above ? -MAGNIFIER_OFFSET : MAGNIFIER_OFFSET)}px`

    const size = Math.round(MAGNIFIER_SIZE * devicePixelRatio)
    if (magnifier.width !== size) magnifier.width = magnifier.height = size
    const zoom = (size / MAGNIFIER_SIZE) * scale * MAGNIFIER_ZOOM
    const context = magnifier.getContext('2d')!
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.fillStyle = '#17181a'
    context.fillRect(0, 0, size, size)
    context.setTransform(zoom, 0, 0, zoom, size / 2 - corner.x * zoom, size / 2 - corner.y * zoom)
    context.drawImage(photo, 0, 0)
    context.beginPath()
    for (const point of toPoints(corners)) context.lineTo(point.x, point.y)
    context.closePath()
    context.lineWidth = (2 * devicePixelRatio) / zoom
    context.strokeStyle = '#f7ba0b'
    context.stroke()
  }

  const observer = new ResizeObserver(layout)
  observer.observe(container)
  layout()

  return {
    getCorners: () => structuredClone(corners),
    setCorners(next) {
      corners = structuredClone(next)
      draw()
    },
    destroy() {
      observer.disconnect()
      container.replaceChildren()
    },
  }
}
