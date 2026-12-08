import { useEffect, useRef, useState } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'

/** 面板圆角半径基数（px × 全局缩放 s），与 App.tsx conversationPanelPath 的 r=18s 同源 */
const PANEL_CORNER_RADIUS = 18
/** 冻结帧种子：唯一"时间项"替代品。静态组件无 RAF，改此值=换一帧液态形貌 */
const FROZEN_SEED = 7.3

type ChromeTriple = [number, number, number]

interface CornerGeometry {
  /** 画布盒宽（css px）= 顶边段 + 圆角弧跨 + 右边段 */
  boxW: number
  boxH: number
  /** 顶边直线段长度 = 面板宽 × 1/4 */
  lTop: number
  /** 右边直线段长度 = 顶边段 × 1.2 */
  lRight: number
  /** 面板右上角圆角半径 */
  radius: number
  /** 最厚处 = 搜索框高 / 5 */
  tMax: number
}

function readChromeTokens(): { hi: ChromeTriple; mid: ChromeTriple; lo: ChromeTriple } {
  const styles = getComputedStyle(document.documentElement)
  const parse = (name: string, fallback: ChromeTriple): ChromeTriple => {
    const raw = styles
      .getPropertyValue(name)
      .trim()
      .split(/\s+/)
      .map(Number)
    return raw.length === 3 && raw.every((n) => Number.isFinite(n)) ? (raw as ChromeTriple) : fallback
  }
  return {
    hi: parse('--orbit-chrome-hi', [246, 250, 255]),
    mid: parse('--orbit-chrome-mid', [168, 184, 200]),
    lo: parse('--orbit-chrome-lo', [26, 34, 42])
  }
}

/**
 * 实测几何：面板宽（宿主父元素）、搜索框高（tMax 基准）、全局缩放。
 * 顶边段 = 面板宽 1/4；右边段 = 顶边段 × 1.2；圆角与 conversationPanelPath 同源。
 */
function measureCorner(host: HTMLElement): CornerGeometry | null {
  const panel = host.parentElement
  if (!panel) return null
  const panelW = panel.getBoundingClientRect().width
  if (!(panelW > 0)) return null
  const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1
  const field = panel.querySelector('.search-field')
  const fieldH = field ? field.getBoundingClientRect().height : 0
  const lTop = panelW / 4
  const radius = PANEL_CORNER_RADIUS * s
  return {
    // 盒宽 = 顶边段 + 圆角横向跨度；盒高 = 圆角纵向跨度 + 右边段
    boxW: lTop + radius,
    boxH: radius + lTop * 1.2,
    lTop,
    lRight: lTop * 1.2,
    radius,
    tMax: fieldH > 4 ? fieldH / 5 : 6.1 * s
  }
}

/**
 * 液态金属右上角包边（静态冻结帧，零依赖 canvas 逐像素渲染）。
 *
 * 形状：沿面板边缘线走——顶边直线段 → 右上圆角弧 → 右边直线段；
 * 厚度剖面为余弦缓和：45° 角点（弧顶）最厚=搜索框高 1/5、高光最强，
 * 向两端收敛到 0，与玻璃银线完全贴合。着色为"冻结帧液态金属"：
 * 沿弧长参数化的域扭曲环游纹理（无时间项）+ 外缘亮线 + 角点镜面高光 +
 * 内缘压暗过渡 + 胶片颗粒。静态单帧渲染，天然满足 prefers-reduced-motion。
 */
