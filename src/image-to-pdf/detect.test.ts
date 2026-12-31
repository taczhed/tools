import { expect, test } from 'vitest'
import { detect } from './detect.ts'
import type { Pixels } from './enhance.ts'
import { toPoints, type Point } from './geometry.ts'

type Rgb = [number, number, number]

const [WIDTH, HEIGHT] = [1200, 900]
const PAGE: Point[] = [
  { x: 380, y: 120 },
  { x: 850, y: 160 },
  { x: 900, y: 800 },
  { x: 300, y: 760 },
]

/** Same on every run, unlike Math.random. */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return (n - Math.floor(n) - 0.5) * 8
}

const inside = (points: Point[], x: number, y: number) =>
  points.every((a, i) => {
    const b = points[(i + 1) % 4]
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0
  })

/** Photo source that paints the scene at whatever size the detector asks for. */
const photo = (paint: (x: number, y: number) => Rgb) => (maxSide: number): Pixels => {
  const scale = Math.min(1, maxSide / WIDTH)
  const [width, height] = [Math.round(WIDTH * scale), Math.round(HEIGHT * scale)]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grain = noise(x, y)
      data.set([...paint((x + 0.5) / scale, (y + 0.5) / scale).map((v) => v + grain), 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

const page = (points: Point[], paper: Rgb, table: Rgb) => (x: number, y: number): Rgb => {
  if (!inside(points, x, y)) return table
  const isText = y % 24 < 7 && x % 13 < 8 && inside(points, x - 60, y - 60) && inside(points, x + 60, y + 60)
  return isText ? [50, 50, 55] : paper
}

function expectCorners(result: ReturnType<typeof detect>, expected: Point[], tolerance = 6) {
  expect(result).not.toBeNull()
  toPoints(result!.corners).forEach(({ x, y }, i) => {
    expect(Math.hypot(x * WIDTH - expected[i].x, y * WIDTH - expected[i].y)).toBeLessThan(tolerance)
  })
}

test('finds a page with text on a dark table', () => {
  const result = detect(photo(page(PAGE, [235, 232, 225], [70, 50, 40])))
  expectCorners(result, PAGE)
  expect(result!.sure).toBe(true)
})

test('finds a white page on a light table', () => {
  expectCorners(detect(photo(page(PAGE, [240, 240, 238], [205, 195, 180]))), PAGE)
})

test('finds a page cut off by the edge of the photo', () => {
  const receipt = [
    { x: 400, y: -200 },
    { x: 800, y: -200 },
    { x: 830, y: 700 },
    { x: 380, y: 690 },
  ]
  const { bottomRight, bottomLeft, topLeft } = detect(photo(page(receipt, [235, 235, 235], [90, 60, 40])))!.corners
  expect(Math.hypot(bottomRight.x * WIDTH - 830, bottomRight.y * WIDTH - 700)).toBeLessThan(8)
  expect(Math.hypot(bottomLeft.x * WIDTH - 380, bottomLeft.y * WIDTH - 690)).toBeLessThan(8)
  expect(topLeft.y * WIDTH).toBeLessThan(12)
})

test('finds nothing on an empty table', () => {
  expect(detect(photo(() => [120, 100, 80]))).toBeNull()
})

test('is not sure when two pages lie side by side', () => {
  const [left, right] = [100, 640].map((x) => [
    { x, y: 150 },
    { x: x + 440, y: 150 },
    { x: x + 440, y: 760 },
    { x, y: 760 },
  ])
  const table: Rgb = [70, 50, 40]
  const result = detect(photo((x, y) => (inside(left, x, y) || inside(right, x, y) ? [235, 232, 225] : table)))
  expect(result?.sure ?? false).toBe(false)
})
