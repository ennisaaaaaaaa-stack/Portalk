/**
 * 玻璃 / 粒子 / 金属 三条色相链的总控（外观面板）。
 *
 * 所有变换永远从 BASELINE 出厂快照计算——无论页面残留什么 inline 状态，
 * 写出的都是干净结果（基线污染免疫）。改完广播 TOKENS_REV_EVENT，
 * canvas 组件（液环/粒子球/金属角）监听后重读 token 重绘。
 *
 * ⚠ BASELINE 与 tokens.css 保持同步：改出厂色值时两处一起改。
 */

/** canvas 组件的重绘信号（任一色链被调整后触发） */
export const TOKENS_REV_EVENT = 'orbit-tokens-changed'

type RGB = [number, number, number]

// ---------- 出厂基线（= tokens.css 默认值） ----------

/** 玻璃色链：光场/选中态/焦点环/语音光谱 + disperse 九色板（内壁透色光场） */
const GLASS_BASELINE: Record<string, RGB> = {
  '--orbit-accent': [92, 172, 255],
  '--orbit-accent-deep': [63, 126, 255],
  '--orbit-focus': [126, 156, 255],
  '--orbit-voice-flow-blue-a': [84, 156, 255],
  '--orbit-voice-flow-blue-b': [128, 182, 255],
  '--orbit-voice-flow-blue-c': [128, 161, 255],
  '--orbit-voice-flow-blue-d': [78, 124, 255],
  '--orbit-voice-flow-blue-e': [110, 168, 255],
  '--orbit-voice-flow-blue-f': [180, 212, 255],
  '--orbit-voice-flow-icyan': [158, 220, 255],
  '--orbit-disperse-lemon': [245, 240, 159],
  '--orbit-disperse-mint': [239, 255, 207],
  '--orbit-disperse-cyan': [142, 197, 217],
  '--orbit-disperse-lilac': [187, 142, 222],
  '--orbit-disperse-lavender': [159, 142, 222],
  '--orbit-disperse-indigo': [108, 94, 215],
  '--orbit-disperse-indigo-deep': [94, 99, 215],
  '--orbit-disperse-blue': [85, 130, 244],
  '--orbit-disperse-sky': [103, 164, 255]
}

/** 场景主题对玻璃链基线的就地改写（= tokens.css 场景段）：晨光水纹把 accent 指到 accent-deep（「蓝统一」）。旋钮链永远从基线算，
 *  基线就得认场景——不然一碰旋钮 / 一按「恢复默认」，accent 就回到出厂的偏青蓝，和这个场景的蓝玻璃对不上。
 *  解算器写完场景标记会调 reapplyGlassGrade()，换了场景整条链按新基线重写 */
const SCENE_GLASS_BASELINE: Record<string, Record<string, RGB>> = {
  ripples: { '--orbit-accent': [63, 126, 255] }
}

/** 晨光水纹的蓝玻璃色族（⚠ 与 tokens.css 场景段同步）：Agent 泡 / 选中行 / 顶栏选中格 / 设置与记录浮窗 / 身份栏状态条的
 *  体色和边光。2026-12-05 用户「设置里的玻璃效果无法真正调节亮色白背景里的玻璃感觉」——这族原先写死在场景段里，色调 / 饱和 /
 *  明暗三个旋钮只转得到 accent 那族小件，大面的玻璃纹丝不动 → 一并套用同一组变换。分两档：
 *  - 体色（纸白字压在上面）：保亮度的变换（transformBody），明暗只往下调
 *  - 边光：和 accent 族同一个变换，明暗两头都调 */
const BLUE_GLASS_BODY: Record<string, RGB> = {
  '--orbit-blue-tint': [5, 69, 244],
  '--orbit-blue-sheet-tint': [14, 56, 196],
  '--orbit-blue-glass-top': [46, 96, 232],
  '--orbit-blue-glass-bot': [36, 82, 218],
  '--orbit-glass-blue': [36, 86, 228],
  '--orbit-blue-glass-ink': [8, 20, 64]
}
const BLUE_GLASS_LIGHT: Record<string, RGB> = {
  '--orbit-blue-glass-edge': [150, 198, 255],
  '--orbit-blue-glass-mist': [110, 168, 255],
  '--orbit-blue-glass-glow': [63, 126, 255]
}

