export type Mode = 'color' | 'gray' | 'bw' | 'original'

export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>
  width: number
  height: number
}

/** Number of background blocks along the longer side. */
const GRID = 64
/** Radius (in blocks) below which dark patches count as content, not shadow. */
const CONTENT_RADIUS = 3
/** Paper is never darker than this; without the floor we would amplify noise. */
const MIN_BACKGROUND = 40
const LUT_SIZE = 1024
/** Largest pixel-to-background ratio the table covers. */
const LUT_RANGE = 1.25

/**
 * Makes a photo look like a scan: estimates the light and paper colour at every point,
 * divides the image by them and boosts contrast. Modifies the pixels in place.
 */
export function enhance(pixels: Pixels, mode: Mode): void {
  if (mode === 'original') return

  const { data, width, height } = pixels
  const block = Math.max(8, Math.ceil(Math.max(width, height) / GRID))
  const columns = Math.ceil(width / block)
  const rows = Math.ceil(height / block)
  const background = estimateBackground(pixels, block, columns, rows)
  const curve = mode === 'bw' ? levels(0.7, 0.88, 1) : levels(0.2, 0.92, 1.9)
  const toIndex = (LUT_SIZE - 1) / LUT_RANGE

  const line = new Float32Array(columns * 3)
  for (let y = 0; y < height; y++) {
    const gy = clamp((y + 0.5) / block - 0.5, 0, rows - 1)
    const y0 = Math.floor(gy)
    const y1 = Math.min(y0 + 1, rows - 1)
    for (let i = 0; i < line.length; i++) {
      line[i] = lerp(background[y0 * columns * 3 + i], background[y1 * columns * 3 + i], gy - y0)
    }

    for (let x = 0; x < width; x++) {
      const gx = clamp((x + 0.5) / block - 0.5, 0, columns - 1)
      const x0 = Math.floor(gx)
      const left = x0 * 3
      const right = Math.min(x0 + 1, columns - 1) * 3
      const t = gx - x0
      const i = (y * width + x) * 4

      const r = data[i] / lerp(line[left], line[right], t)
      const g = data[i + 1] / lerp(line[left + 1], line[right + 1], t)
      const b = data[i + 2] / lerp(line[left + 2], line[right + 2], t)

      if (mode === 'color') {
        data[i] = curve[Math.min(LUT_SIZE - 1, (r * toIndex) | 0)]
        data[i + 1] = curve[Math.min(LUT_SIZE - 1, (g * toIndex) | 0)]
        data[i + 2] = curve[Math.min(LUT_SIZE - 1, (b * toIndex) | 0)]
      } else {
        const luma = 0.299 * r + 0.587 * g + 0.114 * b
        data[i] = data[i + 1] = data[i + 2] = curve[Math.min(LUT_SIZE - 1, (luma * toIndex) | 0)]
      }
    }
  }
}

/** Gamma above 1 darkens midtones, so faint writing does not vanish with the background. */
function levels(black: number, white: number, gamma: number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(LUT_SIZE)
  for (let i = 0; i < LUT_SIZE; i++) {
    const ratio = (i / (LUT_SIZE - 1)) * LUT_RANGE
    lut[i] = 255 * clamp((ratio - black) / (white - black), 0, 1) ** gamma
  }
  return lut
}

/** Blank paper colour in every grid block, as interleaved RGB. */
function estimateBackground({ data, width, height }: Pixels, block: number, columns: number, rows: number): Float32Array {
  const grid = new Float32Array(columns * rows * 3)
  const step = Math.max(1, Math.floor(block / 16))
  const histogram = new Uint32Array(3 * 64)

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      histogram.fill(0)
      let count = 0
      for (let y = row * block; y < Math.min(height, (row + 1) * block); y += step) {
        for (let x = column * block; x < Math.min(width, (column + 1) * block); x += step) {
          const i = (y * width + x) * 4
          histogram[data[i] >> 2]++
          histogram[64 + (data[i + 1] >> 2)]++
          histogram[128 + (data[i + 2] >> 2)]++
          count++
        }
      }
      for (let channel = 0; channel < 3; channel++) {
        // Text covers a minority of the block, so a bright percentile hits paper rather than glare.
        let left = count * 0.15
        let bin = 63
        while (bin > 0 && (left -= histogram[channel * 64 + bin]) > 0) bin--
        grid[(row * columns + column) * 3 + channel] = Math.max(MIN_BACKGROUND, bin * 4 + 2)
      }
    }
  }

  // Closing fills dark content (stamps, photos) with the surrounding colour and keeps wide shadows.
  const max = (values: number[]) => Math.max(...values)
  const min = (values: number[]) => Math.min(...values)
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const apply = (input: Float32Array, radius: number, combine: typeof max) => filterGrid(input, columns, rows, radius, combine)
  const closed = apply(apply(grid, CONTENT_RADIUS, max), CONTENT_RADIUS, min)
  return apply(apply(closed, 1, mean), 1, mean)
}

/** Separable filter: rows first, then columns. */
function filterGrid(
  source: Float32Array,
  columns: number,
  rows: number,
  radius: number,
  combine: (values: number[]) => number,
): Float32Array {
  const pass = (input: Float32Array, dx: number, dy: number) => {
    const output = new Float32Array(input.length)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        for (let channel = 0; channel < 3; channel++) {
          const values: number[] = []
          for (let k = -radius; k <= radius; k++) {
            const [nx, ny] = [x + k * dx, y + k * dy]
            if (nx >= 0 && nx < columns && ny >= 0 && ny < rows) values.push(input[(ny * columns + nx) * 3 + channel])
          }
          output[(y * columns + x) * 3 + channel] = combine(values)
        }
      }
    }
    return output
  }
  return pass(pass(source, 1, 0), 0, 1)
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
