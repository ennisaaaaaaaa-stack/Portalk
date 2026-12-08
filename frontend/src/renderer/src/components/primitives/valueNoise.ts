/** 2D 值噪声：hash 网格 + smoothstep 插值（LiquidRing / LiquidBar 的水银表面反光共用） */
export function makeValueNoise(): (x: number, y: number) => number {
  const hash = (ix: number, iy: number): number => {
    let h = (ix * 374761393 + iy * 668265263) | 0
    h = (h ^ (h >>> 13)) * 1274126177
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const fade = (t: number): number => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const fx = x - ix
    const fy = y - iy
    const a = hash(ix, iy)
    const b = hash(ix + 1, iy)
    const c = hash(ix, iy + 1)
    const d = hash(ix + 1, iy + 1)
    const ux = fade(fx)
    const uy = fade(fy)
    return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy
  }
}
