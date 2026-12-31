import { expect, test } from 'vitest'
import { enhance, type Pixels } from './enhance.ts'

type Rgb = [number, number, number]

/** A 400×560 sheet lit unevenly: from full light on the left to 45% on the right. */
function sheet(paint: (x: number, y: number) => Rgb): Pixels {
  const [width, height] = [400, 560]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light = 1 - 0.55 * (x / width)
      data.set([...paint(x, y).map((v) => v * light), 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

const at = ({ data, width }: Pixels, x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)]
const paper: Rgb = [225, 215, 195]
const isText = (x: number, y: number) => y % 20 < 4 && x % 9 < 4
const text = (x: number, y: number): Rgb => (isText(x, y) ? [40, 38, 35] : paper)

test.each(['color', 'gray', 'bw'] as const)('%s: removes shadow and yellowing, keeps text dark', (mode) => {
  const pixels = sheet(text)
  enhance(pixels, mode)
  for (const x of [15, 204, 384]) {
    expect(Math.min(...at(pixels, x, 250))).toBeGreaterThan(245)
    expect(Math.max(...at(pixels, Math.floor(x / 9) * 9 + 1, 261))).toBeLessThan(70)
  }
})

test('color keeps the stamp colour, gray removes it', () => {
  const stamp = (x: number, y: number): Rgb => (x > 180 && x < 210 && y > 280 && y < 310 ? [40, 60, 170] : text(x, y))
  const color = sheet(stamp)
  enhance(color, 'color')
  const [r, , b] = at(color, 195, 295)
  expect(b - r).toBeGreaterThan(80)

  const gray = sheet(stamp)
  enhance(gray, 'gray')
  expect(new Set(at(gray, 195, 295)).size).toBe(1)
})

test('original changes nothing', () => {
  const pixels = sheet(text)
  const before = pixels.data.slice()
  enhance(pixels, 'original')
  expect(pixels.data).toEqual(before)
})

test('an entirely dark photo does not turn into noise', () => {
  const pixels = sheet(() => [12, 12, 12])
  enhance(pixels, 'color')
  expect(Math.max(...at(pixels, 200, 280))).toBeLessThan(120)
})

test('faint pencil writing stays legible', () => {
  const pencil = (x: number, y: number): Rgb => (isText(x, y) ? [172, 164, 149] : paper)
  const color = sheet(pencil)
  enhance(color, 'color')
  expect(Math.max(...at(color, 199, 261))).toBeLessThan(165)

  const bw = sheet(pencil)
  enhance(bw, 'bw')
  expect(Math.max(...at(bw, 199, 261))).toBeLessThan(110)
})
