export interface PdfPage {
  jpeg: Blob
  width: number
  height: number
}

const A4_SHORT = 595.28
const A4_LONG = 841.89
/** Perspective skews the page ratio by a few percent, so stretch near-A4 pages to the full sheet. */
const A4_TOLERANCE = 0.05

export function placeOnA4(width: number, height: number) {
  const landscape = width > height
  const pageWidth = landscape ? A4_LONG : A4_SHORT
  const pageHeight = landscape ? A4_SHORT : A4_LONG

  if (Math.abs(width / height / (pageWidth / pageHeight) - 1) <= A4_TOLERANCE) {
    return { pageWidth, pageHeight, x: 0, y: 0, width: pageWidth, height: pageHeight }
  }

  const scale = Math.min(pageWidth / width, pageHeight / height)
  const [w, h] = [width * scale, height * scale]
  return { pageWidth, pageHeight, x: (pageWidth - w) / 2, y: (pageHeight - h) / 2, width: w, height: h }
}

/**
 * Assembles a PDF from finished JPEG files without loading them into memory. Synchronous,
 * because sharing must start within the user gesture that triggered it.
 */
export function buildPdf(pages: PdfPage[]): Blob {
  const parts: BlobPart[] = []
  const offsets: number[] = []
  let size = 0

  // All text is ASCII, so string length equals byte count.
  const text = (value: string) => {
    parts.push(value)
    size += value.length
  }
  const object = (body: string, stream?: Blob) => {
    offsets.push(size)
    text(`${offsets.length} 0 obj\n${body}\n`)
    if (stream) {
      text('stream\n')
      parts.push(stream)
      size += stream.size
      text('\nendstream\n')
    }
    text('endobj\n')
  }

  const pageId = (index: number) => 3 + index * 3

  text('%PDF-1.4\n')
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`)

  pages.forEach(({ jpeg, width, height }, i) => {
    const id = pageId(i)
    const place = placeOnA4(width, height)
    const box = [place.width, 0, 0, place.height, place.x, place.y].map((n) => n.toFixed(2)).join(' ')
    const content = new Blob([`q ${box} cm /Im Do Q`])

    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${place.pageWidth} ${place.pageHeight}] ` +
        `/Resources << /XObject << /Im ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    )
    object(`<< /Length ${content.size} >>`, content)
    object(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB ` +
        `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>`,
      jpeg,
    )
  })

  const xref = size
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  text(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${entries}`)
  text(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)

  return new Blob(parts, { type: 'application/pdf' })
}