/** 粒子色链：星球沙粒彩点（ParticleOrb 全部粒子色，含思考动画迷你球） */
const PARTICLE_BASELINE: Record<string, RGB> = {
  '--orbit-particle-accent': [92, 172, 255],
  '--orbit-particle-sand-shallow': [208, 220, 250],
  '--orbit-particle-sand-light': [162, 192, 246],
  '--orbit-particle-sand-mid': [108, 152, 238],
  '--orbit-particle-sand-deep': [70, 104, 200],
  '--orbit-particle-sand-lilac': [190, 174, 238],
  '--orbit-particle-dot-sky': [103, 164, 255],
  '--orbit-particle-dot-lilac': [187, 142, 222],
  '--orbit-particle-dot-lavender': [159, 142, 222],
  '--orbit-particle-dot-indigo': [108, 94, 215],
  '--orbit-particle-dot-indigo-deep': [94, 99, 215],
  '--orbit-particle-dot-blue': [85, 130, 244]
}

// ---------- 状态 ----------

const glassGrade = { hueDelta: 0, sat: 1, light: 1 }
const particleGrade = { hueDelta: 0, sat: 1 }

// ---------- 色彩数学 ----------

function rgbToHsl([r, g, b]: RGB): RGB {
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return [h * 360, s, l]
}

function hslToRgb([h, s, l]: RGB): RGB {
  const hn = (((h % 360) + 360) % 360) / 360
  const sc = Math.min(1, Math.max(0, s))
  const lc = Math.min(1, Math.max(0, l))
  if (sc === 0) {
    const v = Math.round(lc * 255)
    return [v, v, v]
  }
  const q = lc < 0.5 ? lc * (1 + sc) : lc + sc - lc * sc
  const p = 2 * lc - q
  const channel = (t: number): number => {
    let tn = t
    if (tn < 0) tn += 1
    if (tn > 1) tn -= 1
    if (tn < 1 / 6) return p + (q - p) * 6 * tn
    if (tn < 1 / 2) return q
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
    return p
  }
  return [
    Math.round(channel(hn + 1 / 3) * 255),
    Math.round(channel(hn) * 255),
    Math.round(channel(hn - 1 / 3) * 255)
  ]
}

/** 从基线成员算出变换后的 RGB：hue 平移 → S 缩放 → L 缩放 */
function transform(base: RGB, hueDelta: number, satScale: number, lightScale: number): RGB {
  const [h, s, l] = rgbToHsl(base)
  if (s === 0) return base // 无彩色不参与（灰保持灰）
  return hslToRgb([h + hueDelta, s * satScale, l * lightScale])
}

/** 这条链在当前场景下的基线 */
function baselineOf(baseline: Record<string, RGB>): Record<string, RGB> {
  const scene = SCENE_GLASS_BASELINE[document.documentElement.dataset.backdropScene ?? '']
  return scene ? { ...baseline, ...scene } : baseline
}

/** 相对亮度（Rec.709，含 gamma） */
function relLum([r, g, b]: RGB): number {
  const f = (v: number): number => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** 体色的变换（纸白字压在上面的那几枚）：HSL 的「明度」不是亮度——宝蓝 (5,69,244) 的明度 49%，抽成同明度的灰，相对亮度从
 *  0.11 涨到 0.20，再混上底色纸白字就立不住（算过：饱和 0 时白字对比 4.4 → 3.1）。所以体色按亮度定：平移色相 / 缩放饱和之后
 *  二分明度，让亮度回到「原亮度 × 明暗」。明暗只往下调（上限 = 出厂档），再亮白字同样立不住；抽成灰时目标亮度再压一档
 *  （灰体混上白底之后比同亮度的彩体更显亮） */
function transformBody(base: RGB, hueDelta: number, sat: number, light: number): RGB {
  if (hueDelta % 360 === 0 && sat === 1 && light >= 1) return base
  const [h, s] = rgbToHsl(base)
  const nextSat = Math.min(1, s * sat)
  const target = relLum(base) * Math.min(1, light) * (1 - 0.25 * (1 - Math.min(1, sat)))
  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2
    if (relLum(hslToRgb([h + hueDelta, nextSat, mid])) < target) lo = mid
    else hi = mid
  }
  return hslToRgb([h + hueDelta, nextSat, (lo + hi) / 2])
}

/** 每个成员套同一变换后内联写到根上 */
function writeFamily(
  baseline: Record<string, RGB>,
  hueDelta: number,
  sat: number,
  light: number,
  grade: (base: RGB) => RGB = (base) => transform(base, hueDelta, sat, light)
): void {
  const effective = baselineOf(baseline)
  for (const [name, base] of Object.entries(effective)) {
    document.documentElement.style.setProperty(name, grade(base).join(' '))
  }
}

