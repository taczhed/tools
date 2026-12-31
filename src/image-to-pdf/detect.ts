import type { Pixels } from './enhance.ts'
import { distance, toCorners, turns, type Corners, type Point } from './geometry.ts'

export interface Detection {
  /** In units of the photo width, on both axes. */
  corners: Corners
  /** False when another shape in the photo is almost as good a match. */
  sure: boolean
}

/** Points where nx*x + ny*y = r. */
interface Line {
  nx: number
  ny: number
  r: number
  isBorder: boolean
}

/** A line with running sums along it, so a side between any two points is scored in constant time. */
interface Track extends Line {
  support: Float32Array
  polarity: Float32Array
}

interface Quad {
  points: Point[]
  /** `lines[i]` runs from `points[i - 1]` to `points[i]`. */
  lines: Line[]
  score: number
}

interface Gradient {
  gx: Float32Array
  gy: Float32Array
  magnitude: Float32Array
}

const SEARCH_SIDE = 480
const REFINE_SIDE = 1200
/** Closing with this radius erases dark text from bright paper. */
const TEXT_RADIUS = 5
const MAX_LINES = 44
const ANGLES = 180
const MIN_AREA = 0.08
/** A photo border may stand in for a paper edge, but it is weak evidence. */
const BORDER_SUPPORT = 0.3
const SURE_MARGIN = 0.1

/**
 * Finds the four corners of a sheet of paper, or returns `null` when nothing resembles one.
 * `getPixels` returns the photo scaled down so that its longer side is at most the given length.
 */
export function detect(getPixels: (maxSide: number) => Pixels): Detection | null {
  const image = getPixels(SEARCH_SIDE)
  const { width, height } = image
  const channels = splitChannels(image, TEXT_RADIUS)
  const gradient = computeGradient(channels, width, height)
  const strong = strongEdge(gradient.magnitude)

  const lines = [...findLines(gradient, strong, width, height), ...photoBorders(width, height)]
  const tracks = lines.map((line) => trackLine(line, channels, gradient, strong, width, height))
  const quads = findQuads(tracks, width, height)
  if (quads.length === 0) return null

  const best = quads.reduce((a, b) => (b.score > a.score ? b : a))
  const farApart = 0.04 * Math.ceil(Math.hypot(width, height))
  const differs = ({ points }: Quad) =>
    points.some((point) => best.points.every((corner) => distance(corner, point) > farApart))
  const rival = quads.reduce((top, quad) => (quad.score > top && differs(quad) ? quad.score : top), 0)

  return { corners: orderCorners(refine(getPixels(REFINE_SIDE), best, width)), sure: best.score - rival >= SURE_MARGIN }
}

// ---------- Pixels ----------

function splitChannels({ data, width, height }: Pixels, textRadius: number): Float32Array[] {
  return [0, 1, 2].map((channel) => {
    let plane = new Float32Array(width * height)
    for (let i = 0; i < plane.length; i++) plane[i] = data[i * 4 + channel]
    if (textRadius > 0) {
      plane = slide(plane, width, height, textRadius, Math.max)
      plane = slide(plane, width, height, textRadius, Math.min)
    }
    return blur(blur(plane, width, height), width, height)
  })
}

/** Sliding maximum or minimum over a square window. */
function slide(
  source: Float32Array,
  width: number,
  height: number,
  radius: number,
  pick: (a: number, b: number) => number,
): Float32Array<ArrayBuffer> {
  const rows = new Float32Array(source.length)
  const output = new Float32Array(source.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = source[y * width + x]
      for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++) value = pick(value, source[y * width + k])
      rows[y * width + x] = value
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = rows[y * width + x]
      for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++) value = pick(value, rows[k * width + x])
      output[y * width + x] = value
    }
  }
  return output
}

function blur(source: Float32Array, width: number, height: number): Float32Array<ArrayBuffer> {
  const rows = new Float32Array(source.length)
  const output = new Float32Array(source.length)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      rows[i] = (source[x > 0 ? i - 1 : i] + 2 * source[i] + source[x < width - 1 ? i + 1 : i]) / 4
    }
  }
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      output[i] = (rows[y > 0 ? i - width : i] + 2 * rows[i] + rows[y < height - 1 ? i + width : i]) / 4
    }
  }
  return output
}

