export interface Point {
  x: number
  y: number
}

export interface Corners {
  topLeft: Point
  topRight: Point
  bottomRight: Point
  bottomLeft: Point
}

/** Clockwise from the top left. */
export const CORNER_NAMES = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const

export const toPoints = (corners: Corners): Point[] => CORNER_NAMES.map((name) => corners[name])

export function toCorners([topLeft, topRight, bottomRight, bottomLeft]: Point[]): Corners {
  return { topLeft, topRight, bottomRight, bottomLeft }
}

/** Sine of the turn at each corner: positive for a clockwise turn on screen, near zero for a flat corner. */
export function turns(points: Point[]): number[] {
  return points.map((b, i) => {
    const a = points[(i + 3) % 4]
    const c = points[(i + 1) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    return cross / (distance(a, b) * distance(b, c) || 1)
  })
}

export const isConvex = (corners: Corners): boolean => turns(toPoints(corners)).every((turn) => turn > 0.02)

export const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y)
