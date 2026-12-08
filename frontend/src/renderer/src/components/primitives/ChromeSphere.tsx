import { useEffect, useRef } from 'react'
import { ambientFrozen } from '../../design-system/ambient'

interface ChromeSphereProps {
  /** 直径 px */
  size: number
  /** 液态流速；0 为静止（渲染单帧） */
  flow?: number
  className?: string
}

const PALETTE: [number, number, number][] = [
  [8, 12, 16],
  [46, 58, 70],
  [125, 142, 160],
  [205, 218, 232],
  [246, 250, 255],
  [125, 142, 160],
  [40, 50, 60],
  [14, 19, 24]
]

function sampleEnv(v: number): [number, number, number] {
  const t = ((v % 1) + 1) % 1
  const scaled = t * PALETTE.length
  const i = Math.floor(scaled)
  const f = scaled - i
  const a = PALETTE[i % PALETTE.length]
  const b = PALETTE[(i + 1) % PALETTE.length]
  const s = f * f * (3 - 2 * f)
  return [
    a[0] + (b[0] - a[0]) * s,
    a[1] + (b[1] - a[1]) * s,
    a[2] + (b[2] - a[2]) * s
  ]
}

/**
 * 液态铬球：逐像素球面法线 + 环境条带映射（reactbits LiquidChrome 思路的零依赖实现）。
 * 用于眼睑瞳孔等高反光小面积元素；prefers-reduced-motion 时渲染单帧。
 */
export function ChromeSphere({ size, flow = 1, className }: ChromeSphereProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const px = size * dpr
    canvas.width = px
    canvas.height = px
    const image = ctx.createImageData(px, px)
    const data = image.data
    const center = px / 2
    const radius = px / 2 - dpr

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = performance.now()
    let drift = 0

    const render = () => {
      let idx = 0
      for (let y = 0; y < px; y += 1) {
        const dy = (y - center) / radius
        for (let x = 0; x < px; x += 1) {
          const dx = (x - center) / radius
          const r2 = dx * dx + dy * dy
          if (r2 > 1) {
            data[idx + 3] = 0
            idx += 4
            continue
          }
          const nz = Math.sqrt(1 - r2)
          // 弯折环境坐标：条带沿球面流动，轻微横向揉动=液态感
          const band = dy * 1.9 + Math.sin(dx * 2.4 + drift * 1.3) * 0.22 + drift * 0.55
          let [r, g, b] = sampleEnv(band * 0.5 + 0.5)
          // 地平线高光带（环境上半的强反射）
          const horizon = Math.exp(-Math.pow(dy + nz * 0.35 - 0.32, 2) * 9)
          r += horizon * 70
          g += horizon * 74
          b += horizon * 80
          // 菲涅尔边缘：暗圈 + 极细亮沿
          const rim = r2
          const edge = 1 - rim
          r *= 0.72 + edge * 0.28
          g *= 0.72 + edge * 0.28
          b *= 0.72 + edge * 0.28
          if (rim > 0.94) {
            const rimLight = (rim - 0.94) / 0.06
            r += rimLight * 90
            g += rimLight * 96
            b += rimLight * 104
          }
          data[idx] = Math.min(255, r)
          data[idx + 1] = Math.min(255, g)
          data[idx + 2] = Math.min(255, b)
          data[idx + 3] = 255
          idx += 4
        }
      }
      ctx.putImageData(image, 0, 0)
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      drift += dt * 0.24 * flow
      render()
      if (!document.hidden && !ambientFrozen()) raf = requestAnimationFrame(tick)
    }

    if (reduced || flow === 0) {
      render()
    } else {
      raf = requestAnimationFrame(tick)
    }
    const onVisible = () => {
      if (!document.hidden && !reduced && flow !== 0 && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(tick)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelAnimationFrame(raf)
      raf = 0
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [size, flow])

  return (
    <canvas
      ref={canvasRef}
      className={className ? `chrome-sphere ${className}` : 'chrome-sphere'}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}