/** Sobel gradient of whichever channel changes most at each pixel. */
function computeGradient(channels: Float32Array[], width: number, height: number): Gradient {
  const gx = new Float32Array(width * height)
  const gy = new Float32Array(width * height)
  const magnitude = new Float32Array(width * height)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      for (const p of channels) {
        const dx = p[i + 1] - p[i - 1] + (p[i + 1 - width] - p[i - 1 - width] + p[i + 1 + width] - p[i - 1 + width]) / 2
        const dy = p[i + width] - p[i - width] + (p[i + width - 1] - p[i - width - 1] + p[i + width + 1] - p[i - width + 1]) / 2
        const m = Math.hypot(dx, dy)
        if (m > magnitude[i]) {
          magnitude[i] = m
          gx[i] = dx
          gy[i] = dy
        }
      }
    }
  }
  return { gx, gy, magnitude }
}

/** Gradient that counts as a full edge. Relative to the photo, so pale paper on a pale table still registers. */
function strongEdge(magnitude: Float32Array): number {
  const sorted = Float32Array.from(magnitude).sort()
  return clamp(sorted[Math.floor(sorted.length * 0.93)], 8, 40)
}

// ---------- Lines ----------

/** Hough transform in which each edge pixel votes only near its own gradient direction. */
function findLines({ gx, gy, magnitude }: Gradient, strong: number, width: number, height: number): Line[] {
  const reach = Math.ceil(Math.hypot(width, height))
  const span = 2 * reach + 1
  const cos = Array.from({ length: ANGLES }, (_, a) => Math.cos((a * Math.PI) / ANGLES))
  const sin = Array.from({ length: ANGLES }, (_, a) => Math.sin((a * Math.PI) / ANGLES))
  const votes = new Float32Array(ANGLES * span)

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const m = magnitude[i]
      const across = Math.abs(gx[i]) > Math.abs(gy[i]) ? 1 : width
      if (m < strong * 0.35 || m < magnitude[i - across] || m < magnitude[i + across]) continue
      const weight = Math.min(1, m / strong)
      const direction = Math.round((Math.atan2(gy[i], gx[i]) * ANGLES) / Math.PI)
      for (let k = -4; k <= 4; k++) {
        const a = (((direction + k) % ANGLES) + ANGLES) % ANGLES
        votes[a * span + Math.round(x * cos[a] + y * sin[a]) + reach] += weight
      }
    }
  }

  const smooth = new Float32Array(votes.length)
  for (let i = 1; i < votes.length - 1; i++) smooth[i] = votes[i] + 0.6 * (votes[i - 1] + votes[i + 1])

  const lines: Line[] = []
  const centreAt = (a: number) => (width / 2) * cos[a] + (height / 2) * sin[a]
  while (lines.length < MAX_LINES) {
    let top = 0
    for (let i = 0; i < smooth.length; i++) if (smooth[i] > smooth[top]) top = i
    if (smooth[top] < Math.min(width, height) * 0.1) break
    const angle = Math.floor(top / span)
    const r = (top % span) - reach
    lines.push({ nx: cos[angle], ny: sin[angle], r, isBorder: false })

    // Clear the neighbourhood, so the same edge is not found again at a slightly different angle.
    for (let offset = -4; offset <= 4; offset++) {
      const a = (angle + offset + ANGLES) % ANGLES
      const sign = a === angle + offset ? 1 : -1 // past half a turn the same line has the opposite normal
      const centre = Math.round(sign * r + centreAt(a) - sign * centreAt(angle)) + reach
      for (let q = Math.max(0, centre - 5); q <= Math.min(span - 1, centre + 5); q++) smooth[a * span + q] = 0
    }
  }
  return lines
}

const photoBorders = (width: number, height: number): Line[] => [
  { nx: 1, ny: 0, r: 1, isBorder: true },
  { nx: 1, ny: 0, r: width - 2, isBorder: true },
  { nx: 0, ny: 1, r: 1, isBorder: true },
  { nx: 0, ny: 1, r: height - 2, isBorder: true },
]

function trackLine(
  line: Line,
  [red, green, blue]: Float32Array[],
  { gx, gy, magnitude }: Gradient,
  strong: number,
  width: number,
  height: number,
): Track {
  const { nx, ny, r } = line
  const reach = Math.ceil(Math.hypot(width, height))
  const support = new Float32Array(2 * reach + 2)
  const polarity = new Float32Array(2 * reach + 2)
  if (line.isBorder) return { ...line, support, polarity }

  for (let t = -reach; t <= reach; t++) {
    const x = nx * r - ny * t
    const y = ny * r + nx * t
    let edge = 0
    let sign = 0
    if (x >= 0 && y >= 0 && x < width && y < height) {
      for (let k = -2; k <= 2; k++) {
        const px = Math.round(x + k * nx)
        const py = Math.round(y + k * ny)
        if (px < 1 || py < 1 || px > width - 2 || py > height - 2) continue
        const i = py * width + px
        const alignment = Math.abs(gx[i] * nx + gy[i] * ny) / (magnitude[i] + 1e-3)
        if (alignment > 0.9) edge = Math.max(edge, Math.min(1, magnitude[i] / strong))
      }
      const lightAt = (k: number) => {
        const i = clamp(Math.round(y + k * ny), 0, height - 1) * width + clamp(Math.round(x + k * nx), 0, width - 1)
        return 0.3 * red[i] + 0.6 * green[i] + 0.1 * blue[i]
      }
      const step = lightAt(5) - lightAt(-5)
      sign = step > 3 ? 1 : step < -3 ? -1 : 0
    }
    support[t + reach + 1] = support[t + reach] + edge
    polarity[t + reach + 1] = polarity[t + reach] + sign
  }
  return { ...line, support, polarity }
}

