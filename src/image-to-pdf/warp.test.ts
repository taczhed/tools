import { expect, test } from 'vitest'
import type { Pixels } from './enhance.ts'
import type { Corners } from './geometry.ts'
import { warp } from './warp.ts'

/** Red grows to the right and green grows downwards, so a colour tells where a pixel came from. */
function gradient(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set([x, y, 0, 255], (y * width + x) * 4)
  }
  return { data, width, height }
}

const at = ({ data, width }: Pixels, x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)]
const quad = (...points: [number, number][]): Corners => {
  const [topLeft, topRight, bottomRight, bottomLeft] = points.map(([x, y]) => ({ x, y }))
  return { topLeft, topRight, bottomRight, bottomLeft }
}

test('the full frame comes back unchanged', () => {
  const source = gradient(120, 80)
  expect(warp(source, quad([0, 0], [120, 0], [120, 80], [0, 80]), 1000)).toEqual(source)
})

test('a skewed page fills the output from corner to corner', () => {
  const page = warp(gradient(200, 200), quad([40, 30], [150, 50], [180, 170], [20, 150]), 1000)
  const [right, bottom] = [page.width - 1, page.height - 1]
  const corners = [at(page, 0, 0), at(page, right, 0), at(page, right, bottom), at(page, 0, bottom)]
  const expected = [[40, 30], [150, 50], [180, 170], [20, 150]]
  corners.forEach(([x, y], i) => {
    expect(Math.abs(x - expected[i][0])).toBeLessThanOrEqual(2)
    expect(Math.abs(y - expected[i][1])).toBeLessThanOrEqual(2)
  })
})

test('perspective puts the centre where the diagonals cross', () => {
  const page = warp(gradient(200, 200), quad([60, 20], [140, 20], [190, 180], [10, 180]), 1000)
  const [x, y] = at(page, page.width >> 1, page.height >> 1)
  expect(Math.abs(x - 100)).toBeLessThanOrEqual(2)
  expect(Math.abs(y - 69.2)).toBeLessThanOrEqual(2)
})

test('the longer side is limited', () => {
  const page = warp(gradient(200, 100), quad([0, 0], [200, 0], [200, 100], [0, 100]), 50)
  expect([page.width, page.height]).toEqual([50, 25])
})

test('folded corners are rejected', () => {
  expect(() => warp(gradient(100, 100), quad([0, 0], [100, 100], [100, 0], [0, 100]), 100)).toThrow()
})
