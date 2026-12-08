import { useEffect, useRef, useState } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { ambientFrozen } from '../../design-system/ambient'

/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进绘制 effect 的依赖。
 *  React 的 Fast Refresh 只重渲染、不重跑依赖没变的 effect（react-dom 19.3 只给 class 组件标重挂载）——
 *  没有它，文件热更新后页面上挂着的组件函数已经是新的，跑着的绘制循环还是上一版闭包（2026-11-28 实测，
 * 不用 Symbol：React 开发版比较依赖时会把依赖数组拼成字符串（长度变化的警告分支），Symbol 一拼就抛异常、
 * 整棵树被卸载（2026-11-29 真窗白屏实锤）
 * 换成新组件函数的那一刻标记就变，effect 当即用新闭包重跑；生产构建里无感 */
const HOT_BUILD = `ParticleOrb build ${Math.random().toString(36).slice(2)}`

interface ParticleOrbProps {
  /** 直径 px（按 1600x1000 参考稿；随根字号等比缩放） */
  size: number
  /** 球体可见轮廓半径 = size × 此比例（默认 0.34；放大 canvas 时用它锁定球体实际大小） */
  silhouetteRatio?: number
  /** 同名 agent 传同一种子，得到同一颗星球 */
  seed?: number
  /** 工作态：粒子带电流蓝、转速略快 */
  active?: boolean
  /** 显示轨道环与环上亮点（星球入口用） */
  ring?: boolean
  /** 球后背光垫（显色背景里沙粒沉底时托起轮廓；浓度走 --orbit-particle-halo，0=关） */
  halo?: boolean
  className?: string
}

function rootFontScale(): number {
  if (typeof window === 'undefined') return 1
  return parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1
}

/** 星环远近明暗：身后部分比身前暗（RING_BACK_DIM），沿环 smoothstep 渐变 */
const RING_BACK_DIM = 0.35
/** 星环被球体挡住（2026-12-04 用户「粒子星环球体背后的部分透明度更高，有遮挡感。然后从不透明到透明是柔和的渐变过渡，
 *  不生硬硬切」）：环上点的球心距（单位 = 球半径）落进 [RING_OCCLUDE_FROM, RING_OCCLUDE_TO] 这一圈柔化带、且绕到身后时开始
 *  衰减，圆心附近衰到 RING_OCCLUDE_MIN。远近明暗（上一条）是沿整半圈匀开的，看不出「被球挡住」；这一条只在球轮廓圆里生效 */
const RING_OCCLUDE_FROM = 0.78
const RING_OCCLUDE_TO = 1.04
const RING_OCCLUDE_MIN = 0.18