// ---------- Quads ----------

function findQuads(tracks: Track[], width: number, height: number): Quad[] {
  const pairs: [Track, Track][] = []
  for (const [i, a] of tracks.entries()) {
    for (const b of tracks.slice(i + 1)) {
      const parallel = a.nx * b.nx + a.ny * b.ny
      if (Math.abs(parallel) < 0.8) continue
      const fromCentre = ({ nx, ny, r }: Track) => (nx * width) / 2 + (ny * height) / 2 - r
      const gap = Math.abs(fromCentre(a) - fromCentre(b) * Math.sign(parallel))
      if (gap > Math.min(width, height) * 0.15) pairs.push([a, b])
    }
  }

  const quads: Quad[] = []
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const quad = scoreQuad(pairs[i], pairs[j], width, height)
      if (quad) quads.push(quad)
    }
  }
  return quads
}

function scoreQuad([a, b]: [Track, Track], [c, d]: [Track, Track], width: number, height: number): Quad | null {
  if (Math.abs(a.nx * c.nx + a.ny * c.ny) > 0.6) return null
  if (Number(a.isBorder) + Number(b.isBorder) + Number(c.isBorder) + Number(d.isBorder) > 2) return null

  const margin = 0.03 * Math.max(width, height)
  const points: Point[] = []
  for (const point of [intersect(a, c), intersect(c, b), intersect(b, d), intersect(d, a)]) {
    if (!point || point.x <= -margin || point.y <= -margin || point.x >= width + margin || point.y >= height + margin) return null
    points.push(point)
  }
  const corners = turns(points)
  if (!corners.every((turn) => turn >= 0.7) && !corners.every((turn) => turn <= -0.7)) return null

  let doubleArea = 0
  points.forEach((p, i) => (doubleArea += p.x * points[(i + 1) % 4].y - points[(i + 1) % 4].x * p.y))
  const area = Math.abs(doubleArea) / 2 / (width * height)
  if (area < MIN_AREA) return null

  const centre = { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) }
  const lines = [a, c, b, d]
  const sides = lines.map((line, i) => scoreSide(line, points[(i + 3) % 4], points[i], centre))
  const weakest = Math.min(...sides.map((side) => side.support))
  if (weakest < 0.2) return null
  // The paper runs out of the frame only between two edges that are clearly visible.
  if (lines.some((line, i) => line.isBorder && (sides[(i + 1) % 4].support < 0.6 || sides[(i + 3) % 4].support < 0.6))) return null

  const score =
    0.6 * mean(sides.map((side) => side.support)) +
    0.4 * weakest +
    0.25 * mean(sides.map((side) => side.brighterInside)) -
    0.3 * mean(sides.map((side) => side.overrun)) +
    0.2 * Math.sqrt(area)
  return { points, lines, score }
}

function scoreSide(line: Track, from: Point, to: Point, centre: Point) {
  if (line.isBorder) return { support: BORDER_SUPPORT, brighterInside: 0.3, overrun: 0 }

  const along = (p: Point) => -line.ny * p.x + line.nx * p.y
  const start = Math.min(along(from), along(to))
  const end = Math.max(along(from), along(to))
  const length = end - start

  // A long gap in the edge gives away a side stretched beyond the paper.
  let gap = 1
  for (let i = 0; i < 5; i++) {
    const part = (k: number) => start + 2 + (k * (length - 4)) / 5
    gap = Math.min(gap, average(line.support, part(i), part(i + 1)))
  }
  const inward = Math.sign(line.nx * centre.x + line.ny * centre.y - line.r)
  const beyond = Math.max(8, length * 0.15)
  return {
    support: 0.8 * average(line.support, start + 2, end - 2) + 0.2 * gap,
    brighterInside: inward * average(line.polarity, start + 2, end - 2),
    /** An edge that continues past the corner belongs to something else, like a table. */
    overrun: (average(line.support, start - beyond, start - 4) + average(line.support, end + 4, end + beyond)) / 2,
  }
}

