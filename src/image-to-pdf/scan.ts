import { createCanvas, readPixels, shrink } from './canvas.ts'
import { detect } from './detect.ts'
import { enhance, type Mode } from './enhance.ts'
import { toCorners, toPoints, type Corners } from './geometry.ts'
import { warp } from './warp.ts'

export type Rotation = 0 | 90 | 180 | 270

/** Fits the canvas memory limit on iPhones and is enough for A4 at about 200 dpi. */
const MAX_PHOTO_SIDE = 3000
const MAX_PAGE_SIDE = 2400

export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = createCanvas(bitmap.width * scale, bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

/** Without a match the whole photo is selected. `sure` tells whether the user can skip checking the corners. */
export function detectCorners(photo: HTMLCanvasElement): { corners: Corners; sure: boolean } {
  const found = detect((maxSide) => readPixels(shrink(photo, maxSide)))
  if (!found) return { corners: fullFrame(photo), sure: false }
  const { width, height } = photo
  // A corner can end up just outside the frame.
  const corners = toPoints(found.corners).map(({ x, y }) => ({
    x: Math.min(width, Math.max(0, x * width)),
    y: Math.min(height, Math.max(0, y * width)),
  }))
  return { corners: toCorners(corners), sure: found.sure }
}

export function fullFrame({ width, height }: HTMLCanvasElement): Corners {
  return {
    topLeft: { x: 0, y: 0 },
    topRight: { x: width, y: 0 },
    bottomRight: { x: width, y: height },
    bottomLeft: { x: 0, y: height },
  }
}

export function straighten(photo: HTMLCanvasElement, corners: Corners): HTMLCanvasElement {
  const { data, width, height } = warp(readPixels(photo), corners, MAX_PAGE_SIDE)
  const canvas = createCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0)
  return canvas
}

/** Rotates and enhances a straightened page. A smaller `maxSide` gives a fast preview. */
export function renderPage(
  straight: HTMLCanvasElement,
  mode: Mode,
  rotation: Rotation,
  maxSide = MAX_PAGE_SIDE,
): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(straight.width, straight.height))
  const [width, height] = [straight.width * scale, straight.height * scale]
  const canvas = rotation % 180 === 0 ? createCanvas(width, height) : createCanvas(height, width)
  const context = canvas.getContext('2d', { willReadFrequently: true })!

  context.imageSmoothingQuality = 'high'
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((rotation * Math.PI) / 180)
  context.drawImage(straight, -width / 2, -height / 2, width, height)

  if (mode !== 'original') {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    enhance(pixels, mode)
    context.putImageData(pixels, 0, 0)
  }
  return canvas
}

export function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image.'))), 'image/jpeg', quality),
  )
}
