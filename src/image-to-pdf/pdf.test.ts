import { expect, test } from 'vitest'
import { buildPdf, placeOnA4 } from './pdf.ts'

const page = (bytes: string, width: number, height: number) => ({ jpeg: new Blob([bytes]), width, height })

test('a page close to A4 proportions fills the whole sheet', () => {
  expect(placeOnA4(1000, 1400)).toEqual({ pageWidth: 595.28, pageHeight: 841.89, x: 0, y: 0, width: 595.28, height: 841.89 })
})

test('a wide page gets a landscape sheet', () => {
  const { pageWidth, pageHeight } = placeOnA4(1414, 1000)
  expect([pageWidth, pageHeight]).toEqual([841.89, 595.28])
})

test('a receipt is centred and keeps its proportions', () => {
  const place = placeOnA4(500, 2000)
  expect(place.height).toBeCloseTo(841.89)
  expect(place.width / place.height).toBeCloseTo(0.25)
  expect(place.x).toBeCloseTo((595.28 - place.width) / 2)
  expect(place.y).toBeCloseTo(0)
})

test('the xref table points at the exact offset of every object', async () => {
  const pdf = buildPdf([page('first-żółty', 10, 14), page('second', 14, 10)])
  const bytes = Buffer.from(await pdf.arrayBuffer())
  const text = bytes.toString('latin1')

  expect(pdf.type).toBe('application/pdf')
  expect(text.startsWith('%PDF-1.4')).toBe(true)
  expect(text).toContain('/Count 2')

  const xref = Number(text.match(/startxref\n(\d+)/)![1])
  expect(text.slice(xref, xref + 4)).toBe('xref')
  const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((match) => Number(match[1]))
  expect(offsets).toHaveLength(8)
  offsets.forEach((offset, i) => expect(text.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true))
})
