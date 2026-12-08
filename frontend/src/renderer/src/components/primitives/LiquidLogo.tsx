import { useEffect, useRef, useState } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'
import { ambientFrozen } from '../../design-system/ambient'
import { makeValueNoise } from './valueNoise'

/** 构建标记：模块每次（热）求值都是一个全新的字符串，放进绘制 effect 的依赖（同 LiquidBar 的 HOT_BUILD：
 *  React Fast Refresh 只重渲染、不重跑依赖没变的 effect——没它，热更新后页面上挂着的组件函数已经是新的，
 *  跑着的绘制循环还是上一版闭包） */
const HOT_BUILD = `LiquidLogo build ${Math.random().toString(36).slice(2)}`

/** 铬色端点（token 读取）：与 LiquidBar / LiquidRing 同一套——同一片水银 */
const MERCURY_TOKENS = ['--orbit-chrome-lo', '--orbit-chrome-mid', '--orbit-chrome-silver', '--orbit-chrome-hi', '--orbit-accent'] as const

/** 流动参数：噪声尺度（css px）/ 流速 / 幅度；光窗 = 一道沿字标慢慢扫过去的亮带（周期秒 / 幅度） */
const FLOW_SCALE = 26
const FLOW_SPEED = 0.22
const FLOW_GAIN = 0.22
const SWEEP_PERIOD = 9.4
const SWEEP_GAIN = 0.14

/** 铬面三段映射阈值（同 LiquidBar 的 TONES）：lo→mid / mid→silver / silver→hi */
const MID_RANGE: [number, number] = [0.3, 0.72]
const SILVER_RANGE: [number, number] = [0.72, 0.92]
const HI_RANGE: [number, number] = [0.92, 1.0]
/** 最亮段往 accent 染一点（液态金属映着环境的颜色） */
const ACCENT_TINT = 0.16

/** 描边随背景（2026-12-02 用户「暗底我反而觉得要有描边；亮底的描边色还可以再柔」→「暗底要描深色边显得更纤细」）：
 *  按实测亮度起坡 k（0 暗 → 1 亮）。一支深色描边，颜色从墨（暗底：把字边的铬高光收进去，字读作更细）退到
 *  铬暗部——背景同色相石板色——轻压向墨（亮底：只比字身主体深一档，不用纯黑——黑边在粉 / 蓝底上都发脏）；
 *  深浅两端各走一枚 token。描边带一点模糊 = 柔边 */
const STROKE_RAMP: [number, number] = [0.3, 0.6]
/** 亮底描边压向墨的比例（2026-12-02 用户「亮底还可以更浅一些，保证比 Logo 文字主体深即可」：0.6 → 0.35，
 *  只比字身的钢蓝暗面深一档；字身中段是银，描边仍是轮廓） */
const STROKE_INK_MIX = 0.35
const STROKE_BLUR = 0.5

interface Stroke {
  color: string
  alpha: number
}

type Triplet = [number, number, number]

function readTriplet(name: string, fallback: Triplet): Triplet {
  if (typeof window === 'undefined') return fallback
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const parts = raw.split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return fallback
  return [parts[0], parts[1], parts[2]]
}

function readNumber(name: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback
  const value = Number(getComputedStyle(document.documentElement).getPropertyValue(name).trim())
  return Number.isFinite(value) ? value : fallback
}

const mix = (a: Triplet, b: Triplet, t: number): Triplet => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
]
const sstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
const ramp = (r: number, [e0, e1]: [number, number]): number => Math.max(0, Math.min(1, (r - e0) / (e1 - e0)))

/** 反射强度 → 铬色（lo → mid → silver → hi，最亮段染 accent） */
function chrome(r: number, lo: Triplet, mid: Triplet, silver: Triplet, hi: Triplet, accent: Triplet): Triplet {
  let c: Triplet
  if (r < MID_RANGE[0]) c = lo
  else if (r < MID_RANGE[1]) c = mix(lo, mid, ramp(r, MID_RANGE))
  else if (r < SILVER_RANGE[1]) c = mix(mid, silver, ramp(r, SILVER_RANGE))
  else c = mix(silver, hi, ramp(r, HI_RANGE))
  if (r > 0.84) c = mix(c, accent, ACCENT_TINT * (r - 0.84) / 0.16)
  return c
}

interface LiquidLogoProps {
  /** 字标位图（带 alpha 的原图）：只取字形轮廓（alpha）和铬面明暗（亮度当反射场），颜色全部重画 */
  src: string
  alt: string
  /** 原图 <img> 的类名（图盒 / 对齐契约沿用原规则） */
  className?: string
}

