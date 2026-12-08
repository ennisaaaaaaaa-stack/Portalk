import { useEffect, useRef } from 'react'
import { ambientFrozen } from '../../design-system/ambient'
import { publishSceneFrame, readSceneFrame, type SceneRect } from '../../design-system/backdropScene'

/** 构建标记（同 RefractionGlass 的 HOT_BUILD）：模块每次（热）求值都是一个全新的字符串，放进绘制 effect 的依赖——
 *  Fast Refresh 只重渲染、不重跑依赖没变的 effect，没它热更新后跑着的还是上一版闭包 */
const HOT_BUILD = `MeteorBackdrop build ${Math.random().toString(36).slice(2)}`

/** 玻璃纹理副本的分辨率：CSS px × 此倍率（封顶 TEXTURE_MAX_W 宽）。约定 1 纹素 = 1 CSS px——玻璃的位移 / 色散按纹素算，
 *  场景下 token 的数值就是 CSS px（tokens.css 的场景段单独定，图片主题那套约 2 纹素 / CSS px，数值不能互抄）。
 *  不直接拿显示画布（2× 设备像素）当纹理是为了上传量 */
const TEXTURE_SCALE = 1
const TEXTURE_MAX_W = 1920

/** 一颗流星（头部的位置 / 速度都是视口 CSS px） */
interface Meteor {
  x: number
  y: number
  vx: number
  vy: number
  /** 尾迹长度 / 核心宽度 / 头部光晕半径 */
  len: number
  width: number
  glow: number
  age: number
  life: number
}

/** 节奏（2026-12-04 用户「极简、视觉友好、高级、适合日常」；首版平均 1.5 秒一颗看过：「流星少一点点
 *  （当然也不适合太多密密麻麻）」）：稀、慢、不惊不乍——平均 2.4 秒一颗、同时最多 2 颗、240～460 px/s、
 *  与水平成 22°～30° 自右上向左下；约五颗里有一颗大颗（更长更亮） */
const SPAWN_MEAN = 2.4
const MAX_ALIVE = 2
const SPEED: [number, number] = [240, 460]
const LENGTH: [number, number] = [120, 300]
/** 大颗流星的出现概率与放大倍率（尾长 / 核宽 / 光晕） */
const BIG_CHANCE = 0.22
const BIG = { len: 1.5, width: 1.3, glow: 1.25 } as const
const ANGLE: [number, number] = [(22 * Math.PI) / 180, (30 * Math.PI) / 180]

const between = (range: [number, number]): number => range[0] + Math.random() * (range[1] - range[0])
const smoothstep = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
/** 一生内的亮度包络：前 15% 渐亮、70% 之后渐隐——没有凭空出现 / 凭空消失 */
const envelope = (t: number): number => smoothstep(0, 0.15, t) * (1 - smoothstep(0.7, 1, t))

/**
 * 流星场景背景（2026-12-04 用户「要不试试做一个完全黑底 然后玻璃底下有流星一样粒子效果的动态背景？就是简单干净的那种」）：
 * 纯黑底 + 稀疏的流星，Canvas2D 逐帧重画（每帧先擦后画，不靠残影累积——残影会拖出脏糊）。
 * 玻璃底下要有流星，折射玻璃就得拿这块画布当纹理：每画完一帧把纹理副本连同「这一版改动过的区域」发布出去
 * （design-system/backdropScene），RefractionGlass / RefractionOverlay 按区域增量重传、重画。
 * 两块画布都只动改动过的区域（擦旧位置 + 画新位置那几个矩形），每帧的开销跟流星占的面积走，不跟窗口面积走。
 * 帧约定同 ParticleOrb / LiquidBar：reduced-motion = 只画一张静帧；页面隐藏停帧；环境总闸（设置浮窗）= 跳过作画但保持排帧。
 */