export function LiquidMetalCorner(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [geo, setGeo] = useState<CornerGeometry | null>(null)

  // 外观面板旋转 accent 家族（铬带 tint 读 token）→ 重跑绘制 effect 重读 token
  const [tokensRev, setTokensRev] = useState(0)
  useEffect(() => {
    const onTokensRev = () => setTokensRev((v) => v + 1)
    // 背景采样解算落定也要重读：铬件暗部的颜色由 backdropLum 写，晚于主题切换那一刻的 TOKENS_REV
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
    const update = () => setGeo(measureCorner(canvas))
    update()
    const panel = canvas.parentElement
    if (!panel) return
    const observer = new ResizeObserver(update)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !geo) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const pw = Math.max(1, Math.round(geo.boxW * dpr))
    const ph = Math.max(1, Math.round(geo.boxH * dpr))
    canvas.width = pw
    canvas.height = ph
    const image = ctx.createImageData(pw, ph)
    const data = image.data

    const { hi, mid, lo } = readChromeTokens()
    const aa = 0.9
    const apex = geo.lTop + geo.radius * (Math.PI / 4)
    const end = geo.lTop + geo.radius * (Math.PI / 2) + geo.lRight
    const sigmaS = Math.max(4, geo.radius * 0.55)
    const sinSeed = Math.sin(FROZEN_SEED)
    const cosSeed = Math.cos(FROZEN_SEED)

    let idx = 0
    for (let py = 0; py < ph; py += 1) {
      const y = (py + 0.5) / dpr
      for (let px = 0; px < pw; px += 1) {
        const x = (px + 0.5) / dpr
        const cornerX = geo.boxW - geo.radius

        // 距面板边缘线的距离 + 沿包边走势的弧长参数（顶段→角弧→右段）
        let edgeDist: number
        let arc: number
        if (x > cornerX && y < geo.radius) {
          const dx = x - cornerX
          const dy = y - geo.radius
          const dist = Math.hypot(dx, dy)
          const inset = geo.radius - dist
          if (inset < 0) {
            // 圆弧外侧：面板轮廓之外，金属不越界
            data[idx + 3] = 0
            idx += 4
            continue
          }
          edgeDist = inset
          arc = geo.lTop + geo.radius * Math.atan2(Math.abs(dy), Math.abs(dx))
        } else if (x <= cornerX) {
          edgeDist = y
          arc = x - (geo.boxW - geo.lTop - geo.radius)
        } else {
          edgeDist = geo.boxW - x
          arc = geo.lTop + geo.radius * (Math.PI / 2) + (y - geo.radius)
        }

        // 厚度剖面：角点最厚，两端余弦收敛到 0（液态般贴合边线）
        // 0.65 次幂：让整段保持可读厚度，仅末端亚像素级收敛
        const u = Math.min(1, Math.max(0, arc <= apex ? arc / apex : (end - arc) / (end - apex)))
        const thick =
          geo.tMax * Math.pow(0.5 * (1 - Math.cos(Math.PI * u)), 0.65)
        let alpha = Math.min(1, Math.max(0, (thick - edgeDist) / aa + 0.5))
        if (thick < 0.4) alpha *= thick / 0.4 // 末端收敛：亚像素残余一并压到 0
        if (alpha <= 0) {
          data[idx + 3] = 0
          idx += 4
          continue
        }

        // 冻结液态纹理：域扭曲环游（坐标沿弧长展开 → 流纹顺边缘走向）
        // 采样频率比约 1:6：斑块状液纹，避免高各向异性产生的拉丝线条感
        let wx = arc * 0.15
        let wy = edgeDist * 0.9
        let len = 0
        for (let i = 0; i < 4; i += 1) {
          len = Math.hypot(wx, wy)
          wx = wx - Math.cos(wy + Math.sin(len)) + sinSeed * 0.35
          wy = wy + Math.sin(wx + Math.cos(len)) + cosSeed * 0.35
        }
        let swirl = 0.5 + 0.5 * Math.cos(len * 3.1 + 0.8)
        swirl = Math.pow(swirl, 1.15)

        // 结构光：外缘细亮线 + 角点镜面高光（最厚处高光最多）
        // + 内缘暗反射带（铬明暗交替）+ 内缘压暗过渡
        const rimOuter = Math.exp(-edgeDist * 1.1) * 0.32
        const ds = arc - apex
        const de = edgeDist - thick * 0.45
        const sigmaE = thick * 0.4 + 0.8
        const apexGlow =
          Math.exp(-(ds * ds) / (2 * sigmaS * sigmaS)) *
          Math.exp(-(de * de) / (2 * sigmaE * sigmaE)) *
          0.75
        const darkBand =
          0.3 * Math.exp(-Math.pow(edgeDist - thick * 0.62, 2) / (2 * Math.pow(thick * 0.18 + 0.5, 2)))
        const innerShade =
          1 - 0.38 * Math.min(1, Math.max(0, (edgeDist - thick * 0.45) / (thick * 0.55 + 0.001)))
        const spec = Math.min(1, rimOuter + apexGlow)

        const grain =
          (Math.sin(px * 127.1 + py * 311.7) * 43758.5453) %
          1 // [-1,1) 胶片颗粒

        const out = [0, 1, 2].map((ch) => {
          const base = lo[ch] + (mid[ch] - lo[ch]) * (0.35 + 0.65 * swirl)
          const value =
            (base + (hi[ch] - base) * spec - darkBand * mid[ch] + grain * 9) * innerShade
          return Math.max(0, Math.min(255, Math.round(value)))
        })
        data[idx] = out[0]
        data[idx + 1] = out[1]
        data[idx + 2] = out[2]
        data[idx + 3] = Math.round(alpha * 255)
        idx += 4
      }
    }
    ctx.putImageData(image, 0, 0)
  }, [geo, tokensRev])

  return (
    <canvas
      ref={canvasRef}
      className="liquid-metal-corner"
      style={{ width: geo?.boxW ?? 0, height: geo?.boxH ?? 0 }}
      aria-hidden="true"
    />
  )
}
