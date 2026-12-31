import type { Pixels } from './enhance.ts'
import { distance, isConvex, type Corners } from './geometry.ts'

/** Straightens the quad marked by `corners` into a rectangle whose longer side is at most `maxSide`. */
export function warp(source: Pixels, corners: Corners, maxSide: number): Pixels {
  if (!isConvex(corners)) throw new Error('The corners do not form a convex shape.')
  const { topLeft: p0, topRight: p1, bottomRight: p2, bottomLeft: p3 } = corners

  const across = Math.max(distance(p0, p1), distance(p3, p2))
  const down = Math.max(distance(p0, p3), distance(p1, p2))
  const scale = Math.min(1, maxSide / Math.max(across, down))
  const width = Math.max(1, Math.round(across * scale))
  const height = Math.max(1, Math.round(down * scale))

  // Homography from the unit square to the quad (Heckbert), so every output pixel looks up its source.
  const [dx1, dx2, sx] = [p1.x - p2.x, p3.x - p2.x, p0.x - p1.x + p2.x - p3.x]
  const [dy1, dy2, sy] = [p1.y - p2.y, p3.y - p2.y, p0.y - p1.y + p2.y - p3.y]
  const det = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  const [a, b] = [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x]
  const [d, e] = [p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y]

  const input = source.data
  const data = new Uint8ClampedArray(width * height * 4)
  const [maxX, maxY] = [source.width - 1, source.height - 1]
  const stride = source.width * 4
  for (let y = 0, o = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++, o += 4) {
      const u = (x + 0.5) / width
      const w = g * u + h * v + 1
      // Pixel centres sit at half coordinates, hence the shift.
      const px = Math.min(maxX, Math.max(0, (a * u + b * v + p0.x) / w - 0.5))
      const py = Math.min(maxY, Math.max(0, (d * u + e * v + p0.y) / w - 0.5))
      const [x0, y0] = [px | 0, py | 0]
      const [fx, fy] = [px - x0, py - y0]
      const i = y0 * stride + x0 * 4
      const right = x0 < maxX ? 4 : 0
      const below = y0 < maxY ? stride : 0
      for (let c = 0; c < 3; c++) {
        const top = input[i + c] + (input[i + right + c] - input[i + c]) * fx
        const bottom = input[i + below + c] + (input[i + below + right + c] - input[i + below + c]) * fx
        data[o + c] = top + (bottom - top) * fy
      }
      data[o + 3] = 255
    }
  }
  return { data, width, height }
}