/** 发光贴片：逆距离衰减（morph-particles 同款 1/d 亮核长辉），预渲染一次、逐粒子 drawImage */
function makeGlowSprite(rgb: string, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const g = c.getContext('2d')!
  const img = g.createImageData(size, size)
  const [r, gc, b] = rgb.split(' ').map(Number)
  const half = size / 2
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const d = Math.hypot(x + 0.5 - half, y + 0.5 - half) / half
      const alpha = Math.max(0, Math.min(1, 0.32 / d - 0.22))
      if (alpha <= 0) continue
      const i = (y * size + x) * 4
      img.data[i] = r
      img.data[i + 1] = gc
      img.data[i + 2] = b
      img.data[i + 3] = Math.round(alpha * 255)
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/** 实测背景亮度（backdropLum 写 --orbit-backdrop-lum-measured，钉暗不钳）。
 *  钉暗主题的 --orbit-backdrop-lum 被钳在暗档——读它，球在亮背景上照画暗底那一套
 *  （墨底盘 + 白垫光 = 星落冰河上的「圆形阴影」事故） */
function readMeasuredLum(): number {
  const measured = readToken('--orbit-backdrop-lum-measured', '')
  return parseFloat(measured || readToken('--orbit-backdrop-lum', '0.15')) || 0
}

/** 亮背景权重（§六同款死区斜坡）：lum < 0.3 的暗背景完全不掺 */
const brightnessWeight = (lum: number): number => Math.min(1, Math.max(0, (lum - 0.3) / 0.35))

/**
 * 粒子星球：斐波那契球面分布 + 慢速自转 + 可选轨道环。
 * 颜色从 design token 读取，跟随全局主题。
 */
export function ParticleOrb({
  size: designSize,
  seed = 7,
  active = false,
  ring = false,
  halo = true,
  silhouetteRatio = 0.34,
  className
}: ParticleOrbProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [scale, setScale] = useState(rootFontScale)
  // token 变了（外观面板任一旋钮 / 换主题 / 恢复默认）→ 通知绘制循环原地重着色。不再重跑绘制 effect：重跑会先清空
  // 画布、重排粒子表；设置开着时环境闸冻结作画，清空之后就一直是空白——左下角的粒子星球在设置里一碰旋钮就消失，
  // 而它正是「粒子效果」唯一的预览（2026-12-05 用户「调节粒子效果的时候……看不到粒子预览」，亮底暗底都有）。
  // 绘制 effect 挂上后把重着色函数放进 retintRef
  const retintRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    const onTokensRev = () => retintRef.current?.()
    window.addEventListener(TOKENS_REV_EVENT, onTokensRev)
    return () => {
      window.removeEventListener(TOKENS_REV_EVENT, onTokensRev)
      retintRef.current = null
    }
  }, [])

  useEffect(() => {
    const onResize = () => setScale(rootFontScale())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const size = Math.max(12, Math.round(designSize * scale))
  // 带星环的球：环的长轴到 1.507×球半径 ≈ 0.62×size，超出方形画布（半宽 0.5×size）——
  // 环的两端一直被画布边界切平（左右各 ~0.12×size）。画布向外扩 framePad，用等量负 margin
  // 抵消：元素占位、球心都不变。垫光 / 底盘 / 沙粒仍画在原方形内（见 draw 的裁剪）
  const framePad = ring ? 0.32 : 0
  const frame = Math.round(size * (1 + framePad))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = frame * dpr
    canvas.height = frame * dpr

    let ink = readToken('--orbit-ink', '8 12 16')
    const silver = readToken('--orbit-silver', '205 218 232')
    // 粒子色链：独立于玻璃色相（外观面板「粒子效果」旋钮），沙粒/彩点/思考迷你球全跟随
    // ink / accent / 辉光贴片 / 沙粒配方用 let：token 变了由 retint 原地重读（见下）
    let accent = readToken('--orbit-particle-accent', '92 172 255')
    const rgb = (v: string, a: number) => `rgb(${v} / ${a})`
    const rgbTriplet = (v: string): [number, number, number] => {
      const p = v.trim().split(/\s+/).map(Number)
      return p.length === 3 && p.every(Number.isFinite) ? [p[0], p[1], p[2]] : [92, 172, 255]
    }
    const mixTriplet = (a: [number, number, number], b: [number, number, number], t: number): string =>
      a.map((c, i) => Math.round(c + (b[i] - c) * t)).join(' ')
    let glowAccent = makeGlowSprite(accent)

    // 沙粒配色：极浅群青为主，浅蓝→中蓝→深蓝渐变，少量淡紫（色调极浅的群青系）
    // 甜心定案：掺入 9 色板少量彩色粒子（用量从少到多），主体群青系与几何全不动。
    // 柠檬/薄荷退役（旋转到前景时会闪绿黄，被误读为 hover 泛绿）→ 彩点补主色蓝，全蓝系。
    // 色值全部走 tokens.css 粒子色链——粒子色相盘整体旋转时随行。
    // 配色权重分暗 / 亮两套（dark / lit），按实测亮度插值。暗背景 = 出厂配方原样（逐项未动）。
    // 亮背景（2026-11-25）：球体不设任何衬底盘——墨盘、钴蓝珠都被用户判作「圆形阴影」——
    // 改由沙粒自己把球撑起来：主份额让给球体的深色主粒（--orbit-orb-deep，backdropLum 写：背景主色
    // 向墨色压深的暗调——同色相但比玻璃和亮底图深一大截，球才拉得开。2026-11-25 用户「蓝底状态下
    // 粒子颜色要拉开区分度、粒子球颜色也适应背景」，暗背景的视觉不动），
    // 落在白色网点底图上读作蓝色点阵球，与版画的网点语言同族；留一部分淡色粒，
    // 照顾压在钴蓝玻璃上的那一块（深色粒在钴蓝上会沉底）
    // 亮背景重配（2026-11-28 用户「粒子球能不能看起来更显色同时不要这么暗沉」）：深色主粒四成二的
    // 份额压成一成半——它只负责和白网点拉开对比，不再当家；份额让给中蓝 / 天蓝 / 主色蓝，读作一颗
    // 发亮的蓝彩点阵球。lit 各项相加 = 1（pickTint 按 u∈[0,1) 累加抽取，超出 1 的尾部永远抽不到）。
    // 第一版深色主粒一成半 + 浅色粒一成三，读作发白的浅蓝球、落在白网点上会融进去——显色不等于发白：
    // 第二版浅色粒减半，份额给饱和的中蓝 / 天蓝 / 主色蓝，深色主粒回到一成六保对比。
    // 第三版（2026-11-28 用户「球体和星环都要更亮更跳出来」）：主色蓝 / 天蓝 / 丁香加码，深色主粒压到一成二；
    // 亮背景下颗粒实度、彩点亮度、闪光点各加一档（见 draw 里的 wBright 项）。中途试过浅色粒一成九，
    // 读作冰白球、落白网点上跳不出来——亮且饱和才「跳」，浅色粒停在 0.14
    // 亮背景配色模板（2026-11-28 用户「亮的薄荷蓝够突出，但相对深的蓝看不出了；能不能根据审美标准模板给粒子
    // 算它该用的亮度和色系来适应背景」）：不再手调粒色——上面手调了三版，都栽在同一个坑里：中蓝 / 深蓝和
    // 蓝底图的亮度撞在一起，怎么加权都看不见。改由 backdropLum 用 OKLCH 从背景主色推导（两档亮度带 +
    // 类似色和声，见 deriveOrbLitPalette），写进下面五个 token；这里按亮度权重把粒色从出厂色插值过去
    const ORB_DEEP = '__orb_deep__'
    /** 沙粒配方里「主色蓝」那一项的记号：颜色跟 accent（retint 时一起重读） */
    const ACCENT_MARK = '__accent__'
    type LitKey = 'paper' | 'tint' | 'mint' | 'peri' | 'violet'
    const ORB_LIT_TOKENS: Record<LitKey, string> = {
      paper: '--orbit-orb-lit-paper',
      tint: '--orbit-orb-lit-tint',
      mint: '--orbit-orb-lit-mint',
      peri: '--orbit-orb-lit-peri',
      violet: '--orbit-orb-lit-violet'
    }
    const NO_LIT: Record<LitKey, string> = { paper: '', tint: '', mint: '', peri: '', violet: '' }
    type Grain = { c: string; token?: string; dark: number; lit: number; a?: number; litC?: LitKey }
    // lit 权重（相加 = 1）：暗带锚 0.14 / 纸白闪光 0.07 / 亮带四色 0.56 / 主色蓝 0.11 / 其余 0.12
    const GRAINS: Grain[] = [
      { c: ORB_DEEP, dark: 0, lit: 0.14 }, // 球体深色主粒 = 暗带锚（仅亮背景有份额）
      { c: '208 220 250', token: '--orbit-particle-sand-shallow', dark: 0.36, lit: 0.07, litC: 'paper' }, // 极浅群青 → 纸白闪光
      { c: '162 192 246', token: '--orbit-particle-sand-light', dark: 0.18, lit: 0.2, litC: 'tint' }, // 浅蓝 → 亮带·同族浅色
      { c: '108 152 238', token: '--orbit-particle-sand-mid', dark: 0.09, lit: 0.2, litC: 'mint' }, // 中蓝 → 亮带·冷邻色（蓝底上是薄荷青）
      { c: '70 104 200', token: '--orbit-particle-sand-deep', dark: 0.05, lit: 0.08, litC: 'peri' }, // 深蓝 → 亮带·暖邻色（蓝底上是长春花蓝）
      { c: '190 174 238', token: '--orbit-particle-sand-lilac', dark: 0.027, lit: 0.08, litC: 'violet' }, // 淡紫 → 亮带·次暖邻色
      { c: accent, token: ACCENT_MARK, dark: 0.028, lit: 0.11, a: 1 }, // 主色蓝 accent（原柠檬+薄荷份额）
      { c: '103 164 255', token: '--orbit-particle-dot-sky', dark: 0.03, lit: 0.05, a: 1, litC: 'tint' }, // 9色板·天蓝（青蓝退役：彩点彻底告别蓝绿系）
      { c: '187 142 222', token: '--orbit-particle-dot-lilac', dark: 0.035, lit: 0.04, a: 1, litC: 'peri' }, // 9色板·丁香
      { c: '159 142 222', token: '--orbit-particle-dot-lavender', dark: 0.035, lit: 0.01, a: 1 }, // 9色板·薰衣草
      { c: '108 94 215', token: '--orbit-particle-dot-indigo', dark: 0.038, lit: 0.01, a: 1, litC: 'violet' }, // 9色板·紫蓝
      { c: '94 99 215', token: '--orbit-particle-dot-indigo-deep', dark: 0.038, lit: 0, a: 1 }, // 9色板·深紫蓝
      { c: '85 130 244', token: '--orbit-particle-dot-blue', dark: 0.024, lit: 0, a: 1 }, // 9色板·亮蓝
      { c: '103 164 255', token: '--orbit-particle-dot-sky', dark: 0.024, lit: 0.01, a: 1, litC: 'mint' } // 9色板·天蓝（最多）
    ]
    /** 沙粒配方重着色：每个记了出处的粒色重读（token 缺值就沿用上一次的颜色），主色蓝那项跟 accent */
    const readGrains = (): void => {
      for (const g of GRAINS) {
        if (g.token === ACCENT_MARK) g.c = accent
        else if (g.token) g.c = readToken(g.token, g.c)
      }
    }
    readGrains()
    let paletteKey = ''
    let palette: { c: string; w: number; a?: number }[] = []
    /** 亮背景配色每帧重读（一次 getComputedStyle 取齐）：换背景的采样是异步的，effect 重建可能早于 token 写入 */
    const readLit = (): Record<LitKey, string> => {
      const cs = getComputedStyle(document.documentElement)
      const out = { ...NO_LIT }
      for (const key of Object.keys(ORB_LIT_TOKENS) as LitKey[]) out[key] = cs.getPropertyValue(ORB_LIT_TOKENS[key]).trim()
      return out
    }
    /** 按帧跟随：换背景的采样是异步的，effect 重建可能早于 token 写入；深色主粒也每帧重读 */
    const refreshPalette = (w: number, deep: string, lit: Record<LitKey, string>): void => {
      const key = `${w.toFixed(3)}|${deep}|${Object.values(lit).join('|')}`
      if (key === paletteKey) return
      paletteKey = key
      palette = GRAINS.map((g) => {
        const base = g.c === ORB_DEEP ? deep : g.c
        // 亮背景换成按背景推导的色——色也随亮度权重插值，换背景时无阶跃；token 还没写出来就沿用原色
        const litColor = g.litC ? lit[g.litC] : ''
        const c = litColor && w > 0 ? mixTriplet(rgbTriplet(base), rgbTriplet(litColor), w) : base
        return { c, w: g.dark + (g.lit - g.dark) * w, a: g.a }
      })
    }
    // 挂载即建表：轨道环的线色在 effect 里就要取色，不能等第一帧（空表曾让整个应用白屏）
    refreshPalette(brightnessWeight(readMeasuredLum()), readToken('--orbit-orb-deep', '8 12 16'), NO_LIT)
    const pickTint = (u: number): { c: string; accent: boolean } => {
      let acc = 0
      for (const p of palette) {
        acc += p.w
        if (u <= acc) return { c: p.c, accent: !!p.a }
      }
      // 落在总权重之外的 u 回落到极浅群青（出厂行为）——首项是仅亮背景才有份额的玻璃色粒，不能当兜底
      return { c: GRAINS[1].c, accent: false }
    }

    const random = mulberry32(seed * 7919 + 17)
    // 沙粒球：体积填充——球内采样（偏表面但贯穿），密度按面积，细沙（微尘级）。
    // 密度/亮度走粒子链 token（2026-11-15 用户提案「粒子更密更亮」）：
    // --orbit-particle-density（数量倍率，0.55 基线 × 此值）/ --orbit-particle-bright（alpha 倍率）
    const density = parseFloat(readToken('--orbit-particle-density', '0.8')) || 0.8
    const bright = parseFloat(readToken('--orbit-particle-bright', '1.25')) || 1
    const count = Math.round(Math.min(14000, Math.max(240, size * size * 0.55 * density)))
    const points: { x: number; y: number; z: number; u: number; phase: number; sparkle: boolean }[] = []
    // 多生成 80% 备用粒：亮背景按亮度权重启用（activeCount），暗背景只用前 count 个——
    // 随机流的消耗顺序未变，前 count 个粒子的位置 / 相位 / 闪光与旧版逐个相同
    for (let i = 0; i < Math.round(count * 1.8); i += 1) {
      // 单位球内均匀方向 + 半径偏向表面（沙壳感但有厚度）
      const u1 = random()
      const u2 = random()
      const u3 = random()
      const th = 2 * Math.PI * u1
      const ph = Math.acos(2 * u2 - 1)
      const rr = Math.cbrt(u3) ** 1.6
      // u = 配色抽取的随机数：配色权重按帧跟随背景亮度，每帧按它重抽颜色
      const u = random()
      points.push({
        x: Math.sin(ph) * Math.cos(th) * rr,
        y: Math.cos(ph) * rr,
        z: Math.sin(ph) * Math.sin(th) * rr,
        u,
        phase: random() * Math.PI * 2,
        sparkle: random() > 0.94
      })
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const radius = size * silhouetteRatio
    // 星环带线位（确定性：seed 随机流，木星式三段群组——halo 淡雾 / main 密带 / ringlet 亮线）
    const bandLines: { rr: number; lw: number; alpha: number; u: number; phase: number }[] = []
    if (ring) {
      const bandInner = radius * 1.087
      const bandW = radius * 0.42
      const groups = [
        { from: 0.0, to: 0.16, n: 3, a: [0.08, 0.15], lw: [0.008, 0.014] },
        { from: 0.24, to: 0.74, n: 7, a: [0.16, 0.34], lw: [0.012, 0.028] },
        { from: 0.82, to: 1.0, n: 3, a: [0.28, 0.46], lw: [0.012, 0.02] }
      ]
      for (const g of groups) {
        for (let i = 0; i < g.n; i += 1) {
          const t = i / (g.n - 1)
          bandLines.push({
            rr: bandInner + bandW * (g.from + (g.to - g.from) * t),
            lw: radius * (g.lw[0] + (g.lw[1] - g.lw[0]) * random()),
            alpha: g.a[0] + (g.a[1] - g.a[0]) * random(),
            u: random(), // 配色抽取的随机数：环线颜色每帧按当前配色表重抽（随背景走）
            phase: random() * Math.PI * 2
          })
        }
      }
    }

    const tilt = 0.38
    let raf = 0
    // raf 非 0 只代表「还有一帧排着」（draw 一进来就清零）——retint 靠它判断要不要自己补排一帧
    let last = performance.now()
    // 颜色变了、下一帧要画：冻结期间的环境闸也放这一帧过去
    let dirty = false
    let angle = random() * Math.PI * 2

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      // 环境总闸（design-system/ambient）：遮罩浮窗开 = 冻结重绘。只跳过作画、保持排帧——
      // 换背景的亮度采样是异步的，采样写完时球要能接着重画。旧写法在冻结帧直接停循环，
      // 球就定格在浮窗打开那刻的旧帧（设置面板里切到星落冰河，粒子球「变回原来版本」，2026-11-25；
      // LiquidRing 的同类问题 11-22 已按「跳过作画但保持排帧」修过，这里漏了）
      const ticking = !reduced && !document.hidden
      raf = 0
      const frozen = ambientFrozen()
      if (frozen && !dirty) {
        if (ticking) raf = requestAnimationFrame(draw)
        return
      }
      // 冻结期间补的这一帧（旋钮改了颜色）只换色、不推进自转角
      dirty = false
      if (!reduced && !frozen) angle += dt * (active ? 0.34 : 0.13)

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, frame, frame)
      const cx = frame / 2
      const cy = frame / 2
      // 扩画布只为放完星环两端：垫光 / 底盘 / 沙粒裁在原来的方形里，暗背景的观感不变
      ctx.save()
      ctx.beginPath()
      ctx.rect((frame - size) / 2, (frame - size) / 2, size, size)
      ctx.clip()

      // 背景亮度权重（§六同款死区斜坡，读实测亮度）：亮背景下底盘/垫光退场、配色偏深蓝
      const lumNow = readMeasuredLum()
      const wBright = brightnessWeight(lumNow)
      // 沙粒的配色 / 密度按哪个亮度算（--orbit-orb-grain-lum，缺省 = 实测亮度）：底干净的场景用不着亮背景那套 1.8 倍的
      // 密度和彩点，可以按暗背景配（2026-12-04 用户「这个背景干净，不用画那么多沙粒，可以用暗色模式来做」）。
      // 只管沙粒——底盘 / 垫光 / 星环的亮背景处理仍看实测亮度（暗色那块底盘在亮底上就是「圆形阴影」）
      const grainLumRaw = readToken('--orbit-orb-grain-lum', '')
      const wGrain = brightnessWeight(grainLumRaw ? parseFloat(grainLumRaw) || 0 : lumNow)

      // 背光垫 v4（2026-11-15 用户四轮：垫光「太方正」真因 = 径向 2.4R 超出方形 canvas
      // → 光晕被画布边界硬切成方形）。收缩到 canvas 内切圆 1.45R（衰减恰好在圆内归零，
      // 亮区恒为圆形）；中性白 lighter 不变。浓度走 --orbit-particle-halo（0=关）
      if (halo) {
        // 亮背景衰减：白垫在亮底托不起球，只剩一圈可辨的淡盘（圆形阴影的第二来源）
        const haloAlpha = (parseFloat(readToken('--orbit-particle-halo', '0.35')) || 0) * (1 - 0.9 * wBright)
        if (haloAlpha > 0) {
          const white = readToken('--orbit-white', '241 247 255')
          const halo = ctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, radius * 1.45)
          halo.addColorStop(0, rgb(white, haloAlpha))
          halo.addColorStop(0.4, rgb(white, haloAlpha * 0.6))
          halo.addColorStop(0.75, rgb(white, haloAlpha * 0.25))
          halo.addColorStop(1, rgb(white, 0))
          ctx.globalCompositeOperation = 'lighter'
          ctx.fillStyle = halo
          ctx.beginPath()
          ctx.arc(cx, cy, radius * 1.45, 0, Math.PI * 2)
          ctx.fill()
          ctx.globalCompositeOperation = 'source-over'
        }
      }

      // 星体底盘：极淡暗球，给沙粒一个体积读感（半透明，不遮挡背景）。
      // 亮背景按权重彻底退场——墨盘、纸盘都退：亮底上任何圆盘都读作「垫了一块」
      // （2026-11-23 用户判词「圆形阴影很难看」），暗背景保留 0.32/0.1 的体积读感
      if (wBright < 1) {
        const base = ctx.createRadialGradient(cx - radius * 0.4, cy - radius * 0.45, radius * 0.1, cx, cy, radius * 1.25)
        base.addColorStop(0, rgb(ink, 0.32 * (1 - wBright)))
        base.addColorStop(1, rgb(ink, 0.1 * (1 - wBright)))
        ctx.fillStyle = base
        ctx.beginPath()
        ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2)
        ctx.fill()
      }

      // 亮背景不设任何衬底盘：这里的墨盘 / 钴蓝珠两版托底都被判作「圆形阴影」
      // （2026-11-23 / 11-25），球体的存在感改由沙粒自己承担（配色见 GRAINS，密度 / 实度见下）

      // 沙粒：体积投影，深处更暗更小、近处更亮更大；光源在左上前方
      const sinA = Math.sin(angle)
      const cosA = Math.cos(angle)
      const sinT = Math.sin(tilt)
      const cosT = Math.cos(tilt)
      const lx = -0.42
      const ly = -0.5
      const lz = 0.76
      // 亮背景下沙粒更密更实：球体没有托底，全靠颗粒叠出体积（暗背景各项 ×1，原样）
      const alphaBoost = 1 + 0.7 * wGrain
      const grain = (radius / 46) * (1 + 0.25 * wGrain) // 细沙基础尺寸随球体等比
      const activeCount = Math.min(points.length, Math.round(count * (1 + 0.8 * wGrain)))
      refreshPalette(wGrain, readToken('--orbit-orb-deep', '8 12 16'), wGrain > 0 ? readLit() : NO_LIT)

      for (let i = 0; i < activeCount; i += 1) {
        const p = points[i]
        const x = p.x * cosA + p.z * sinA
        const z = -p.x * sinA + p.z * cosA
        const y = p.y * cosT - z * sinT
        const zz = p.y * sinT + z * cosT
        const depth = (zz + 1) / 2
        // 有机漂移：每粒带相位的微幅呼吸
        const wob = Math.sin(now / 900 + p.phase)
        const ox = Math.cos(p.phase * 2.3) * wob * 0.8
        const oy = Math.sin(p.phase * 1.7) * wob * 0.8
        const px = cx + x * radius + ox
        const py = cy + y * radius + oy
        // 受光：伪法线朝向光源越正越亮；floor 0.25→0.3 + bright 倍率（更密更亮提案）
        const len = Math.hypot(p.x, p.y, p.z) || 1
        const light = 0.55 + 0.45 * Math.max(0, (p.x * lx + p.y * ly + (p.z / len) * lz) / len)
        const pe = pickTint(p.u)
        // 亮背景：彩点再提一档亮度（更亮更跳，2026-11-28）；暗背景 wBright=0 原样
        const alpha = Math.min(1, (0.3 + 0.75 * depth) * light * (pe.accent ? 1.45 + 0.25 * wGrain : 1) * bright * alphaBoost)
        const d = Math.max(0.5, (0.45 + depth * 1.0) * grain)
        ctx.fillStyle = rgb(pe.c, Math.min(1, alpha))
        ctx.fillRect(px - d / 2, py - d / 2, d, d)
      }

      // 闪光粒：少数加色辉光点（工作态转冷蓝、更多更亮）
      ctx.globalCompositeOperation = 'lighter'
      for (let i = 0; i < activeCount; i += 1) {
        const p = points[i]
        if (!p.sparkle) continue
        const x = p.x * cosA + p.z * sinA
        const z = -p.x * sinA + p.z * cosA
        const y = p.y * cosT - z * sinT
        const zz = p.y * sinT + z * cosT
        if (zz < 0) continue
        const depth = (zz + 1) / 2
        const px = cx + x * radius
        const py = cy + y * radius
        const twinkle = 0.5 + 0.5 * Math.sin(now / 650 + p.phase)
        const s = (active ? 7 : 4.6) * (0.5 + depth) * twinkle * (1 + 0.2 * wGrain)
        ctx.globalAlpha = Math.min(1, (active ? 0.85 : 0.5) * twinkle * (1 + 0.3 * wGrain))
        ctx.drawImage(active ? glowAccent : glowAccent, px - s / 2, py - s / 2, s, s)
      }
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      ctx.restore()

      if (ring) {
        // 木星式星环带：多组密集椭圆线（粗细/亮度/颜色渐变，配色与球体一致）。
        // 全部完整椭圆——带内缘在球体轮廓之外（距球 0.087×球半径），不再被球面亮部冲淡出断点。
        // 带整体径向宽度 = 0.42×球半径（比例固化；参考窗口下≈日期数字高度，不与日期元素耦合）。
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(-0.32)
        const aspect = 0.354
        const bandInner = radius * 1.087
        const bandW = radius * 0.42
        // 远近明暗：环上点的屏幕纵位 v∈[-1, 1]（+1=身前最低点，-1=身后最高点），
        // 亮度在 [身前 1, 身后 RING_BACK_DIM] 间 smoothstep 渐变——绕到身后缓缓变暗，无阶跃
        const tiltSin = Math.sin(0.32)
        const tiltCos = Math.cos(0.32)
        const vAmp = Math.sqrt(tiltSin * tiltSin + aspect * tiltCos * aspect * tiltCos)
        const soft = (x: number): number => {
          const s = Math.min(1, Math.max(0, x))
          return s * s * (3 - 2 * s)
        }
        /** 远近系数（身前 1 → 身后 RING_BACK_DIM）× 遮挡衰减：球心距进柔化带 × 绕到身后，两个 smoothstep 相乘——无阶跃 */
        const factorAt = (t: number, rr: number) => {
          const ct = Math.cos(t)
          const st = Math.sin(t)
          const yn = -tiltSin * ct + aspect * tiltCos * st
          const v = yn / vAmp
          const d = (v + 1) / 2
          const dist = (rr / radius) * Math.hypot(ct * tiltCos + aspect * st * tiltSin, yn)
          const inside = 1 - soft((dist - RING_OCCLUDE_FROM) / (RING_OCCLUDE_TO - RING_OCCLUDE_FROM))
          const back = 1 - soft((yn + 0.14) / 0.22)
          const occlude = 1 - (1 - RING_OCCLUDE_MIN) * inside * back
          return (RING_BACK_DIM + (1 - RING_BACK_DIM) * d * d * (3 - 2 * d)) * occlude
        }
        // styleFor 收三个量：alpha = 基准透明度（不含远近）、color、factor = 远近系数（身前 1 → 身后 RING_BACK_DIM）。
        // 远近系数单独传：亮背景的冰白亮线要先垫透明度下限再乘它——乘进基准里再垫下限，远近差就被压平
        // （2026-11-28 用户「被粒子遮住的部分应该渐变变淡，前面更清晰」）
        const strokeBand = (op: GlobalCompositeOperation, styleFor: (alpha: number, color: string, factor: number) => string, widen: number): void => {
          ctx.globalCompositeOperation = op
          for (const line of bandLines) {
            const tw = 0.82 + 0.18 * Math.sin(now / 1300 + line.phase)
            ctx.lineWidth = line.lw + widen
            const SEG = 30
            let prev = 0
            for (let i = 1; i <= SEG; i += 1) {
              const t1 = (Math.PI * 2) * (i / SEG)
              const tm = (prev + t1) / 2
              /* 星环不透明度 ×1.3（2026-11-15 用户：环太透明，更实一点点） */
              ctx.strokeStyle = styleFor(Math.min(1, line.alpha * 1.3 * tw), pickTint(line.u).c, factorAt(tm, line.rr))
              ctx.beginPath()
              ctx.ellipse(0, 0, line.rr, line.rr * aspect, 0, prev, t1)
              ctx.stroke()
              prev = t1
            }
          }
        }
        // 亮背景下的星环（2026-11-25 用户「星环在亮色背景下还是不太清晰」）：环线是加色合成的浅蓝，
        // 落在白色网点上加不出差异。先按同一组线位用深色（--orbit-orb-deep）普通合成描一遍略粗的底，
        // 再照常叠浅色环线——每条线变成「深边 + 亮芯」：白底靠深边立形，球面靠亮芯。
        // 暗背景 wBright=0 不进这一遍，观感不变
        if (wBright > 0) {
          // 深边的颜色与浓度走 token（backdropLum 写颜色）。首版用球体主粒的深色 × 2.2、加粗 0.022R，
          // 用户判「太深色，要兼顾整体视觉的和谐」——亮背景下环线只要立得住形即可，它只是画面里的一根细线
          const ringColor = readToken('--orbit-orb-ring', '8 12 16')
          const ringAlpha = (parseFloat(readToken('--orbit-orb-ring-alpha', '1')) || 0) * wBright
          strokeBand('source-over', (alpha, _color, factor) => rgb(ringColor, Math.min(1, alpha * factor * ringAlpha)), radius * 0.016 * wBright)
          // 冰白亮线（2026-11-28 用户「星环要更亮更跳」）：浅蓝环线落在白色网点上没有差异，加色合成
          // 在白底上更加不出东西——深边之上用普通合成压一遍冰白高光线（主色蓝向白提亮一半），
          // 「深边 + 冰白亮芯」在白网点和钴蓝玻璃上都立得住。中途试过饱和天蓝：三档倍率看不出区别，
          // 颜色和白网点太近，调强度没用。按 wBright 渐进，暗背景不进这一遍
          // 强度走 --orbit-orb-ring-lit（alpha 倍率，每帧重读，可实时调档）
          const ringLit = parseFloat(readToken('--orbit-orb-ring-lit', '2.2')) || 2.2
          const iceWhite = rgbTriplet(readToken('--orbit-white', '241 247 255'))
          const ringIce = mixTriplet(rgbTriplet(accent), iceWhite, 0.5)
          // 透明度下限 0.18：带外侧那组淡线的基准 alpha 只有 0.08，单乘倍率救不回来（三档倍率看不出区别）。
          // 先垫下限、再乘远近系数：身前 0.32~0.85，绕到身后 0.11~0.30，smoothstep 过渡无阶跃
          strokeBand(
            'source-over',
            (alpha, _color, factor) => rgb(ringIce, Math.min(1, (0.18 + alpha) * ringLit * factor * wBright)),
            radius * 0.012 * wBright
          )
        }
        strokeBand('lighter', (alpha, color, factor) => rgb(color, alpha * factor), 0)
        // 环上亮点：骑在环带中线的轨道蓝点。
        // 普通合成（出加色层）——颜色即全局 --orbit-accent 本色，不被环线叠色冲偏
        ctx.globalCompositeOperation = 'source-over'
        const nodeR = bandInner + bandW * 0.5
        const nodeAngle = reduced ? 0.8 : angle * 1.9
        const nx = Math.cos(nodeAngle) * nodeR
        const ny = Math.sin(nodeAngle) * nodeR * aspect
        // 蓝点遮挡：仅绕进 a 弧（上方/身后、在球面盘内）时渐变压暗，前景与球外全亮
        const kNode = Math.min(1, (radius / nodeR) ** 2)
        const tcNode = Math.asin(Math.sqrt(Math.min(1, (1 - kNode) / (1 - aspect * aspect))))
        const TNode = ((nodeAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
        let nodeDim = 1
        if (TNode >= Math.PI + tcNode && TNode <= Math.PI * 2 - tcNode) {
          const d = (TNode - Math.PI - tcNode) / (Math.PI - 2 * tcNode)
          nodeDim = 1 + (RING_BACK_DIM - 1) * (d * d * (3 - 2 * d))
        }
        ctx.fillStyle = rgb(accent, Math.min(1, 0.95 * nodeDim))
        ctx.shadowColor = rgb(accent, 0.9)
        ctx.shadowBlur = 10
        ctx.beginPath()
        ctx.arc(nx, ny, 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.restore()
      }

      if (ticking) raf = requestAnimationFrame(draw)
    }

    /** 重着色（token 变了）：重读墨色 / 粒子色链，换辉光贴片，作废配色表缓存，再补一帧——冻结期间也补，预览要跟着
     *  旋钮走。不碰画布尺寸 / 粒子表 / 随机流，所以没有清空和重建的闪烁（拖旋钮时也不再每一步重排上万粒子） */
    const retint = (): void => {
      ink = readToken('--orbit-ink', '8 12 16')
      accent = readToken('--orbit-particle-accent', '92 172 255')
      glowAccent = makeGlowSprite(accent)
      readGrains()
      paletteKey = ''
      dirty = true
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    retintRef.current = retint

    raf = requestAnimationFrame(draw)
    const onVisible = () => {
      if (!document.hidden && !reduced && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [size, seed, active, ring, silhouetteRatio, HOT_BUILD])

  return (
    <canvas
      ref={canvasRef}
      className={className ? `particle-orb ${className}` : 'particle-orb'}
      style={framePad ? { width: frame, height: frame, margin: -(frame - size) / 2 } : { width: size, height: size }}
      aria-hidden="true"
    />
  )
}
