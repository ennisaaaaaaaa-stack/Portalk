/**
 * 背景亮度采样 + 自适应解算（玻璃 A/B「光罩」的心脏）：
 * 背景图变更时把图降采样到 32×20，算平均亮度写入 --orbit-backdrop-lum（0..1），
 * 冰霜的墨罩/光罩双层按该值换位（tokens.css --glass-frost 双层 alpha 数学）；
 * 同时把文字色从字色基座向墨色偏移——亮纱上自动配墨字，暗纱上自动回原字。
 */

import { oklchToSrgb, srgbToOklch } from './oklch'
import { reapplyGlassGrade } from './accentHue'
import { sceneOf, type SceneId } from './backdropScene'

/** 采样用的降采样网格宽（32×20 ≈ 640 点，足够代表平均亮度） */
const GRID_W = 32

/** 暗档钳制值：scheme 钉暗时写进 token 的有效亮度（=出厂默认档） */
const DARK_PINNED_LUM = 0.15

/** 亮档起点（data-backdrop-mode 同阈）与钴蓝玻璃的起效斜坡宽度 */
const BRIGHT_LUM = 0.5
const GLASS_TINT_RAMP = 0.04

/** 钴蓝玻璃透色加深强度上限：k=0.86 时纯白字底压到 L≈0.15（白字 ≈4.9:1，留一档余量给次级字） */
const GLASS_TINT_K_MAX = 0.86
/** 透镜强度系数的缺省值：1 = 全力压深；--orbit-glass-lens 由主题出厂档 / 设置面板「玻璃深浅」写（2026-11-30） */
const GLASS_LENS_DEFAULT = 1

/** 钴蓝玻璃的色调明度：取背景主色的同色相同饱和、压到这一档 */
const GLASS_TINT_LIGHTNESS = 0.39

/** 填充「亮底色」的换位阈值：背景主色饱和度低于它按无彩处理（灰底 → 中性灰填充，不透强调蓝） */
const SLAB_NEUTRAL_SAT = 0.25

/** 玻璃色调的灰底闸起点：背景主色饱和度低于它按无彩处理（钴蓝色调 = 中性灰），到 SLAB_NEUTRAL_SAT 放开——
 *  行级底板早有同款闸，玻璃色调这边漏了（2026-12-03 用户「灰色背景有点泛蓝」） */
const GLASS_TINT_NEUTRAL_AT = 0.08

/** 垫白随底图亮度加实的区间（smoothstep 两端）：出厂 0.42 在 lum ≈ 0.6 的平滑底图上校准，商务灰天（实测 0.657，带颗粒）
 *  上面板要更实，字底才干净（2026-12-03 用户「这个商务风背景不应该和之前的蓝底图走一样的效果，能自适应一下背景」） */
const INK_DEEPEN_FROM = 0.5
const INK_DEEPEN_TO = 0.72

/** 粒子球深色主粒：背景主色（压暗后）向墨色再压深的比例——0 = 墨，1 = 与玻璃色调同深 */
const ORB_DEEP_MIX = 0.35

/** 星环深边的颜色：玻璃色调向墨色压深的比例——只比玻璃深一点点（环只是一根细线，
 *  压深到球体主粒那种程度会读作黑箍，2026-11-26 用户「太深色」） */
const ORB_RING_MIX = 0.12

/** 粒子球亮背景配色模板（2026-11-28 用户「能不能根据一些审美标准模板给粒子去算它应该用的亮度和色系来适应背景」）。
 *  在 OKLCH 里以背景主色为锚（L0 / C0 / H0 = 它的亮度 / 彩度 / 色相），三条规则：
 *  - 两档亮度带：粒子的亮度只落在「亮带」[L0+0.18, L0+0.30] 或「暗带」[L0−0.40, L0−0.22]。
 *    中间那段与背景亮度撞在一起——手调三版的中蓝 / 深蓝都栽在这里，怎么加权都看不见
 *  - 亮带的彩度下限：低于它，粒子在底图的白网点上读作白点
 *  - 色相取类似色和声（H0 −55° / −25°、+28° / +55°）：和画面是一家人，又有冷暖层次
 *  换别的和声（互补色、三角……）只动色相表，两条亮度带规则不变 */
const ORB_LIT_LIGHT_BAND = [0.18, 0.3] as const
const ORB_LIT_CHROMA_SCALE = 0.7
const ORB_LIT_CHROMA_MIN = 0.07
const ORB_LIT_CHROMA_MAX = 0.15

/** 彩色锚：底图里「有颜色的那部分」的 OKLCH 均值（L / C / H）。粒子球亮色配色以它为基准 */
type ChromaAnchor = { L: number; C: number; H: number }

/** 粒子球亮背景配色：五个粒色（键 = --orbit-orb-lit-<键>）。暗带锚是已有的 --orbit-orb-deep */
function deriveOrbLitPalette(anchor: ChromaAnchor): Record<'paper' | 'tint' | 'mint' | 'peri' | 'violet', Triplet> {
  const { L: L0, C: C0, H: H0 } = anchor
  const chroma = Math.min(ORB_LIT_CHROMA_MAX, Math.max(ORB_LIT_CHROMA_MIN, C0 * ORB_LIT_CHROMA_SCALE))
  const [bandLow, bandHigh] = ORB_LIT_LIGHT_BAND
  const band = (lift: number, cap: number): number => Math.min(cap, L0 + lift)
  return {
    paper: oklchToSrgb(Math.min(0.96, L0 + 0.34), 0.025, H0),
    tint: oklchToSrgb(band(bandLow + 0.02, 0.88), chroma, H0 - 25),
    mint: oklchToSrgb(band(bandHigh - 0.05, 0.9), chroma * 1.05, H0 - 55),
    peri: oklchToSrgb(band(bandLow + 0.01, 0.84), chroma * 1.15, H0 + 28),
    violet: oklchToSrgb(band(bandLow, 0.78), chroma * 1.2, H0 + 55)
  }
}