/** 晨光水纹的蓝玻璃色族：体色保亮度，边光同 accent 族 */
function writeBlueGlass(hueDelta: number, sat: number, light: number): void {
  writeFamily(BLUE_GLASS_BODY, hueDelta, sat, light, (base) => transformBody(base, hueDelta, sat, light))
  writeFamily(BLUE_GLASS_LIGHT, hueDelta, sat, light)
}

function kick(): void {
  window.dispatchEvent(new CustomEvent(TOKENS_REV_EVENT))
}

// ---------- 玻璃链（色调 / 饱和 / 明暗 三旋钮组合） ----------

/** 基线 accent 的原生色相（玻璃色调滑条的默认位） */
export function baselineAccentHue(): number {
  return Math.round(rgbToHsl(baselineOf(GLASS_BASELINE)['--orbit-accent'])[0])
}

/** 当前玻璃色调（绝对色相，0..359） */
export function currentAccentHue(): number {
  return (((baselineAccentHue() + glassGrade.hueDelta) % 360) + 360) % 360
}

/**
 * 玻璃链整体变换：绝对色相 + 饱和缩放（0=灰，1=原，上限 1.5）+ 明暗缩放（0.6..1.4）。
 * 冰霜滤镜（feFlood/背景/G 通道鬼影）不逐 token 变换，由 --orbit-frost-hue-rotate
 * 在滤镜输出端统一上色——一次覆盖，且不与 token 旋转叠加成双重色相。
 */
export function setGlassGrade(hue: number, sat: number, light: number): void {
  const baseH = rgbToHsl(baselineOf(GLASS_BASELINE)['--orbit-accent'])[0]
  glassGrade.hueDelta = hue - baseH
  glassGrade.sat = Math.min(1.5, Math.max(0, sat))
  glassGrade.light = Math.min(1.4, Math.max(0.4, light))
  writeFamily(GLASS_BASELINE, glassGrade.hueDelta, glassGrade.sat, glassGrade.light)
  writeBlueGlass(glassGrade.hueDelta, glassGrade.sat, glassGrade.light)
  // 饱和/明暗谱带跟随当前色调；冰霜滤镜输出整体上色（鬼影/背景/flood 一次覆盖）
  document.documentElement.style.setProperty('--orbit-accent-hue', String(Math.round(hue)))
  document.documentElement.style.setProperty('--orbit-frost-hue-rotate', `${glassGrade.hueDelta}deg`)
  kick()
}

/** 玻璃链恢复出厂（色调/饱和/明暗全回默认） */
export function resetGlassGrade(): void {
  glassGrade.hueDelta = 0
  glassGrade.sat = 1
  glassGrade.light = 1
  writeFamily(GLASS_BASELINE, 0, 1, 1)
  writeBlueGlass(0, 1, 1)
  document.documentElement.style.setProperty('--orbit-accent-hue', String(baselineAccentHue()))
  document.documentElement.style.setProperty('--orbit-frost-hue-rotate', '0deg')
  kick()
}

/** 当前玻璃 grade（外观面板重开回填滑条） */
export function getGlassGrade(): { hue: number; sat: number; light: number } {
  return {
    hue: currentAccentHue(),
    sat: glassGrade.sat,
    light: glassGrade.light
  }
}

/** 换场景后按新场景的基线把两条链重写一遍（解算器写完场景标记时调）。体色覆盖率 / 透光增强那几枚数值 token 是解算器自己写的，这里不碰 */
export function reapplyGlassGrade(): void {
  writeFamily(GLASS_BASELINE, glassGrade.hueDelta, glassGrade.sat, glassGrade.light)
  writeBlueGlass(glassGrade.hueDelta, glassGrade.sat, glassGrade.light)
}

// ---------- 粒子链（色相偏移 + 饱和：低饱和 = 金属灰白质感） ----------

/** 粒子链全局变换：色相偏移（-180..180，0 = 原色）+ 饱和缩放（0=银灰，1=原彩）；
 *  星球沙粒/彩点/思考动画迷你球全跟随 */
export function setParticleGrade(hueDelta: number, sat: number): void {
  particleGrade.hueDelta = hueDelta
  particleGrade.sat = Math.min(1.5, Math.max(0, sat))
  writeFamily(PARTICLE_BASELINE, particleGrade.hueDelta, particleGrade.sat, 1)
  kick()
}

export function getParticleGrade(): { hueDelta: number; sat: number } {
  return { hueDelta: particleGrade.hueDelta, sat: particleGrade.sat }
}

export function resetParticleGrade(): void {
  particleGrade.hueDelta = 0
  particleGrade.sat = 1
  writeFamily(PARTICLE_BASELINE, 0, 1, 1)
  kick()
}
