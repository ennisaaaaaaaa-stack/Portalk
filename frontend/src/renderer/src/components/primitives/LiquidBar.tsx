import { useEffect, useRef, useState, type RefObject } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'
import { ambientFrozen } from '../../design-system/ambient'
import { makeValueNoise } from './valueNoise'

/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进绘制 effect 的依赖。
 *  React 的 Fast Refresh 只重渲染、不重跑依赖没变的 effect（react-dom 19.3 只给 class 组件标重挂载）——
 *  没有它，文件热更新后页面上挂着的组件函数已经是新的，跑着的绘制循环还是上一版闭包（2026-11-28 实测，
 * 不用 Symbol：React 开发版比较依赖时会把依赖数组拼成字符串（长度变化的警告分支），Symbol 一拼就抛异常、
 * 整棵树被卸载（2026-11-29 真窗白屏实锤）
 * 换成新组件函数的那一刻标记就变，effect 当即用新闭包重跑；生产构建里无感 */
const HOT_BUILD = `LiquidBar build r24a ${Math.random().toString(36).slice(2)}`

interface LiquidBarProps {
  /** 被接管的滚动区：原生滚动条只留 gutter（轨道 / 滑块全透明、宽度 = 管宽），液柱画在 gutter 上 */
  trackRef: RefObject<HTMLElement | null>
  /** 液柱贴滚动区的哪一缘 = 原生滚动条所在的一侧 */
  side?: 'left' | 'right'
  /** 亮档：对话主体的液柱比栏级的更亮（2026-11-30 用户「要比现在的左栏滚动条更亮一点颜色」）——
   *  底色抬亮、高光提前、内阴影收浅，读作刚注入的一管新汞 */
  tone?: 'default' | 'bright'
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/* 铬色端点（token 读取）：与 LiquidRing 同一套——同一片水银 */
const MERCURY_TOKENS = ['--orbit-chrome-lo', '--orbit-chrome-mid', '--orbit-chrome-silver', '--orbit-chrome-hi', '--orbit-accent'] as const

/** 液柱跟随：略欠阻尼的弹簧——滚动时滑过去、带一点过冲再荡回（比内容晚约 0.15s 追上） */
const FOLLOW_OMEGA = 9.5
const FOLLOW_DAMP = 10
/** 弯月面晃荡（slosh）：液柱加减速时两头一前一后地荡，松手后自由衰减几个来回 */
const SLOSH_OMEGA = 11
const SLOSH_ZETA = 0.16
const SLOSH_GAIN = 0.12
const SLOSH_MAX = 5
/** 收着点（2026-11-28 用户：CSS 仿的静态铬柱「太抢眼」）；首版 0.86 / 0.7 / 0.82 读作偏闷的银，
 *  用户「水银可以更亮一些」→ 0.96 / 0.8 / 0.98：汞是亮的，暗部只留窄反射谷 */
const MERCURY_ALPHA = 0.96
const TUBE_ALPHA = 0.8
const MERCURY_DIM = 0.98
/** 两档观感：base 液面基础反光 / window 主光窗强度 / shadow 内壁阴影倍率 / bevelDark 管面倒角暗侧收暗量 /
 *  bevelSpec 镜面高光条强度 / mid·silver·hi 铬面映射的三段阈值。
 *  亮档（三十轮用户「金属的对比感是不是可以更强一点」）：暗侧收得更狠、镜面条更亮、内壁阴影反而加重——
 *  对比来自截面上的亮条 ↔ 暗侧，不是整体提亮（首版亮档把阴影收浅，读成一根发白的管子） */
const TONES = {
  default: { base: 0.6, window: 0.34, shadow: 1, bevelDark: 0.42, bevelSpec: 0.34, mid: [0.3, 0.72], silver: [0.72, 0.92], hi: [0.95, 1.0] },
  bright: { base: 0.74, window: 0.42, shadow: 1.15, bevelDark: 0.66, bevelSpec: 0.52, mid: [0.34, 0.74], silver: [0.7, 0.9], hi: [0.9, 1.0] }
} as const
/** 液柱最短长度（css px）：再短就没法抓 */
const MIN_LEN = 18

/**
 * 液态水银柱滚动条（2026-11-28 用户「做像骑缝章外环一样的动态填充」）：接管一个滚动区的滚动条。
 * 原生滚动条只留 gutter（全透明、宽度 = 管宽），画布铺在 gutter 上逐像素画（Canvas2D；透明窗下 WebGL 不稳）：
 * 玻璃管（壁线 + 近透明管体 + 两端圆头）+ 管里的一段水银。
 * 水银 = 滚动视窗在内容里的那一段：长度随占比、位置随滚动——滚动时液柱带一点惯性滑过去（弹簧跟随），
 * 加减速时两头弯月面一前一后地晃荡（slosh），停下后自由衰减；静止时只剩液面的长波与表面反光在慢慢走。
 * 主光窗固定在管上，液柱滑过时整段提亮。铬色映射 / 噪声与 LiquidRing 同一套。
 * 交互：点住液柱拖动 = 拖滚动条；点空管 = 液柱滑到那里；指针在管上滚轮 = 滚动区照常滚动。
 * 帧约定与 LiquidRing / ParticleOrb 相同：reduced-motion / 页面隐藏时停帧；
 * 环境总闸（设置浮窗）= 跳过作画但保持排帧（杀循环会定格，关闸后无人叫醒）。
 */
export function LiquidBar({ trackRef, side = 'right', tone = 'default' }: LiquidBarProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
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
    const track = trackRef.current
    if (!canvas || !track) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const palette = MERCURY_TOKENS.map((token) =>
      readToken(token, '128 128 128')
        .split(' ')
        .map(Number)
    )
    const [lo, mid, silver, hi, accent] = palette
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
    // 重建后的第一帧必须出图，不受环境闸拦（同 LiquidLogo）：token 变了（换主题 / 拖旋钮）effect 重跑、重读了铬色，
    // 冻结期间（设置浮窗开着）若直接跳过作画，液柱会停在旧主题的铬色直到关掉设置
    // （2026-12-06，和气泡玻璃残影同一类毛病）
    let mustPaint = true
    // 液柱状态（css px，沿管方向）：c 中心 / hL 半长 / v 弹簧速度；wA 弯月面晃荡位移（上端 +wA，下端 −0.6·wA）
    const pos = { c: 0, hL: 0, v: 0, prevV: 0, wA: 0, wV: 0, ready: false }
    let image: ImageData | null = null
    // 每一列（设备像素）的管截面量：xn 归一化横位 / soft 管体隶属度 / wallHi 壁线高光 / shade 内壁阴影 / inner 内缘环境色 / bevel 倒角
    let columns: { xn: number; soft: number; wallHi: number; shade: number; inner: number; bevel: number }[] = []
    const shown = { top: '', left: '', width: '', height: '', visibility: '' }
    let cssW = 0
    let cssH = 0
    let maxScroll = 0
    let drag: { offset: number } | null = null

    const setStyle = (name: keyof typeof shown, value: string): void => {
      if (shown[name] === value) return
      shown[name] = value
      canvas.style[name] = value
    }
    const requestDraw = (): void => {
      if (!raf && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    // 液柱中心 → 滚动区 scrollTop
    const scrollTopFor = (center: number): number => {
      const len = pos.hL * 2
      return ((center - len / 2) / Math.max(1, cssH - len)) * maxScroll
    }
    const yOf = (event: PointerEvent): number => event.clientY - canvas.getBoundingClientRect().top
    const scrollTo = (center: number): void => {
      const len = pos.hL * 2
      track.scrollTop = scrollTopFor(clamp(center, len / 2, cssH - len / 2))
    }

    const onDown = (event: PointerEvent): void => {
      event.preventDefault()
      if (!pos.ready) return
      const y = yOf(event)
      if (Math.abs(y - pos.c) > pos.hL) scrollTo(y) // 点空管：液柱滑到那里，接着拖也跟手
      drag = { offset: y - pos.c }
      canvas.setPointerCapture(event.pointerId)
    }
    const onMove = (event: PointerEvent): void => {
      if (!drag || !pos.ready) return
      scrollTo(yOf(event) - drag.offset)
    }
    const onUp = (event: PointerEvent): void => {
      drag = null
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    }
    // 画布盖在 gutter 上，滚轮事件的目标是画布——不转发的话滚动链会跳到别的滚动区
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      track.scrollTop += event.deltaY
    }
    const onScroll = (): void => requestDraw()
    const onVisible = (): void => requestDraw()
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    track.addEventListener('scroll', onScroll)
    document.addEventListener('visibilitychange', onVisible)
    const observer = new ResizeObserver(requestDraw)
    observer.observe(track)

    // 用箭头函数而不是函数声明：函数声明会提升，TS 不认上面早退守卫对 canvas / track 的收窄
    const draw = (now: number): void => {
      raf = 0
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复作画，循环不死）；
      // 例外是重建后的第一帧（mustPaint）：只出图（首帧本来就直接落位，不走弹簧），不然冻结期间液柱是旧主题的铬色
      const frozen = ambientFrozen()
      if (frozen && !mustPaint) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      mustPaint = false

      // 几何：画布与滚动区同在一个定位祖先下，把画布贴到滚动区的 gutter 上。
      // 用 getBoundingClientRect（带小数）：offsetTop / offsetLeft 取整，5px 宽的管差半像素边缘就糊
      // 画布自己的宽也用矩形量：offsetWidth 取整（右栏细管 2.52 → 3），定位会留半像素的缝
      cssW = canvas.getBoundingClientRect().width
      cssH = track.clientHeight
      const base = canvas.offsetParent ?? track
      const baseRect = base.getBoundingClientRect()
      const trackRect = track.getBoundingClientRect()
      const originX = baseRect.left + base.clientLeft
      const originY = baseRect.top + base.clientTop
      const top = trackRect.top - originY
      const left = side === 'right' ? trackRect.right - originX - cssW : trackRect.left - originX
      maxScroll = track.scrollHeight - track.clientHeight
      if (maxScroll < 2 || cssW < 2 || cssH < 12) {
        // 内容放得下 = 没有滚动条这回事，整根管都不画
        pos.ready = false
        setStyle('visibility', 'hidden')
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      setStyle('visibility', 'visible')
      setStyle('top', `${top}px`)
      setStyle('height', `${cssH}px`)
      setStyle('left', `${left}px`)

      // 液柱目标：长度 = 视窗占比，中心 = 滚动比例
      const len = Math.min(cssH, Math.max(MIN_LEN, (cssH * track.clientHeight) / track.scrollHeight))
      const target = (track.scrollTop / maxScroll) * (cssH - len) + len / 2
      if (!pos.ready) {
        pos.c = target
        pos.hL = len / 2
        pos.ready = true
      } else if (reduced) {
        pos.c = target
        pos.hL = len / 2
        pos.v = 0
        pos.prevV = 0
        pos.wA = 0
        pos.wV = 0
      } else {
        pos.v += (target - pos.c) * FOLLOW_OMEGA * FOLLOW_OMEGA * dt
        pos.v *= Math.exp(-FOLLOW_DAMP * dt)
        pos.c += pos.v * dt
        pos.hL += (len / 2 - pos.hL) * Math.min(1, dt * 14)
        // 弯月面晃荡：受液柱加速度驱动（限幅，别被一次急滚甩飞）
        const accel = clamp((pos.v - pos.prevV) / Math.max(dt, 0.001), -2500, 2500)
        pos.prevV = pos.v
        pos.wV += (-SLOSH_OMEGA * SLOSH_OMEGA * pos.wA - 2 * SLOSH_ZETA * SLOSH_OMEGA * pos.wV - accel * SLOSH_GAIN) * dt
        pos.wA = clamp(pos.wA + pos.wV * dt, -SLOSH_MAX, SLOSH_MAX)
      }
      pos.c = clamp(pos.c, pos.hL, cssH - pos.hL)

      // 画布像素尺寸 + 每列的管截面量（尺寸变了才重建）
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(cssW * dpr))
      const h = Math.max(1, Math.round(cssH * dpr))
      if (canvas.width !== w || canvas.height !== h || !image) {
        canvas.width = w
        canvas.height = h
        image = ctx.createImageData(w, h)
        columns = Array.from({ length: w }, (_, px) => {
          const xn = ((px + 0.5) / w) * 2 - 1
          return {
            xn,
            soft: sstep(1, 0.86, Math.abs(xn)),
            wallHi: Math.exp(-((Math.abs(xn) - 0.9) ** 2) / 0.02),
            shade: 0.38 * Math.exp(-((xn + 0.84) ** 2) / 0.05),
            inner: 0.18 * sstep(-0.1, -0.6, xn) * (1 - sstep(-0.6, -0.95, xn)),
            // 管面倒角：右半带收暗（圆柱感）+ 偏左一根镜面高光条——首版只收暗三成，读作磨砂银太平
            bevel: 0.9 - look.bevelDark * sstep(0, 0.9, xn) + look.bevelSpec * Math.exp(-((xn + 0.5) ** 2) / 0.02)
          }
        })
      }
      if (!image) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      const data = image.data
      const t = reduced ? 0 : (now - start) / 1000
      const radius = cssW / 2
      const topEdge = clamp(pos.c - pos.hL + pos.wA, 0, cssH)
      const botEdge = clamp(pos.c + pos.hL - pos.wA * 0.6, 0, cssH)
      // 主光窗：固定在管上，液柱滑过时整段提亮
      const lightY = cssH * 0.3
      const lightSigma = Math.max(6, cssH * 0.05)
      for (let py = 0; py < h; py++) {
        const y = (py + 0.5) / dpr
        const shadeMod = 0.72 + 0.28 * noise(y * 0.14, 0.35)
        const edge = Math.min(y - topEdge, botEdge - y)
        const inBlob = edge >= 0
        const u = pos.hL > 0.5 ? (y - pos.c) / pos.hL : 0
        // 两端圆头：管与水银都裁在圆头内
        const capped = y < radius || y > cssH - radius
        const capDrop = y < radius ? radius - y : y - (cssH - radius)
        let pBase = 0
        if (inBlob) {
          // 液面长波涌动 + 涟漪 + 两端弯月面高光
          pBase = look.base + 0.24 * Math.sin(u * 5 - t * 0.9) + 0.12 * Math.sin(u * 16 - t * 2.2) + 0.5 * Math.exp(-(edge * edge) / 5)
          const dl = y - lightY
          pBase += look.window * Math.exp(-(dl * dl) / (2 * lightSigma * lightSigma))
        }
        for (let px = 0; px < w; px++) {
          const column = columns[px]
          const cap = capped ? sstep(-0.4, 0.6, radius - Math.hypot(column.xn * radius, capDrop)) : 1
          const soft = column.soft * cap
          const i = (py * w + px) * 4
          if (soft <= 0) {
            data[i + 3] = 0
            continue
          }
          const shade = column.shade * shadeMod * look.shadow
          if (!inBlob) {
            // 空管段：玻璃管体——壁缘高光描边 + 极淡管体（空管也有物件的形）
            const glass = mix(mix(lo, silver, Math.min(1, 0.2 + 0.6 * column.wallHi)), lo, shade * 0.85)
            data[i] = glass[0]
            data[i + 1] = glass[1]
            data[i + 2] = glass[2]
            data[i + 3] = Math.round(255 * (0.22 + 0.4 * Math.min(1, column.wallHi)) * soft * TUBE_ALPHA)
            continue
          }
          // 水银：表面反光（大尺度噪声）+ 管面倒角 + 内阴影投在银面上 + 玻璃壁柔亮线（玻璃管在前）
          const surface = 0.22 * (noise(u * 7 + t * 0.12, column.xn * 1.6) * 2 - 1)
          const p = clamp((pBase + surface) * column.bevel * (1 - shade) + 0.24 * column.wallHi, 0, 1) * MERCURY_DIM
          // 水银映射：银白主体（汞是亮的），暗部只做窄反射谷不进黑
          let col = mix(lo, mid, sstep(look.mid[0], look.mid[1], p))
          col = mix(col, silver, sstep(look.silver[0], look.silver[1], p))
          col = mix(col, hi, sstep(look.hi[0], look.hi[1], p))
          // 内缘玻璃反弹的环境色（低量）
          col = mix(col, accent, column.inner)
          data[i] = col[0]
          data[i + 1] = col[1]
          data[i + 2] = col[2]
          data[i + 3] = Math.round(255 * sstep(0, 1.2, edge) * soft * MERCURY_ALPHA)
        }
      }
      ctx.putImageData(image, 0, 0)

      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
    }

    requestDraw()

    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      observer.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('wheel', onWheel)
      track.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [trackRef, side, tone, tokensRev, HOT_BUILD])

  return <canvas ref={canvasRef} className="liquid-bar" aria-hidden="true" />
}