/** 钴蓝形态下气泡透镜的亮度乘数（backdrop-filter brightness） */
const BUBBLE_LENS_COBALT = 0.5

/** 钴蓝形态的散光保真强度：乘法加深压掉的高频亮点按此强度加回。0 = 关。
 *  0.6 档曾为用户「彩色散光效果没有了」加回（实测列表文字对比度 p95 只降约 0.6）——但它是亮色玻璃里
 *  唯一没被糊掉的成分：柔化到清晰度 0.8 用户仍判「看不太出是同一档糊感」（2026-11-28，两次），
 *  关掉才和暗色的平滑液态磨砂同档。色散另走 GLASS_FRINGE_COBALT，不受影响 */
const GLASS_SPARKLE_COBALT = 0

/** 钴蓝形态的边缘色散强度：按原强度（≈0.9）加回在深钴蓝上偏艳（2026-11-25 用户），压到三成 */
const GLASS_FRINGE_COBALT = 0.3

/** 钴蓝形态散光保真的采样清晰度（mip 档）：2 = 网点级锐点，会戳破液化的糊感；0.8 = 柔光闪点。
 *  只在 GLASS_SPARKLE_COBALT > 0 时起作用（现为 0，留着以备再开） */
const GLASS_SPARKLE_LOD_COBALT = 0.8

/** 蓝玻璃（晨光水纹）的两枚数值旋钮口径（2026-12-05 用户「设置里的玻璃效果无法真正调节亮色白背景里的玻璃感觉」）。
 *  出厂档 = 透明度 0.65 × 玻璃深浅 1，对应 tokens.css 场景段的静态值（⚠ 两处同步）。相对出厂档的倍率 r = 透明度 / 0.65：
 *  - 体色覆盖率 = 0.8 × r × 深浅倍率，夹在 [0.7, 1]。越低越透——底色透进来、体色变浅；下限 0.7 时纸白字对比约 3.8:1
 *    （出厂档 4.4），再低字就发虚。深浅倍率：预设出厂档 0.8（「较深」）= 1，往上到 1 线性升到 1.25（实心），往下到 0.4
 *    线性降到 0.875（碰下限）——出厂档落在滑条中间偏上，两头都有得调
 *  - 透光增强 = 出厂 × (2 − r)。透明度越低，水纹线 / 光斑从玻璃里越显；越高越实心
 *  - 纯 CSS 的那几块面（选中行 / 顶栏选中格 / 状态条）没有折射画布，体色渐变的不透明度跟着覆盖率走 */
const BLUE_MASTER_DEFAULT = 0.65
const BLUE_TINT_K = 0.8
const BLUE_TINT_K_MIN = 0.7
const BLUE_SEE_K = 2.6
const BLUE_SHEET_SEE_K = 2.8
function blueGlassKnobs(master: number, lens: number): { tintK: number; see: number; fillA: number; fillB: number } {
  const rel = master / BLUE_MASTER_DEFAULT
  const depth = Math.min(1, Math.max(0.4, lens))
  const lensK = depth <= 0.8 ? 0.875 + (0.125 * (depth - 0.4)) / 0.4 : 1 + (0.25 * (depth - 0.8)) / 0.2
  const tintK = Math.min(1, Math.max(BLUE_TINT_K_MIN, BLUE_TINT_K * rel * lensK))
  return {
    tintK,
    see: 2 - rel,
    fillA: Math.min(1, Math.max(0.78, 0.9 * (tintK / BLUE_TINT_K))),
    fillB: Math.min(1, Math.max(0.81, 0.93 * (tintK / BLUE_TINT_K)))
  }
}

/** 铬件暗部的颜色（所有形态）：铬是在映照环境——铬的暗面映的是环境里的深色，不是近黑。
 *  取背景主色的同色相、饱和度过半、明度压到 0.42；暗背景的主色饱和度低，出来的是偏中性的石板灰。
 *  出厂档 chrome-lo 是 26 34 42 的近黑，压在亮底上读作烟熏（2026-11-28 用户「阴影部分不要这么烟熏
 *  不要这么黑调」）；首版只改钴蓝形态，用户看后「非常完美，亮色暗色一起改」→ 所有形态都写 */
const CHROME_SHADOW_SAT = 0.55
const CHROME_SHADOW_LIGHTNESS = 0.42

/** 背景采样解算落定（token 全部写完）时广播。采样是异步的：主题切换那一刻广播的 TOKENS_REV_EVENT
 *  早于这里的写入，按它重读 token 的静态绘制件（水银环 / 液态金属角）读到的是上一档——要等这一下 */
export const BACKDROP_SOLVED_EVENT = 'orbit-backdrop-solved'

type Triplet = [number, number, number]

/** 次级字色出厂基线（与 tokens.css 同步维护）。解算永远从基线算——
 *  拿 computed 当基线会把上一档的内联值固化：亮背景切回暗背景后纸白不回落 */
