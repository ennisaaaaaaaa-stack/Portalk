/**
 * OKLCH ↔ sRGB（Björn Ottosson 的 OKLab 公式）。给「按背景推导配色」的模块用（粒子球亮色配色等）：
 * OKLCH 的 L 是感知均匀的亮度，两个颜色 L 差多少就是肉眼看到的亮度差——HSL 的 L 做不到这一点。
 */

export type Triplet = [number, number, number]
/** [L 0..1, C 0..~0.37, H 0..360] */
export type Oklch = Triplet

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linearToSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

export function srgbToOklch([r, g, b]: Triplet): Oklch {
  const lr = srgbToLinear(r / 255)
  const lg = srgbToLinear(g / 255)
  const lb = srgbToLinear(b / 255)
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
  const l_ = Math.cbrt(l)
  const m_ = Math.cbrt(m)
  const s_ = Math.cbrt(s)
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_
  const C = Math.hypot(a, bb)
  const H = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  return [L, C, H]
}

const inGamut = (L: number, C: number, H: number): boolean => {
  const h = (H * Math.PI) / 180
  const a = Math.cos(h) * C
  const b = Math.sin(h) * C
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  return lr >= -0.0001 && lr <= 1.0001 && lg >= -0.0001 && lg <= 1.0001 && lb >= -0.0001 && lb <= 1.0001
}

/** OKLCH → sRGB（0..255）。超出 sRGB 色域时按比例降彩度直到落回色域内（色相与亮度不动） */
export function oklchToSrgb(L: number, C: number, H: number): Triplet {
  let chroma = Math.max(0, C)
  while (chroma > 0.0005 && !inGamut(L, chroma, H)) chroma *= 0.92
  const h = (H * Math.PI) / 180
  const a = Math.cos(h) * chroma
  const b = Math.sin(h) * chroma
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.291485548 * b
  const l = l_ ** 3
  const m = m_ ** 3
  const s = s_ ** 3
  const lr = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  const clip = (v: number): number => Math.round(Math.min(1, Math.max(0, linearToSrgb(v))) * 255)
  return [clip(lr), clip(lg), clip(lb)]
}

/** 规范色相差（0..180）：比较两个色相离得多远 */
export function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(((h1 - h2) % 360 + 360) % 360)
  return d > 180 ? 360 - d : d
}
