import { useEffect, useRef, useState } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'
import { ambientFrozen } from '../../design-system/ambient'
import { makeValueNoise } from './valueNoise'

/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进绘制 effect 的依赖。
 *  React 的 Fast Refresh 只重渲染、不重跑依赖没变的 effect——没有它，文件热更新后跑着的绘制循环还是上一版闭包
 *  （同 ParticleOrb / LiquidBar；不用 Symbol：React 开发版比依赖时把依赖数组拼成字符串，Symbol 一拼就抛异常） */
const HOT_BUILD = `LiquidFill build r93a ${Math.random().toString(36).slice(2)}`

interface LiquidFillProps {
  /** 液位 0..1：从管的左端灌到这儿 */
  value: number
  /** 亮档（同 LiquidBar）：底色抬亮、高光提前、内阴影收浅 */
  tone?: 'default' | 'bright'
  /** 警示染色：过了压缩线 / 九成，水银往「异常红」里掺——只掺暗部，亮部的金属反光留着（ok = 不掺）。
   *  红取 --orch-alert-rgb（同未送达那一行的 Retry 字色，主题变体跟着它走；九十四轮用户「不要放绿色、黄色元素…
   *  红色也要和 Retry 那个字色走同一个颜色」——原先的琥珀 / 朱砂两档并成一档红） */
  mood?: 'ok' | 'warn' | 'danger'
  className?: string
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/* 铬色端点（token 读取）与 LiquidRing / LiquidBar 同一套——同一片水银 */
const MERCURY_TOKENS = ['--orbit-chrome-lo', '--orbit-chrome-mid', '--orbit-chrome-silver', '--orbit-chrome-hi', '--orbit-accent'] as const

/** 液位跟随：略欠阻尼的弹簧——读数变了液面滑过去、带一点过冲再荡回 */
const FOLLOW_OMEGA = 9.5
const FOLLOW_DAMP = 10
/** 弯月面晃荡（slosh）：液面加减速时前后荡，停下后自由衰减几个来回 */
const SLOSH_OMEGA = 11
const SLOSH_ZETA = 0.16
const SLOSH_GAIN = 0.12
const SLOSH_MAX = 2.4
const MERCURY_ALPHA = 0.96
const TUBE_ALPHA = 0.8
const MERCURY_DIM = 0.98
/** 两档观感：数值同 LiquidBar 的 TONES */
const TONES = {
  default: { base: 0.6, window: 0.34, shadow: 1, bevelDark: 0.42, bevelSpec: 0.34, mid: [0.3, 0.72], silver: [0.72, 0.92], hi: [0.95, 1.0] },
  bright: { base: 0.74, window: 0.42, shadow: 1.15, bevelDark: 0.66, bevelSpec: 0.52, mid: [0.34, 0.74], silver: [0.7, 0.9], hi: [0.9, 1.0] }
} as const
/** 警示染色掺多少（掺哪个红见 ALERT_TOKEN）：过压缩线淡一档、九成深一档——同一支红，差在浓淡。
 *  淡档 0.5：截面还读得出是水银，但已经明显泛红（琥珀那版 0.6 只读作香槟银，是色相的问题，不是浓度） */
const MOODS = { ok: 0, warn: 0.5, danger: 0.9 } as const
/** 异常红：挂在 html 上的自定义属性（app.css 编排一节里定义，= Retry 的字色）；读不到就落回 token */
const ALERT_PROP = '--orch-alert-rgb'
const ALERT_FALLBACK = '167 0 0'

/**
 * 液态水银液位条（2026-12-06 用户「上下文容量条的填充也做成液态金属吧」）：横放的玻璃管，水银从左端灌到 value。
 * 画法是 LiquidBar（竖向滚动条的液柱）转置 90°——同一套铬色映射 / 表面噪声 / 弯月面晃荡，只是不跟滚动走、跟读数走：
 * 读数变了液面带一点惯性滑到新位置，加减速时前端弯月面晃两下；静止时只剩液面的长波与表面反光在慢慢走。
 * Canvas2D 逐像素（透明窗下 WebGL 不稳；画布只有百来像素宽，一帧几千个点）。
 * 帧约定与 LiquidBar 相同：reduced-motion / 页面隐藏时停帧；环境总闸（设置浮窗）= 跳过作画但保持排帧，重建后第一帧必出图。
 */
export function LiquidFill({ value, tone = 'default', mood = 'ok', className }: LiquidFillProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // 最新读数 / 警示档走 ref：绘制循环每帧读，读数变了不必重跑 effect
  const valueRef = useRef(value)
  valueRef.current = value
  const moodRef = useRef(mood)
  moodRef.current = mood
  // 外观面板旋转 accent 家族 / 背景解算（铬件暗部由 backdropLum 写，晚于 TOKENS_REV）→ 重跑绘制 effect 重读 token
  const [tokensRev, setTokensRev] = useState(0)
  useEffect(() => {
    const onTokensRev = () => setTokensRev((v) => v + 1)
    window.addEventListener(TOKENS_REV_EVENT, onTokensRev)
    window.addEventListener(BACKDROP_SOLVED_EVENT, onTokensRev)
    return () => {
      window.removeEventListener(TOKENS_REV_EVENT, onTokensRev)
      window.removeEventListener(BACKDROP_SOLVED_EVENT, onTokensRev)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const triplet = (token: string, fallback: string): number[] => readToken(token, fallback).split(' ').map(Number)
    const palette = MERCURY_TOKENS.map((token) => triplet(token, '128 128 128'))
    const [lo, mid, silver, hi, accent] = palette
    // 异常红从画布继承到的自定义属性里读（跟 CSS 里的 var(--orch-alert) 同一个来源，主题变了这里是同一个红）
    const alertRaw = getComputedStyle(canvas).getPropertyValue(ALERT_PROP).trim()
    const alertRgb = alertRaw ? alertRaw.split(' ').map(Number) : []
    const tintAlert = alertRgb.length === 3 && alertRgb.every(Number.isFinite) ? alertRgb : triplet('--orbit-danger-deep', ALERT_FALLBACK)
    const look = TONES[tone]
    const mix = (a: number[], b: number[], t: number): [number, number, number] => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]
    const sstep = (e0: number, e1: number, x: number): number => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
      return t * t * (3 - 2 * t)
    }
    const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

    const noise = makeValueNoise()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = performance.now()
    const start = last
    // 重建后的第一帧必须出图，不受环境闸拦（同 LiquidBar）：冻结期间换了主题，液面不能停在旧主题的铬色
    let mustPaint = true
    // 液面状态（css px）：len 前端位置 / v 弹簧速度；wA 弯月面晃荡位移（前端 −0.6·wA）
    const pos = { len: 0, v: 0, prevV: 0, wA: 0, wV: 0, ready: false }
    let image: ImageData | null = null
    // 每一行（设备像素）的管截面量：yn 归一化纵位 / soft 管体隶属度 / wallHi 壁线高光 / shade 内壁阴影 / inner 内缘环境色 / bevel 倒角
    let rows: { yn: number; soft: number; wallHi: number; shade: number; inner: number; bevel: number }[] = []

    const draw = (now: number): void => {
      raf = 0
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复作画，循环不死）
      const frozen = ambientFrozen()
      if (frozen && !mustPaint) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      mustPaint = false

      const rect = canvas.getBoundingClientRect()
      const cssW = rect.width
      const cssH = rect.height
      // 不在版面上（零宽 / 被折叠）：不画，循环照排
      if (cssW < 2 || cssH < 2) {
        pos.ready = false
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }

      // 液面目标 = 液位 × 管长
      const target = clamp(valueRef.current, 0, 1) * cssW
      if (!pos.ready) {
        pos.len = target
        pos.v = 0
        pos.prevV = 0
        pos.wA = 0
        pos.wV = 0
        pos.ready = true
      } else if (reduced) {
        pos.len = target
        pos.v = 0
        pos.prevV = 0
        pos.wA = 0
        pos.wV = 0
      } else {
        pos.v += (target - pos.len) * FOLLOW_OMEGA * FOLLOW_OMEGA * dt
        pos.v *= Math.exp(-FOLLOW_DAMP * dt)
        pos.len += pos.v * dt
        // 灌到头 / 放到底：贴边的液面不留余速（否则一直在管口外荡）
        if (pos.len <= 0 || pos.len >= cssW) {
          pos.len = clamp(pos.len, 0, cssW)
          pos.v = 0
        }
        // 弯月面晃荡：受液面加速度驱动（限幅，别被一次大跳甩飞）
        const accel = clamp((pos.v - pos.prevV) / Math.max(dt, 0.001), -2500, 2500)
        pos.prevV = pos.v
        pos.wV += (-SLOSH_OMEGA * SLOSH_OMEGA * pos.wA - 2 * SLOSH_ZETA * SLOSH_OMEGA * pos.wV - accel * SLOSH_GAIN) * dt
        pos.wA = clamp(pos.wA + pos.wV * dt, -SLOSH_MAX, SLOSH_MAX)
      }

      // 画布像素尺寸 + 每行的管截面量（尺寸变了才重建）
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(cssW * dpr))
      const h = Math.max(1, Math.round(cssH * dpr))
      if (canvas.width !== w || canvas.height !== h || !image) {
        canvas.width = w
        canvas.height = h
        image = ctx.createImageData(w, h)
        rows = Array.from({ length: h }, (_, py) => {
          const yn = ((py + 0.5) / h) * 2 - 1
          return {
            yn,
            soft: sstep(1, 0.86, Math.abs(yn)),
            wallHi: Math.exp(-((Math.abs(yn) - 0.9) ** 2) / 0.02),
            shade: 0.38 * Math.exp(-((yn + 0.84) ** 2) / 0.05),
            inner: 0.18 * sstep(-0.1, -0.6, yn) * (1 - sstep(-0.6, -0.95, yn)),
            bevel: 0.9 - look.bevelDark * sstep(0, 0.9, yn) + look.bevelSpec * Math.exp(-((yn + 0.5) ** 2) / 0.02)
          }
        })
      }
      if (!image) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      const data = image.data
      const t = reduced ? 0 : (now - start) / 1000
      const radius = cssH / 2
      // 水银前端（左端 = 管口，不另做淡出）
      const lead = clamp(pos.len - 0.6 * pos.wA, 0, cssW)
      // 主光窗：固定在管上，水银灌过来时整段提亮
      const lightX = cssW * 0.3
      const lightSigma = Math.max(6, cssW * 0.05)
      const mood = moodRef.current
      const tintK = MOODS[mood]
      const tint = tintK > 0 ? tintAlert : null

      for (let px = 0; px < w; px++) {
        const x = (px + 0.5) / dpr
        const edge = Math.min(x + 1.2, lead - x)
        const inBlob = lead > 0 && x <= lead
        const u = lead > 0.5 ? x / lead : 0
        const shadeMod = 0.72 + 0.28 * noise(x * 0.14, 0.35)
        // 两端圆头：管与水银都裁在圆头内
        const capped = x < radius || x > cssW - radius
        const capDrop = x < radius ? radius - x : x - (cssW - radius)
        let pBase = 0
        if (inBlob) {
          // 液面长波涌动 + 涟漪 + 前端弯月面高光 + 主光窗
          const dl = x - lightX
          pBase = look.base + 0.24 * Math.sin(u * 5 - t * 0.9) + 0.12 * Math.sin(u * 16 - t * 2.2) + 0.5 * Math.exp(-(edge * edge) / 5) + look.window * Math.exp(-(dl * dl) / (2 * lightSigma * lightSigma))
        }
        for (let py = 0; py < h; py++) {
          const row = rows[py]
          const cap = capped ? sstep(-0.4, 0.6, radius - Math.hypot(row.yn * radius, capDrop)) : 1
          const soft = row.soft * cap
          const i = (py * w + px) * 4
          if (soft <= 0) {
            data[i + 3] = 0
            continue
          }
          const shade = row.shade * shadeMod * look.shadow
          if (!inBlob) {
            // 空管段：玻璃管体——壁缘高光描边 + 极淡管体（空管也有物件的形）
            const glass = mix(mix(lo, silver, Math.min(1, 0.2 + 0.6 * row.wallHi)), lo, shade * 0.85)
            data[i] = glass[0]
            data[i + 1] = glass[1]
            data[i + 2] = glass[2]
            data[i + 3] = Math.round(255 * (0.22 + 0.4 * Math.min(1, row.wallHi)) * soft * TUBE_ALPHA)
            continue
          }
          // 水银：表面反光（大尺度噪声）+ 管面倒角 + 内阴影投在银面上 + 玻璃壁柔亮线
          const surface = 0.22 * (noise(u * 7 + t * 0.12, row.yn * 1.6) * 2 - 1)
          const p = clamp((pBase + surface) * row.bevel * (1 - shade) + 0.24 * row.wallHi, 0, 1) * MERCURY_DIM
          let col = mix(lo, mid, sstep(look.mid[0], look.mid[1], p))
          col = mix(col, silver, sstep(look.silver[0], look.silver[1], p))
          col = mix(col, hi, sstep(look.hi[0], look.hi[1], p))
          // 内缘玻璃反弹的环境色（低量）
          col = mix(col, accent, row.inner)
          // 警示染色：暗部多掺、亮部少掺——金属的反光留着
          if (tint) col = mix(col, tint, tintK * (0.9 - 0.7 * p))
          data[i] = col[0]
          data[i + 1] = col[1]
          data[i + 2] = col[2]
          data[i + 3] = Math.round(255 * sstep(0, 1.2, edge) * soft * MERCURY_ALPHA)
        }
      }
      ctx.putImageData(image, 0, 0)

      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
    }

    if (!document.hidden) raf = requestAnimationFrame(draw)
    const onVisible = (): void => {
      if (!raf && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    const observer = new ResizeObserver(onVisible)
    observer.observe(canvas)

    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tone, tokensRev, HOT_BUILD])

  return <canvas ref={canvasRef} className={className ? `liquid-fill ${className}` : 'liquid-fill'} aria-hidden="true" />
}