/**
 * 液态金属字标（2026-12-02 用户「用做金属进度条 / 滚动条的方法重新绘制填充，做成会流动色彩、能适应背景的标，
 * 完全保留原有样式，最多加个描边」）。
 * 原图只贡献两样东西：alpha > 0.92 的字形掩膜、每个字身像素的亮度（原来烘进去的倒角高光 / 暗面 = 反射场）。
 * 颜色全部换成 LiquidBar / LiquidRing 同一套铬色映射（token 由 backdropLum 按背景写 → 换背景自动换色），
 * 在反射场上叠 value noise 的流动 + 一道慢慢扫过去的光窗。
 * 描边随背景：一支深色边——暗底近墨（把字边收细），亮底退到背景同色相的深石板色（不用纯黑——黑边在粉 / 蓝底上都发脏），
 * 按实测亮度在两端之间过渡，深浅各走一枚 token。
 * 降级：canvas 2d 拿不到 / 图挂了 → 原图 <img> 照常显示（.is-liquid 不挂）。
 * 帧约定与 LiquidBar 相同：reduced-motion / 页面隐藏时停帧；环境总闸（设置浮窗）= 跳过作画但保持排帧。
 */
export function LiquidLogo({ src, alt, className }: LiquidLogoProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  // 外观面板旋转 accent 家族 / 背景解算（铬色端点、铬件暗部、实测亮度都晚于 TOKENS_REV 写）→ 重跑绘制 effect 重读 token
  const [tokensRev, setTokensRev] = useState(0)
  useEffect(() => {
    const onTokensRev = (): void => setTokensRev((v) => v + 1)
    window.addEventListener(TOKENS_REV_EVENT, onTokensRev)
    window.addEventListener(BACKDROP_SOLVED_EVENT, onTokensRev)
    return () => {
      window.removeEventListener(TOKENS_REV_EVENT, onTokensRev)
      window.removeEventListener(BACKDROP_SOLVED_EVENT, onTokensRev)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const host = img.parentElement
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const noise = makeValueNoise()
    let raf = 0
    let last = performance.now()
    let clock = 0
    let disposed = false
    // 重建后的第一帧必须出图，不受环境闸拦：rebuild 给画布换的是一张空白位图，冻结期间若直接跳过作画，
    // 字标会一直空到关掉设置（2026-12-05：外观面板里一碰旋钮左上角字标就没了，和粒子星球是同一类毛病）
    let mustPaint = true

    // 铬色端点 / 描边料：一次 effect 读一遍（token 变更走 tokensRev 重跑）
    const palette = (): [Triplet, Triplet, Triplet, Triplet, Triplet] => {
      const [lo, mid, silver, hi, accent] = MERCURY_TOKENS.map((token) => readTriplet(token, [128, 128, 128]))
      return [lo, mid, silver, hi, accent]
    }
    const rgba = (c: Triplet, alpha: number): string =>
      `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])} / ${alpha.toFixed(3)})`
    const strokeFor = (lo: Triplet): Stroke => {
      const k = sstep(STROKE_RAMP[0], STROKE_RAMP[1], readNumber('--orbit-backdrop-lum-measured', 0.15))
      const ink = readTriplet('--orbit-ink', [8, 12, 16])
      const alphaDark = readNumber('--orbit-logo-stroke-alpha-dark', 0.7)
      const alpha = alphaDark + (readNumber('--orbit-logo-stroke-alpha', 0.75) - alphaDark) * k
      return { color: rgba(mix(ink, lo, (1 - STROKE_INK_MIX) * k), alpha), alpha }
    }

    // 基底（随盒尺寸重算）：原图缩到画布尺寸 → 字身掩膜 / 反射场 / 外扩一圈的描边形状
    let W = 0
    let H = 0
    let dpr = 1
    let body = new Uint8Array(0)
    let refl = new Float32Array(0)
    let shape: HTMLCanvasElement | null = null
    let outline: HTMLCanvasElement | null = null
    let image: ImageData | null = null
    const rebuild = (): boolean => {
      const box = img.getBoundingClientRect()
      dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.round(box.width * dpr))
      const h = Math.max(1, Math.round(box.height * dpr))
      if (w < 2 || h < 2) return false
      const base = document.createElement('canvas')
      base.width = w
      base.height = h
      const bctx = base.getContext('2d')
      if (!bctx) return false
      bctx.drawImage(img, 0, 0, w, h)
      const src = bctx.getImageData(0, 0, w, h).data
      const nextBody = new Uint8Array(w * h)
      const nextRefl = new Float32Array(w * h)
      for (let i = 0; i < w * h; i++) {
        if (src[i * 4 + 3] > 235) {
          nextBody[i] = 1
          nextRefl[i] = (0.2126 * src[i * 4] + 0.7152 * src[i * 4 + 1] + 0.0722 * src[i * 4 + 2]) / 255
        }
      }
      // 描边形状：掩膜向 12 向各挪 R 像素叠出来 = 字形外扩一圈（颜色每帧按背景染）
      const mask = document.createElement('canvas')
      mask.width = w
      mask.height = h
      const mctx = mask.getContext('2d')
      if (!mctx) return false
      const mid = mctx.createImageData(w, h)
      for (let i = 0; i < w * h; i++) {
        if (nextBody[i]) {
          mid.data[i * 4] = mid.data[i * 4 + 1] = mid.data[i * 4 + 2] = 255
          mid.data[i * 4 + 3] = 255
        }
      }
      mctx.putImageData(mid, 0, 0)
      const grown = document.createElement('canvas')
      grown.width = w
      grown.height = h
      const gctx = grown.getContext('2d')
      const tinted = document.createElement('canvas')
      tinted.width = w
      tinted.height = h
      const tctx = tinted.getContext('2d')
      if (!gctx || !tctx) return false
      const spread = Math.max(1, Math.round(1.1 * dpr))
      for (let k = 0; k < 12; k++) {
        const angle = (k / 12) * Math.PI * 2
        gctx.drawImage(mask, Math.cos(angle) * spread, Math.sin(angle) * spread)
      }
      W = w
      H = h
      body = nextBody
      refl = nextRefl
      shape = grown
      outline = tinted
      image = ctx.createImageData(w, h)
      canvas.width = w
      canvas.height = h
      mustPaint = true
      return true
    }

    const paint = (colors: [Triplet, Triplet, Triplet, Triplet, Triplet], strokes: Stroke[]): void => {
      if (!image || !shape || !outline) return
      const [lo, mid, silver, hi, accent] = colors
      const data = image.data
      const sweep = ((clock / SWEEP_PERIOD) % 1) * 1.5 - 0.25
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x
          const o = i * 4
          if (!body[i]) {
            data[o + 3] = 0
            continue
          }
          const u = x / W
          const ripple = noise(x / (FLOW_SCALE * dpr), y / (FLOW_SCALE * dpr) - clock * FLOW_SPEED) - 0.5
          const band = Math.exp(-((u - sweep) * (u - sweep)) / 0.012)
          const r = Math.max(0, Math.min(1, refl[i] + FLOW_GAIN * ripple + SWEEP_GAIN * band * (0.4 + refl[i])))
          const c = chrome(r, lo, mid, silver, hi, accent)
          data[o] = c[0]
          data[o + 1] = c[1]
          data[o + 2] = c[2]
          data[o + 3] = 255
        }
      }
      // putImageData 是整像素替换、不是合成：描边不能先画（会被连透明像素一起抹掉）——
      // 先铺字身，描边走 destination-over，只落在字身之外
      ctx.clearRect(0, 0, W, H)
      ctx.putImageData(image, 0, 0)
      // 描边只落在字身之外
      for (const stroke of strokes) {
        if (stroke.alpha <= 0.02) continue
        const octx = outline.getContext('2d')
        if (!octx) continue
        octx.globalCompositeOperation = 'source-over'
        octx.clearRect(0, 0, W, H)
        octx.filter = `blur(${(STROKE_BLUR * dpr).toFixed(2)}px)`
        octx.drawImage(shape, 0, 0)
        octx.filter = 'none'
        octx.globalCompositeOperation = 'source-in'
        octx.fillStyle = stroke.color
        octx.fillRect(0, 0, W, H)
        ctx.globalCompositeOperation = 'destination-over'
        ctx.drawImage(outline, 0, 0)
        ctx.globalCompositeOperation = 'source-over'
      }
    }

    const draw = (now: number): void => {
      raf = 0
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复作画，循环不死）；
      // 例外是重建后的第一帧（mustPaint）：只出图、不推进时钟，不然冻结期间字标是空的
      const frozen = ambientFrozen()
      if (frozen && !mustPaint) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      mustPaint = false
      if (!frozen) clock += dt
      paint(colors, strokes)
      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
    }
    const requestDraw = (): void => {
      if (!raf && !disposed && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    const onVisible = (): void => {
      if (!document.hidden) requestDraw()
    }
    // 铬色端点 / 描边料一次读定（token 变更走 tokensRev 重跑本 effect）
    const colors = palette()
    const strokes: Stroke[] = [strokeFor(colors[0])]
    const start = (): void => {
      if (disposed || !img.naturalWidth || !rebuild()) return
      host?.classList.add('is-liquid')
      requestDraw()
    }
    if (img.complete && img.naturalWidth > 0) start()
    else img.addEventListener('load', start, { once: true })
    const observer = new ResizeObserver(() => {
      if (!img.naturalWidth) return
      if (rebuild()) requestDraw()
    })
    observer.observe(img)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      raf = 0
      observer.disconnect()
      img.removeEventListener('load', start)
      document.removeEventListener('visibilitychange', onVisible)
      host?.classList.remove('is-liquid')
    }
  }, [src, tokensRev, HOT_BUILD])

  return (
    <>
      <canvas ref={canvasRef} className="brand-logo__liquid" aria-hidden="true" />
      <img ref={imgRef} className={className} src={src} alt={alt} />
    </>
  )
}