const COPY_SOFT_BASELINE: Triplet = [168, 184, 204]
const SILVER_SOFT_BASELINE: Triplet = [145, 162, 180]
const SOFT_PAPER: Triplet = [236, 243, 252]
/** 墨字亮色模版（未钉暗 × 亮背景）的目标色：次级字 / 图标 / 主银往深灰（带一点底色的紫灰）走。
 *  纸白那套是给「白字骨架 × 亮底」准备的——字翻了墨以后还往纸白提就是浅字落在浅玻璃上（2026-11-30 用户：不钉暗那版
 *  左栏 / To Do / tab 图标发虚）。粉底 × 乘暗玻璃是灰紫（「极致的脏脏」），这类嫩色底图正解是墨字模版 */
const COPY_SOFT_INK: Triplet = [84, 72, 90]
const SILVER_SOFT_INK: Triplet = [98, 88, 106]
const SILVER_INK: Triplet = [118, 110, 126]
const SILVER_BASELINE: Triplet = [205, 218, 232]
/** 墨字模版的「炭灰」色板（2026-12-03 用户「会不会黑色字反而嫌脏」）：无彩的亮底（商务灰天）上，近黑主字配近黑次级字
 *  = 一片死黑，细宋体字压在颗粒底上还显脏。整套换成三级拉开的冷炭灰：主字 / 次级字 / 图标描边 / 主银。
 *  出厂的 INK 三色（带紫的深灰，层级只差 20～30）是给粉 / 蓝这类嫩色底图配的；底图越无彩越往炭灰这套走 */
const INK_CHARCOAL: Triplet = [32, 38, 46]
const INK_CHARCOAL_SOFT: Triplet = [74, 84, 96]
const INK_CHARCOAL_STROKE: Triplet = [88, 98, 110]
const INK_CHARCOAL_SILVER: Triplet = [108, 118, 130]
/** 语音流光调色板的基线（tokens.css 语音段）：墨字模版里整套压深——浅蓝点落在浅玻璃上看不见 */
const VOICE_FLOW_BASELINE: Record<string, Triplet> = {
  '--orbit-voice-flow-blue-a': [84, 156, 255],
  '--orbit-voice-flow-blue-b': [128, 182, 255],
  '--orbit-voice-flow-blue-c': [128, 161, 255],
  '--orbit-voice-flow-blue-d': [78, 124, 255],
  '--orbit-voice-flow-blue-e': [110, 168, 255],
  '--orbit-voice-flow-blue-f': [180, 212, 255]
}

let lastUrl = ''
/** 上次采样的结果：同一张图只采一次，之后只改旋钮（透镜系数等）的重解算直接复用，不再取图 */
let lastSampledUrl = ''
let lastSampled: Awaited<ReturnType<typeof computeLum>> | null = null

function parseTriplet(raw: string): Triplet | null {
  const parts = raw.trim().split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null
  return [parts[0], parts[1], parts[2]]
}

/** 背景配色方案钉档：--orbit-backdrop-scheme = 'dark' 时无视采样亮度，全链路保持暗色形态 */
export function backdropSchemePinnedDark(): boolean {
  return (
    getComputedStyle(document.documentElement)
      .getPropertyValue('--orbit-backdrop-scheme')
      .trim() === 'dark'
  )
}

/** Rec.709 感知亮度（0..1） */
function luminance([r, g, b]: Triplet): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

const mix = (from: Triplet, to: Triplet, t: number): Triplet =>
  from.map((c, i) => Math.round(c + (to[i] - c) * t)) as Triplet

