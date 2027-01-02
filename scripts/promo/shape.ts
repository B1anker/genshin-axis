/** Phone layout in a vertical film, or desktop layout in a 16:9 one. */
export type Shape = 'tall' | 'wide'
export const shapes: Record<Shape, [width: number, height: number]> = { tall: [1080, 1920], wide: [1920, 1080] }