/** Mean between two positions on a line, read from its running sums. */
function average(sums: Float32Array, from: number, to: number): number {
  const reach = (sums.length - 2) / 2
  const i = clamp(Math.round(from) + reach, 0, sums.length - 1)
  const j = clamp(Math.round(to) + reach, 0, sums.length - 1)
  return j > i ? (sums[j] - sums[i]) / (j - i) : 0
}

function intersect(a: Line, b: Line): Point | null {
  const det = a.nx * b.ny - a.ny * b.nx
  if (Math.abs(det) < 1e-6) return null
  return { x: (a.r * b.ny - b.r * a.ny) / det, y: (a.nx * b.r - b.nx * a.r) / det }
}

// ---------- Refinement ----------

/** Fits each side again at a higher resolution. Returns points in units of the photo width. */
function refine(image: Pixels, quad: Quad, searchWidth: number): Point[] {
  const { width, height } = image
  const scale = width / searchWidth
  const gradient = computeGradient(splitChannels(image, 0), width, height)
  const lines = quad.lines.map((line, i) => {
    const scaled = { ...line, r: line.r * scale }
    if (line.isBorder) return scaled
    const [from, to] = [quad.points[(i + 3) % 4], quad.points[i]]
    return fitLine(edgePoints(scaled, from, to, gradient, width, height, scale)) ?? scaled
  })

  return quad.points.map((point, i) => {
    const rough = { x: point.x / searchWidth, y: point.y / searchWidth }
    const fitted = intersect(lines[i], lines[(i + 1) % 4])
    if (!fitted) return rough
    const fine = { x: fitted.x / width, y: fitted.y / width }
    return distance(fine, rough) < 0.03 ? fine : rough
  })
}

/** The strongest edge near the line at regular steps between two points given at search scale. */
function edgePoints(
  { nx, ny }: Line,
  from: Point,
  to: Point,
  { gx, gy }: Gradient,
  width: number,
  height: number,
  scale: number,
): Point[] {
  const reach = Math.round(3.5 * scale)
  const points: Point[] = []
  for (let t = 0.04; t <= 0.96; t += 0.0115) {
    const x = (from.x + (to.x - from.x) * t) * scale
    const y = (from.y + (to.y - from.y) * t) * scale
    let strongest = 0
    let shift = 0
    for (let k = -reach; k <= reach; k++) {
      const px = Math.round(x + k * nx)
      const py = Math.round(y + k * ny)
      if (px < 1 || py < 1 || px > width - 2 || py > height - 2) continue
      const i = py * width + px
      const edge = Math.abs(gx[i] * nx + gy[i] * ny) * (1 - (0.3 * Math.abs(k)) / reach)
      if (edge > strongest) {
        strongest = edge
        shift = k
      }
    }
    if (strongest > 6) points.push({ x: x + shift * nx, y: y + shift * ny })
  }
  return points
}

/** Least-squares line that repeatedly lowers the weight of outliers, like a finger over the edge. */
function fitLine(points: Point[]): Line | null {
  if (points.length < 20) return null
  let line: Line = { nx: 0, ny: 0, r: 0, isBorder: false }
  const weights = points.map(() => 1)
  for (let round = 0; round < 12; round++) {
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const mx = points.reduce((sum, p, i) => sum + weights[i] * p.x, 0) / total
    const my = points.reduce((sum, p, i) => sum + weights[i] * p.y, 0) / total
    let [xx, xy, yy] = [0, 0, 0]
    points.forEach((p, i) => {
      xx += weights[i] * (p.x - mx) ** 2
      xy += weights[i] * (p.x - mx) * (p.y - my)
      yy += weights[i] * (p.y - my) ** 2
    })
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
    const [nx, ny] = [-Math.sin(angle), Math.cos(angle)]
    line = { nx, ny, r: nx * mx + ny * my, isBorder: false }
    points.forEach((p, i) => (weights[i] = 1 / (1 + ((nx * p.x + ny * p.y - line.r) / 1.5) ** 2)))
  }
  return line
}

/** Clockwise, starting with the corner nearest the top left of the photo. */
function orderCorners(points: Point[]): Corners {
  const centre = { x: mean(points.map((p) => p.x)), y: mean(points.map((p) => p.y)) }
  const angle = (p: Point) => Math.atan2(p.y - centre.y, p.x - centre.x)
  const sorted = [...points].sort((a, b) => angle(a) - angle(b))
  const first = sorted.reduce((top, p, i) => (p.x + p.y < sorted[top].x + sorted[top].y ? i : top), 0)
  return toCorners(sorted.map((_, i) => sorted[(first + i) % 4]))
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