export function MeteorBackdrop(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d', { alpha: false })
    const texture = document.createElement('canvas')
    const tctx = texture.getContext('2d', { alpha: false })
    if (!ctx || !tctx) return undefined
    const session = Math.random().toString(36).slice(2)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cssW = 1
    let cssH = 1
    let dpr = 1
    /** 纹理副本的像素 / CSS px */
    let texScale = TEXTURE_SCALE
    let meteors: Meteor[] = []
    let spawnIn = 0.3 // 头一颗别让人等
    let rev = 0
    let raf = 0
    let last = performance.now()
    let disposed = false

    /** 画布铺满视口；场景坐标 = 视口 CSS px（玻璃的矩形也是这个坐标系） */
    const fit = (): void => {
      const box = canvas.getBoundingClientRect()
      cssW = Math.max(1, canvas.clientWidth || box.width)
      cssH = Math.max(1, canvas.clientHeight || box.height)
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(cssW * dpr))
      canvas.height = Math.max(1, Math.round(cssH * dpr))
      texScale = Math.min(TEXTURE_SCALE, TEXTURE_MAX_W / cssW)
      texture.width = Math.max(1, Math.round(cssW * texScale))
      texture.height = Math.max(1, Math.round(cssH * texScale))
      ctx.setTransform(dpr, 0, 0, dpr, -box.left * dpr, -box.top * dpr)
    }

    /** 一颗流星连尾带光晕的包围盒（改动区域用） */
    const boxOf = (m: Meteor): SceneRect => {
      const speed = Math.hypot(m.vx, m.vy)
      const pad = m.glow + 30
      const tailX = m.x - (m.vx / speed) * m.len
      const tailY = m.y - (m.vy / speed) * m.len
      return {
        left: Math.min(m.x, tailX) - pad,
        top: Math.min(m.y, tailY) - pad,
        right: Math.max(m.x, tailX) + pad,
        bottom: Math.max(m.y, tailY) + pad
      }
    }

    /** 只重画改动过的区域：先在这些矩形里铺回黑底（擦掉旧位置），再把活着的流星画一遍——
     *  裁在改动区域的并集里画：没擦到的地方不会二次叠加（lighter 是加法，画两遍亮一倍） */
    const paint = (dirty: SceneRect[]): void => {
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#000'
      ctx.beginPath()
      for (const rect of dirty) ctx.rect(rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
      ctx.fill()
      ctx.save()
      ctx.clip()
      ctx.globalCompositeOperation = 'lighter'
      for (const m of meteors) {
        const a = envelope(m.age / m.life)
        if (a <= 0.002) continue
        const speed = Math.hypot(m.vx, m.vy)
        const ux = m.vx / speed
        const uy = m.vy / speed
        const tailX = m.x - ux * m.len
        const tailY = m.y - uy * m.len
        const nx = -uy
        const ny = ux
        // 尾迹 = 从头到尾收细的楔形，沿轴向渐隐。画两遍：宽而淡的光晕 + 细而亮的核心——
        // 玻璃的雾会把细线摊开、摊暗，光晕在玻璃底下才留得住亮度
        const streak = (halfWidth: number, stops: [number, string][]) => {
          const gradient = ctx.createLinearGradient(m.x, m.y, tailX, tailY)
          for (const [offset, color] of stops) gradient.addColorStop(offset, color)
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.moveTo(m.x + nx * halfWidth, m.y + ny * halfWidth)
          ctx.lineTo(tailX, tailY)
          ctx.lineTo(m.x - nx * halfWidth, m.y - ny * halfWidth)
          ctx.closePath()
          ctx.fill()
        }
        streak(m.width * 3.4, [
          [0, `rgba(150 185 255 / ${0.16 * a})`],
          [0.4, `rgba(130 170 255 / ${0.07 * a})`],
          [1, 'rgba(120 160 255 / 0)']
        ])
        streak(m.width * 0.5, [
          [0, `rgba(255 255 255 / ${0.95 * a})`],
          [0.28, `rgba(216 230 255 / ${0.5 * a})`],
          [1, 'rgba(190 212 255 / 0)']
        ])
        const halo = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.glow)
        halo.addColorStop(0, `rgba(255 255 255 / ${0.85 * a})`)
        halo.addColorStop(0.3, `rgba(205 224 255 / ${0.26 * a})`)
        halo.addColorStop(1, 'rgba(170 200 255 / 0)')
        ctx.fillStyle = halo
        ctx.beginPath()
        ctx.arc(m.x, m.y, m.glow, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
      ctx.globalCompositeOperation = 'source-over'
    }

    /** 把改动区域同步进纹理副本（逐块搬，不整幅重画）。矩形取整到 CSS px：缩放搬运的源 / 目标都落在整数像素上，不留接缝 */
    const publish = (dirty: SceneRect[]): void => {
      for (const rect of dirty) {
        const left = Math.floor(Math.max(0, rect.left))
        const top = Math.floor(Math.max(0, rect.top))
        const right = Math.ceil(Math.min(cssW, rect.right))
        const bottom = Math.ceil(Math.min(cssH, rect.bottom))
        if (right <= left || bottom <= top) continue
        tctx.drawImage(
          canvas,
          left * dpr,
          top * dpr,
          (right - left) * dpr,
          (bottom - top) * dpr,
          left * texScale,
          top * texScale,
          (right - left) * texScale,
          (bottom - top) * texScale
        )
      }
      rev++
      publishSceneFrame({ canvas: texture, key: `scene:${session}:${rev}`, dirty })
    }

    const whole = (): SceneRect[] => [{ left: 0, top: 0, right: cssW, bottom: cssH }]

    const spawn = (): Meteor => {
      const angle = between(ANGLE)
      const speed = between(SPEED)
      const big = Math.random() < BIG_CHANCE
      return {
        // 出生在画面偏右上的范围里，一路划向左下
        x: between([cssW * 0.2, cssW * 1.15]),
        y: between([-cssH * 0.05, cssH * 0.7]),
        vx: Math.cos(angle) * -speed,
        vy: Math.sin(angle) * speed,
        len: between(LENGTH) * (big ? BIG.len : 1),
        width: between([1.8, 2.8]) * (big ? BIG.width : 1),
        glow: between([10, 16]) * (big ? BIG.glow : 1),
        age: 0,
        life: between([560, 1150]) / speed
      }
    }

    const step = (now: number) => {
      raf = 0
      if (disposed || document.hidden) return
      raf = requestAnimationFrame(step)
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复，循环不死）
      if (ambientFrozen()) {
        last = now
        return
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      spawnIn -= dt
      if (spawnIn <= 0) {
        if (meteors.length < MAX_ALIVE) meteors.push(spawn())
        spawnIn = -Math.log(1 - Math.random()) * SPAWN_MEAN
      }
      const dirty: SceneRect[] = []
      const alive: Meteor[] = []
      for (const m of meteors) {
        // 走之前 / 走之后各记一次：擦掉的旧位置和画上的新位置都要算进改动区域
        dirty.push(boxOf(m))
        m.age += dt
        m.x += m.vx * dt
        m.y += m.vy * dt
        dirty.push(boxOf(m))
        if (m.age < m.life) alive.push(m)
      }
      meteors = alive
      if (!dirty.length) return // 没有流星在动：不重画、不涨版本（玻璃跟着歇着）
      paint(dirty)
      publish(dirty)
    }

    const wake = (): void => {
      // 减少动效 = 只留一张静帧，不排帧（ResizeObserver 的首次回调也会走到这里，没这道闸循环就被它带起来）
      if (reduced) return
      if (raf === 0 && !disposed && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(step)
      }
    }

    /** 开发期调参口（QA 经 CDP 调）：按给定参数放一颗流星，没给的字段随机；生产构建里没有 */
    const debugSpawn = (patch: Partial<Meteor>): void => {
      meteors.push({ ...spawn(), ...patch })
      wake()
    }
    if (import.meta.env.DEV) {
      const debug = window as unknown as { __meteorSpawn?: (patch: Partial<Meteor>) => void; __meteorState?: () => string }
      debug.__meteorSpawn = debugSpawn
      debug.__meteorState = () =>
        JSON.stringify({
          rev,
          alive: meteors.length,
          // 最新放进去的那颗的头（视口 CSS px）
          head: meteors.length ? [Math.round(meteors[meteors.length - 1].x), Math.round(meteors[meteors.length - 1].y)] : null,
          published: readSceneFrame()?.key ?? null
        })
    }

    /** 整屏重画 + 全量发布（挂上 / 换尺寸） */
    const repaint = (): void => {
      paint(whole())
      publish(whole())
    }

    fit()
    if (reduced) {
      // 系统要求减少动效：一张静帧——两颗定住的流星，不排帧
      meteors = [
        { x: cssW * 0.78, y: cssH * 0.2, vx: -Math.cos(ANGLE[0]) * 300, vy: Math.sin(ANGLE[0]) * 300, len: 190, width: 2, glow: 12, age: 0.4, life: 1 },
        { x: cssW * 0.46, y: cssH * 0.42, vx: -Math.cos(ANGLE[1]) * 300, vy: Math.sin(ANGLE[1]) * 300, len: 130, width: 1.6, glow: 9, age: 0.4, life: 1 }
      ]
      repaint()
    } else {
      repaint()
      wake()
    }
    const ro = new ResizeObserver(() => {
      fit()
      repaint()
      wake()
    })
    ro.observe(canvas)
    document.addEventListener('visibilitychange', wake)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', wake)
      if (import.meta.env.DEV) {
        const debug = window as unknown as { __meteorSpawn?: unknown; __meteorState?: unknown }
        delete debug.__meteorSpawn
        delete debug.__meteorState
      }
      // 只摘自己发布的那一帧（换主题时新场景 / 新图片可能已经接手）
      if (readSceneFrame()?.key.startsWith(`scene:${session}:`)) publishSceneFrame(null)
    }
  }, [HOT_BUILD])

  return <canvas ref={canvasRef} className="scene-backdrop" aria-hidden="true" />
}