const smoothstep = (from: number, to: number, x: number): number => {
  const t = clamp01((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/** 去色：三通道压到同一明度（Rec.709）——色相归零、明度不变 */
const graphite = ([r, g, b]: Triplet): Triplet => {
  const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
  return [y, y, y]
}

function rgbToHsl([r, g, b]: Triplet): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === rn ? ((gn - bn) / d) % 6 : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4
  return [((h * 60) + 360) % 360, s, l]
}

function hslToRgb(h: number, s: number, l: number): Triplet {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const sector = Math.floor(h / 60) % 6
  const rgb: Triplet | null =
    sector === 0 ? [c, x, 0] : sector === 1 ? [x, c, 0] : sector === 2 ? [0, c, x] :
    sector === 3 ? [0, x, c] : sector === 4 ? [x, 0, c] : [c, 0, x]
  return rgb.map((v) => Math.round((v + m) * 255)) as Triplet
}

/**
 * 采样背景图平均亮度并写入 token，随后解算文字色。
 * 幂等：同一 URL 重复调用直接跳过（背景切换/启动都会触发）。
 */
export async function sampleBackdropLum(url: string): Promise<number> {
  if (url === lastUrl) return Number(
    getComputedStyle(document.documentElement).getPropertyValue('--orbit-backdrop-lum') || 0.15
  )
  lastUrl = url
  const sampled = lastSampledUrl === url && lastSampled ? lastSampled : await computeLum(url)
  lastSampledUrl = url
  lastSampled = sampled
  const root = document.documentElement
  // 场景主题标记：CSS 据此挂场景专属的玻璃参数（tokens.css 末尾「夜幕流星」段）
  const activeSceneId = sceneOf(url)
  if (activeSceneId) root.dataset.backdropScene = activeSceneId
  else delete root.dataset.backdropScene
  // 玻璃链按新场景的基线重写（晨光水纹的 accent 基线和出厂不同，见 accentHue）：赶在下面读 computed 之前，
  // 之后的解算读到的就是旋钮套用后的值
  reapplyGlassGrade()
  const set = (name: string, value: string): void => {
    root.style.setProperty(name, value)
  }
  // 背景主色 + 提亮变体（用户提案「取主色来提亮，像人类气泡」）：
  // --orbit-backdrop-dominant = 全图平均色；--orbit-backdrop-glow = 主色向白提亮 50%
  // （亮模式模版拿它做底板洗色——留在场景色系里，但比原位更亮）
  set('--orbit-backdrop-dominant', sampled.avg.join(' '))
  const glow = sampled.avg.map((c) => Math.round(c + (255 - c) * 0.5))
  set('--orbit-backdrop-glow', glow.join(' '))
  // 底图的色相 / 饱和度（主色的 HSL）：有没有彩度，决定它是不是「商务灰」那类无彩底图
  const [hue, sat] = rgbToHsl(sampled.avg)
  const brightImage = sampled.lum >= BRIGHT_LUM
  const neutralImage = sat < GLASS_TINT_NEUTRAL_AT
  // 钉暗只对有彩度的亮底图成立（2026-12-03 用户「这个商务风背景不应该和之前的蓝底图走一样的效果，能自适应一下背景」）：
  // 钉暗 × 亮底的钴蓝形态 = 玻璃透出的光按「背景自己的颜色」乘法压深、版画纹理保留不发灰——无彩的商务灰天没有颜色可保，
  // 乘上去的是中性灰（钴蓝形态的设计前提里，这正是要躲开的「中性墨罩发灰」），出来就是蓝底图那套烟熏深玻璃 + 白字。
  // 无彩的亮底图：钉暗不生效，走墨字亮色模版（通透浅玻璃 + 墨字）；暗底图上钉不钉本来就没差别
  const pinnedDark = backdropSchemePinnedDark() && !(brightImage && neutralImage)
  // scheme 钉暗：采样照跑（记录真实值），但写入 token 的有效亮度钳在暗档——
  // 冰霜数学/暗井 tint/flood 收敛/字色解算全部读 token，一处钳全链路保暗（2026-11-22 用户定案）
  const lum = pinnedDark ? DARK_PINNED_LUM : sampled.lum
  set('--orbit-backdrop-lum', lum.toFixed(3))
  // 实测亮度单列一档（钉暗不钳）：填充/粒子球/钴蓝玻璃等「填充物」读它——
  // 读钳过的 token 会让它们误以为自己在暗背景（粒子球圆形阴影事故根因）
  set('--orbit-backdrop-lum-measured', sampled.lum.toFixed(3))
  const cs0 = getComputedStyle(root)
  // 实测亮度单列一档（钉暗只钳雾化/字色骨架，不钳填充）：--orbit-slab-lift =
  // 墨色填充在亮背景上的半透让位量（0 暗档 → 0.3 亮档）——选中行/卡片/气泡的
  // 墨板按它缩 alpha，黑板变半透深玻璃（2026-11-22 用户判词：钉暗≠填充钉死）
  const fillT = clamp01((sampled.lum - 0.3) / 0.35)
  set('--orbit-slab-lift', (0.3 * fillT).toFixed(3))
  // 填充色相随实测亮度换位：暗背景墨板、亮背景透蓝（accent-deep，蓝琉璃出身）——
  // 用户提案「透蓝气泡不用墨色」：亮海上的气泡让海光透过再染一层蓝（2026-11-22）
  const slabInk = parseTriplet(cs0.getPropertyValue('--orbit-ink')) ?? [8, 12, 16]
  const slabBlue = parseTriplet(cs0.getPropertyValue('--orbit-accent-deep')) ?? [63, 126, 255]
  // 「亮底色」按背景有没有色相来选：蓝海照旧透强调蓝；背景接近无彩（灰底）时改用背景同色的中性灰——
  // 否则灰底上 To Do / 选中行成了全场唯一的蓝块（2026-11-30 用户「To Do 是不是硬编码了颜色」）。
  // 色相浓度按主色饱和度算，不用彩色锚（无彩图的锚会落到出厂的冰河值）；hue / sat 上面判钉暗时已算
  // 饱和度上限按主题可设（SettingsModal 写 --orbit-glass-tint-sat-cap，缺省 1 = 不限）：粉底的钴蓝玻璃会变深洋红，
  // 星染粉汐限到玫瑰粉（2026-11-30 用户「舒服一点的嫩粉配色」）
  const tintSatCap = Number(cs0.getPropertyValue('--orbit-glass-tint-sat-cap').trim()) || 1
  // 主题指定的色调（--orbit-glass-tint-override = "色相 饱和度"，SettingsModal 按主题写）：粉底乘暗是灰紫，
  // 这类背景可以让玻璃走另一个色相（比如取天色的长春花蓝）；没写就按背景主色
  const [overrideHue, overrideSat] = cs0.getPropertyValue('--orbit-glass-tint-override').trim().split(/\s+/).filter(Boolean).map(Number)
  const glassHue = Number.isFinite(overrideHue) ? overrideHue : hue
  // 灰底不染蓝（2026-12-03）：微冷 / 微暖的灰壁纸饱和度低，× 1.1 的同色相色调乘在钴蓝面板上就成了石板蓝——
  // 色调饱和度按闸收向中性；主题指定了色调（overrideSat）就不拦
  const tintChroma = clamp01((sat - GLASS_TINT_NEUTRAL_AT) / (SLAB_NEUTRAL_SAT - GLASS_TINT_NEUTRAL_AT))
  const glassSat = Number.isFinite(overrideSat) ? Math.min(1, overrideSat, tintSatCap) : Math.min(1, sat * 1.1 * tintChroma, tintSatCap)
  const glassTint = hslToRgb(glassHue, glassSat, GLASS_TINT_LIGHTNESS)
  const neutral = 1 - clamp01(sat / SLAB_NEUTRAL_SAT)
  set('--orbit-slab-tint', mix(slabInk, mix(slabBlue, glassTint, neutral), fillT).join(' '))
  // 背景明暗模式（实测，独立于 scheme 钉档）：亮色适配模版的选择器开关——
  // [data-backdrop-mode='bright'] 段统一接管发灰发黑的遮罩/字影/底板
  root.dataset.backdropMode = brightImage ? 'bright' : 'dark'
  // 行级暗井/输入井的 tint 跟随亮度换位（黑井 ↔ 纸井），光罩下不再出现暗补丁
  const ink0 = parseTriplet(cs0.getPropertyValue('--orbit-ink')) ?? [8, 12, 16]
  const paper0 = parseTriplet(cs0.getPropertyValue('--orbit-paper')) ?? [240, 246, 253]
  const w = clamp01((lum - 0.3) / 0.35)
  set('--orbit-veil-tint', mix(ink0, paper0, w).join(' '))
  // flood/blur 随亮度收敛：暗主题全量液态，亮主题防白洗
  const floodScale = 1 - w * 0.55
  const blurScale = 1 - w * 0.45
  set('--orbit-flood-scale', floodScale.toFixed(3))
  set('--orbit-frost-blur-scale', blurScale.toFixed(3))
  // 次级文字自适应：银色基线 → 纸白。
  // 按实测亮度（非钉档）：亮纱上银字蒸发 → 向纸白提亮拉对比；暗纱保持银色家族
  const softW = clamp01((sampled.lum - 0.3) / 0.35)
  // 字翻墨的亮底（未钉暗）：目标色换成深灰，方向反过来
  const inkText = brightImage && !pinnedDark
  // 墨字模版的字色随底图自适应（2026-12-03）：目标色在两套之间按底图彩度混——有彩度的底图走出厂的 INK 深灰
  // （带一点紫，给粉 / 蓝嫩色底配的）；无彩的亮底（商务灰天）走炭灰三级（INK_CHARCOAL_*，主字 / 次级字 / 图标描边拉开）
  const charcoalK = 1 - tintChroma
  const inkTarget = (inked: Triplet, charcoal: Triplet): Triplet => mix(inked, charcoal, charcoalK)
  set('--orbit-copy-soft', mix(COPY_SOFT_BASELINE, inkText ? inkTarget(COPY_SOFT_INK, INK_CHARCOAL_SOFT) : SOFT_PAPER, softW).join(' '))
  // silver-soft 同步换位（69 处消费者：weekday/meta/图标/边框等次级层）——
  // 亮纱上原始银 (145,162,180) 与纸白字并存时读作「深灰字色」
  set('--orbit-silver-soft', mix(SILVER_SOFT_BASELINE, inkText ? inkTarget(SILVER_SOFT_INK, INK_CHARCOAL_STROKE) : SOFT_PAPER, softW).join(' '))
  // 主银（图标笔画 / 描边 / 窗控）在墨字模版里同样压深；从基线混，不读当前值（否则每次重解算越混越深）。
  // ⚠ 水银（液柱 / 轨道环 / 字标）的亮银段另走 --orbit-chrome-silver，不跟这里变
  if (inkText) set('--orbit-silver', mix(SILVER_BASELINE, inkTarget(SILVER_INK, INK_CHARCOAL_SILVER), softW).join(' '))
  else root.style.removeProperty('--orbit-silver')
  // 主字翻墨的目标色：有彩度的底图落墨色本身；无彩底落炭灰主字（近黑字压在灰底上嫌脏）——resolveCopyForLum 读它
  if (inkText) set('--orbit-copy-ink', inkTarget(ink0, INK_CHARCOAL).join(' '))
  else root.style.removeProperty('--orbit-copy-ink')
  // 面板 / 输入坞垫白的实度随底图亮度加一档（墨字模版）：出厂 0.42 在 lum ≈ 0.6 的平滑底图上校准，更亮 + 带颗粒的底图上要更实，
  // 字底才干净；气泡的面纱不跟（tokens.css 的 --orbit-ink-milk-own / -agent）；其余形态摘掉内联，回 tokens.css 的出厂值
  const inkMilk0 = Number(cs0.getPropertyValue('--orbit-ink-milk').trim()) || 0.42
  if (inkText) set('--orbit-ink-milk', (inkMilk0 + 0.2 * smoothstep(INK_DEEPEN_FROM, INK_DEEPEN_TO, sampled.lum)).toFixed(3))
  else root.style.removeProperty('--orbit-ink-milk')
  const inkTriplet = parseTriplet(cs0.getPropertyValue('--orbit-ink')) ?? [8, 12, 16]
  // 从旋钮套用后的值压（reapplyGlassGrade 在解算开头刚把色调 / 饱和 / 明暗写上去）：色调旋钮转过的点阵照样压得下去。
  // 其余形态不动内联——那上面已经是旋钮后的出厂值，摘掉反而把旋钮丢了
  if (inkText) {
    for (const [name, base] of Object.entries(VOICE_FLOW_BASELINE)) {
      set(name, mix(parseTriplet(cs0.getPropertyValue(name)) ?? base, inkTriplet, 0.42).join(' '))
    }
  }
  resolveCopyForLum(lum)
  // 钴蓝玻璃（2026-11-23）：暗形态（白字骨架）× 亮背景的可读性终案——
  // 白字要立住，字底必须暗；中性墨罩叠在饱和底图上必发灰，改走同色相乘法加深：
  // 色调 = 背景主色的同色相同饱和、明度压到 GLASS_TINT_LIGHTNESS，shader 内 rgb *= mix(1, tint, k)。
  // 仅在「钉暗（字骨架白）× 实测亮」时起效：未钉档的亮背景字已翻墨，玻璃保持通透。
  const cobalt = pinnedDark && brightImage
  // 透镜强度系数（--orbit-glass-lens，0.5 ~ 1）：粉底这类亮底全力压深是一片深梅子，用户「太暗了」——
  // 调低它玻璃变浅，代价是白字对比下降；由主题出厂档 / 设置面板给
  const lens = clamp01(Number(cs0.getPropertyValue('--orbit-glass-lens').trim()) || GLASS_LENS_DEFAULT)
  const tintK = cobalt ? GLASS_TINT_K_MAX * clamp01((sampled.lum - BRIGHT_LUM) / GLASS_TINT_RAMP) * lens : 0
  set('--orbit-glass-tint', glassTint.join(' '))
  // 粒子球在亮背景上的深色主粒：背景主色向墨色压深的暗调（同色相、深一大截）——球和钴蓝玻璃 /
  // 亮底图拉开明度（2026-11-25 用户「粒子颜色要拉开区分度、适应背景」）。暗背景下这一粒权重为 0
  set('--orbit-orb-deep', mix(ink0, glassTint, ORB_DEEP_MIX).join(' '))
  // 亮背景下星环深边的颜色：玻璃色调再压深一档（同色相，和画面是一家的）
  set('--orbit-orb-ring', mix(ink0, glassTint, 1 - ORB_RING_MIX).join(' '))
  // 粒子球亮背景配色（按背景主色用 OKLCH 模板推导）。暗背景下粒子球不取这些色，照样写——token 永远有定义
  for (const [name, rgb] of Object.entries(deriveOrbLitPalette(sampled.chroma))) {
    set(`--orbit-orb-lit-${name}`, rgb.join(' '))
  }
  set('--orbit-glass-tint-k', tintK.toFixed(3))
  // 晨光水纹的蓝玻璃跟「透明度」「玻璃深浅」走（口径见 blueGlassKnobs）。所有主题都写——别的主题没有消费者
  const blue = blueGlassKnobs(Number(cs0.getPropertyValue('--orbit-glass-master').trim()) || BLUE_MASTER_DEFAULT, lens)
  set('--orbit-blue-tint-k', blue.tintK.toFixed(3))
  set('--orbit-blue-see-k', (BLUE_SEE_K * blue.see).toFixed(3))
  set('--orbit-blue-sheet-tint-k', blue.tintK.toFixed(3))
  set('--orbit-blue-sheet-see-k', (BLUE_SHEET_SEE_K * blue.see).toFixed(3))
  set('--orbit-blue-fill-a', blue.fillA.toFixed(3))
  set('--orbit-blue-fill-b', blue.fillB.toFixed(3))
  // 次级透镜跟着透镜强度系数走（2026-11-30 用户「最浅那档还行，就是选中态和 Agent 气泡灰蒙蒙」）：
  // 面板已经随滑杆变浅，气泡 / 思考条 / 引用条 / 时间 pill / 发送钮还锁在 0.5 那档压深（brightness 0.42），
  // 比周围又深又灰。透镜 = 1 → BUBBLE_LENS_COBALT 之间按系数插值；染色叠层同比例收淡；选中行填充同理
  const bubbleLens = 1 - (1 - BUBBLE_LENS_COBALT) * lens
  const lensAlpha0 = Number(cs0.getPropertyValue('--orbit-lens-alpha').trim()) || 0.35
  set('--orbit-bubble-lens', cobalt ? bubbleLens.toFixed(3) : '1')
  set('--orbit-cobalt-lens-alpha', cobalt ? (lensAlpha0 * (0.4 + 0.6 * lens)).toFixed(3) : '')
  set('--orbit-cobalt-fill-k', cobalt ? (0.45 + 0.55 * lens).toFixed(3) : '')
  set('--orbit-glass-sparkle', cobalt ? String(GLASS_SPARKLE_COBALT) : '0')
  set('--orbit-glass-fringe', cobalt ? String(GLASS_FRINGE_COBALT) : '0')
  // 散光保真的采样清晰度：钴蓝形态取柔光档；其余形态摘掉内联，回 tokens.css 的 2
  if (cobalt) set('--orbit-glass-sparkle-lod', String(GLASS_SPARKLE_LOD_COBALT))
  else root.style.removeProperty('--orbit-glass-sparkle-lod')
  // 铬件暗部：背景主色同色相的石板色（铬映着环境）——所有形态都写（2026-11-28 用户：亮色暗色一起改）
  const sceneChrome = sampled.chrome
  if (sceneChrome) {
    // 场景自带整条色带（晨光水纹，见 SCENE_SAMPLES）：四段全内联写，不走底图主色 / 墨字模版的推导
    for (const key of ['lo', 'mid', 'silver', 'hi'] as const) set(`--orbit-chrome-${key}`, sceneChrome[key].join(' '))
  } else {
    set('--orbit-chrome-lo', hslToRgb(hue, Math.min(1, sat * CHROME_SHADOW_SAT), CHROME_SHADOW_LIGHTNESS).join(' '))
    // 水银的亮银段（2026-12-03 用户「金属条也有些显脏」）：墨字模版把主银压深给了图标 / 描边，水银（液柱 / 轨道环 / 字标）
    // 铬面映射里的亮段不能跟着变黑——lo → mid → 亮银 → hi 中间塌下去一截，读作金属条里的脏痕。墨字模版单独写回亮银，
    // 并按底图彩度去掉冷蓝调（无彩底 → 中性铂银）；其余形态摘掉内联，回 tokens.css 的「= 主银」
    const chromeSilver = mix(graphite(SILVER_BASELINE), SILVER_BASELINE, tintChroma)
    if (inkText) set('--orbit-chrome-silver', chromeSilver.join(' '))
    else root.style.removeProperty('--orbit-chrome-silver')
    // 从自带色带的场景切回来：摘掉场景内联的 mid / hi，回 tokens.css 的出厂值（内联不摘会一直压着出厂值）
    root.style.removeProperty('--orbit-chrome-mid')
    root.style.removeProperty('--orbit-chrome-hi')
  }
  // 钴蓝形态选择器开关：[data-backdrop-form='cobalt'] 段接管气泡透镜/裸字字晕等
  if (cobalt) root.dataset.backdropForm = 'cobalt'
  else delete root.dataset.backdropForm
  // 染色玻璃开关（2026-12-01 星染粉汐定案）：主题写了 --orbit-glass-stain-k（SettingsModal 按预设写）就挂
  // [data-backdrop-stain='on']——app.css 染色段接管浮在画上的字底（气泡 / 小片 / 名牌 / 「我的」泡）。
  // 面板本体的染色在 RefractionGlass shader 里直接读 token，不经这里
  if (stainOn(cs0)) root.dataset.backdropStain = 'on'
  else delete root.dataset.backdropStain
  window.dispatchEvent(new Event(BACKDROP_SOLVED_EVENT))
  return lum
}

/** 场景主题（流星背景等，design-system/backdropScene）没有图可采：取登记的采样值——纯黑底，流星的亮度忽略不计。
 *  主色给一个几乎无彩的冷黑：铬件暗部 / 轨道环出来是中性偏冷的银灰，不染蓝 */
type SceneSample = { lum: number; avg: Triplet; chroma: ChromaAnchor; chrome?: SceneChrome }
/** 场景自带的铬面色带（= tokens.css 的 --orbit-chrome-lo / mid / silver / hi）。暗色那套「铬映着环境」在近白的底上映出来的是
 *  石板灰——Logo / 骑缝章外环 / 水银滚动条读作脏（2026-12-04 用户「金属件……有点小显脏」）。给了就四段全由场景定
 *  （晨光水纹：气泡体色的蓝往浅灰调里混，见下） */
type SceneChrome = { lo: Triplet; mid: Triplet; silver: Triplet; hi: Triplet }
const SCENE_SAMPLES: Record<SceneId, SceneSample> = {
  meteors: { lum: 0.012, avg: [3, 3, 4], chroma: { L: 0.02, C: 0.01, H: 230 } },
  // 晨光水纹：近白的冷调底。2026-12-04 QA 实拍标定（读场景显示画布、降采样 64 宽，口径同 computeLum 的图片分支；
  // 四次取样 lum 0.947～0.948）：整幅没有彩度 ≥ 0.04 的像素 → 走图片分支的「无彩背景」回退 = 均色自身的 OKLCH，
  // 彩度 < 0.02 时色相给蓝 258
  // 铬面色带（白底专用，2026-12-04）：出厂 lo 26 34 42 是近黑的暗部，按环境推导又成了石板灰——近白的底上大片的灰就是「脏」。
  // 用户三轮定调：①「不用太深的灰色，取气泡主色的蓝加浅灰调，但也不要这么蓝」；②混到七成之后「金属银现在又有点太淡了
  // 显得很模糊」——暗部提太亮，Logo / 骑缝章环 / 滚动条的明暗差没了，边缘发虚。这版落在两次之间：暗部回到中钢蓝
  // （比首版蓝少、比上一版深一截），中间两段跟着压一档，高光仍近白。映射比例不动（LiquidLogo / LiquidRing / LiquidBar 共用）
  ripples: {
    lum: 0.947,
    avg: [238, 242, 246],
    chroma: { L: 0.959, C: 0.007, H: 258 },
    chrome: { lo: [112, 134, 178], mid: [166, 184, 212], silver: [206, 216, 230], hi: [253, 254, 255] }
  }
}

async function computeLum(url: string): Promise<SceneSample> {
  const scene = sceneOf(url)
  if (scene) return SCENE_SAMPLES[scene]
  try {
    const res = await fetch(url)
    const blob = await res.blob()
    const bmp = await createImageBitmap(blob)
    const h = Math.max(1, Math.round((GRID_W / bmp.width) * bmp.height))
    const c = new OffscreenCanvas(GRID_W, h)
    const ctx = c.getContext('2d')!
    ctx.drawImage(bmp, 0, 0, GRID_W, h)
    const { data } = ctx.getImageData(0, 0, GRID_W, h)
    let sum = 0
    let r = 0
    let g = 0
    let b = 0
    // 彩色锚：只统计有彩度的像素（白网点 / 黑底不参与），按彩度加权的 OKLCH 均值。
    // 全图平均色把白网点也算进去，亮度虚高（冰河 0.663 vs 蓝底自身 ~0.57）——拿它当锚，
    // 亮带会被顶到接近白、彩度上不去，出来偏粉彩（2026-11-28 首版模板实拍）
    let chromaWeight = 0
    let chromaL = 0
    let chromaA = 0
    let chromaB = 0
    const px = GRID_W * h
    for (let i = 0; i < px; i++) {
      const j = i * 4
      sum += luminance([data[j], data[j + 1], data[j + 2]])
      r += data[j]
      g += data[j + 1]
      b += data[j + 2]
      const [pixelL, pixelC, pixelH] = srgbToOklch([data[j], data[j + 1], data[j + 2]])
      if (pixelC < 0.04) continue
      const rad = (pixelH * Math.PI) / 180
      chromaWeight += pixelC
      chromaL += pixelL * pixelC
      chromaA += Math.cos(rad) * pixelC * pixelC
      chromaB += Math.sin(rad) * pixelC * pixelC
    }
    // 无彩背景（灰图）：退回全图平均色，色相给个蓝
    const fallback = srgbToOklch([Math.round(r / px), Math.round(g / px), Math.round(b / px)])
    const a = chromaA / chromaWeight
    const bb = chromaB / chromaWeight
    const anchor: ChromaAnchor =
      chromaWeight > 0
        ? { L: chromaL / chromaWeight, C: Math.hypot(a, bb), H: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
        : { L: fallback[0], C: fallback[1], H: fallback[1] < 0.02 ? 258 : fallback[2] }
    return {
      lum: Math.min(1, Math.max(0, sum / px)),
      avg: [Math.round(r / px), Math.round(g / px), Math.round(b / px)],
      chroma: anchor
    }
  } catch {
    return { lum: 0.15, avg: [30, 40, 60], chroma: { L: 0.3, C: 0.06, H: 258 } } // 采样失败（跨域/解码失败）回退暗主题档
  }
}

/** 染色玻璃是否开启（主题预设写了 --orbit-glass-stain-k > 0） */
function stainOn(cs: CSSStyleDeclaration): boolean {
  return (Number(cs.getPropertyValue('--orbit-glass-stain-k').trim()) || 0) > 0
}

/** 字色解算：base（字色旋钮的原始档）按亮度向墨色偏移——亮纱自动配墨字 */
export function resolveCopyForLum(lum: number): void {
  const cs = getComputedStyle(document.documentElement)
  const base = parseTriplet(cs.getPropertyValue('--orbit-copy-base')) ?? [241, 247, 255]
  // 翻墨的目标色：默认墨色本身；墨字模版 × 无彩底时解算器写 --orbit-copy-ink = 炭灰主字
  const ink = parseTriplet(cs.getPropertyValue('--orbit-copy-ink')) ?? parseTriplet(cs.getPropertyValue('--orbit-ink')) ?? [8, 12, 16]
  // 死区斜坡：lum < 0.3 完全不偏移（暗主题保真），0.3–0.65 线性翻转
  const t = Math.min(1, Math.max(0, (lum - 0.3) / 0.35))
  const mixed = base.map((c, i) => Math.round(c + (ink[i] - c) * t))
  // 染色玻璃下主字纯白（2026-12-01）：纸白 (241,247,255) 偏冷，压在设计指定的玫粉上发闷；
  // 染色的字底明度不随底图走，纯白最脆。字色旋钮在这类主题下不生效（白就是白）
  const copy = stainOn(cs) ? [255, 255, 255] : mixed
  document.documentElement.style.setProperty('--orbit-copy', copy.join(' '))
}

/** 背景变化后调用：重新采样 + 解算字色（applyBackground / 导入图片 / 启动） */
export function backdropChanged(url: string): void {
  void sampleBackdropLum(url)
}

/** 只重解算、不重新采样：改了影响解算的旋钮（透镜系数 --orbit-glass-lens 等）时用。
 *  sampleBackdropLum 对同一 URL 幂等，这里先把幂等标记清掉再调，采样结果走缓存 */
export function resolveBackdrop(): void {
  const url = lastUrl
  if (!url) return
  lastUrl = ''
  void sampleBackdropLum(url)
}

/* 开发期（2026-12-04）：这份解算器热更新之后，把当前主题重算一遍。场景登记的采样值 / 铬面色带写死在这里，不重算的话
   要等下一次切主题才生效（八十四轮实锤：改完色带，预览窗里的金属件还是旧色）。只在「第二次及以后求值」即热更新时触发——
   首次求值是启动，主题由启动流程自己解算 */
if (import.meta.env.DEV) {
  const flag = window as unknown as { __orbitBackdropSolverHot?: boolean }
  const hot = flag.__orbitBackdropSolverHot
  flag.__orbitBackdropSolverHot = true
  if (hot) {
    queueMicrotask(() => {
      const cur = getComputedStyle(document.documentElement).getPropertyValue('--orbit-background-image').trim()
      const url = cur.startsWith('url(') ? cur.slice(4, -1).replace(/^["']|["']$/g, '') : ''
      if (url) backdropChanged(url)
    })
  }
}
