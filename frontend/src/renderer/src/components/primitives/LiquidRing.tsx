import { useEffect, useRef, useState } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'
import { ambientFrozen } from '../../design-system/ambient'
import { makeValueNoise } from './valueNoise'

interface LiquidRingProps {
  className: string
  /** 水银灌入量 0..1（=额度占比；液团弧长=占比×整环，液团在环管内自由流动） */
  fraction: number
}

function readToken(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进绘制 effect 的依赖。
 *  React 的 Fast Refresh 只重渲染、不重跑依赖没变的 effect（react-dom 19.3 只给 class 组件标重挂载）——
 *  没有它，文件热更新后页面上挂着的组件函数已经是新的，跑着的绘制循环还是上一版闭包（2026-11-28 实测，
 * 不用 Symbol：React 开发版比较依赖时会把依赖数组拼成字符串（长度变化的警告分支），Symbol 一拼就抛异常、
 * 整棵树被卸载（2026-11-29 真窗白屏实锤）
 * 换成新组件函数的那一刻标记就变，effect 当即用新闭包重跑；生产构建里无感 */
const HOT_BUILD = `LiquidRing build ${Math.random().toString(36).slice(2)}`

/* 铬色端点（token 读取）：汞面用银白系（近黑不进色板——水银是亮的） */
const MERCURY_TOKENS = ['--orbit-chrome-lo', '--orbit-chrome-mid', '--orbit-chrome-silver', '--orbit-chrome-hi', '--orbit-accent'] as const

/**
 * 水银额度环：环 = 玻璃环管，管内灌有水银。
 * 水银团弧长 = fraction × 整环（额度语义：液位计），团在环管内自由流动——
 * 团心慢速巡游（75s/圈）+ 双频晃荡（slosh），两缘为带表面张力高光的弯月面，
 * 一缘前进另一缘后退（体积守恒）；汞面铬带纹理粘在液团上随其平移，
 * 液内传播波 + 表面细碎反光；主光窗固定左上，液团滑过时整团闪亮。
 * 额度变化 = 液位平滑升降（倒水感）。Canvas2D 逐像素（透明窗下 WebGL 不稳）。
 * reduced-motion / 页面隐藏时停帧（ParticleOrb 同款约定，visibilitychange 复位）。
 * 环境总闸（设置浮窗）= 跳过作画但保持排帧——总闸语义是「帧处查旗」；若杀循环，
 * 换背景触发的 tokensRev 重建会定格在空液位透明帧上、关闸后无人叫醒 = 环消失
 * （2026-11-22 根修）。
 */
export function LiquidRing({ className, fraction }: LiquidRingProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fracRef = useRef(fraction)
  fracRef.current = fraction
  // 液位跨 effect 重建保持——放闭包里的话，tokensRev 重跑（换背景/色调旋钮）会把
  // 液位清零，首帧落空管透明档（环闪没），必须等液位重新爬升（2026-11-22 根修）
  const fillRef = useRef({ cur: 0, target: 0 })
  // 外观面板旋转 accent 家族（汞面 tint 读 --orbit-accent）→ 重跑绘制 effect 重读 token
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
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const palette = MERCURY_TOKENS.map((token) => {
      const v = readToken(token, '128 128 128')
        .split(' ')
        .map(Number)
      return v
    })
    const [lo, mid, silver, hi, accent] = palette
    const mix = (a: number[], b: number[], t: number): [number, number, number] => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t
    ]
    const sstep = (e0: number, e1: number, x: number): number => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
      return t * t * (3 - 2 * t)
    }

    const noise = makeValueNoise()
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let last = performance.now()
    let start = last
    const fill = fillRef.current
    // 重建后的第一帧必须出图，不受环境闸拦（同 LiquidLogo）：token 变了（换主题 / 拖旋钮）effect 重跑、重读了铬色，
    // 冻结期间（设置浮窗开着）若直接跳过作画，环会停在旧主题的铬色直到关掉设置（2026-12-06，和气泡玻璃残影同一类毛病）
    let mustPaint = true

    const draw = (now: number) => {
      const frozenNow = ambientFrozen()
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复作画，循环不死）；
      // 例外是重建后的第一帧（mustPaint）：只出图，不然冻结期间环是旧主题的铬色
      if (frozenNow && !mustPaint) {
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }
      mustPaint = false
      const rect = canvas.getBoundingClientRect()
      const cssW = Math.max(1, Math.round(rect.width))
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const targetW = cssW * dpr
      if (canvas.width !== targetW) {
        canvas.width = targetW
        canvas.height = targetW
      }
      const size = targetW
      const img = ctx.createImageData(size, size)
      const data = img.data
      const half = size / 2

      // 液位：目标 = 额度；当前值指数逼近（倒水/排水的平滑升降）
      fill.target = Math.max(0, Math.min(1, fracRef.current))
      fill.cur += (fill.target - fill.cur) * Math.min(1, dt * 2.2)
      const f = fill.cur
      if (f < 0.004) {
        ctx.putImageData(img, 0, 0)
        if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
        return
      }

      const t = (now - start) / 1000
      const TAU = 6.2831853
      // 液团中心：慢速巡游（75s/圈）+ 双频晃荡（slosh 惯性）
      const thC =
        0.3 + t / 75 + 0.035 * Math.sin(t * 0.31) + 0.02 * Math.sin(t * 0.83)
      // 半弧长（体积）与两缘晃动：一缘前进另一缘后退（体积守恒感）
      const halfLen = Math.max(0.02, f / 2)
      const wLead = 0.012 * Math.sin(t * 1.05)
      const wTrail = 0.012 * Math.sin(t * 0.9 + 2.1)
      const leadEdge = halfLen + wLead
      const trailEdge = halfLen + wTrail

      for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
          const i = (py * size + px) * 4
          const x = (px + 0.5 - half) / half
          const y = (half - py - 0.5) / half // y 翻转：+1 朝上（12 点方向）
          const r = Math.hypot(x, y)
          if (r > 0.99 || r < 0.8) continue // 环管壁外
          const a = Math.atan2(y, x)
          const th01 = ((((1.5707963 - a) / TAU) % 1) + 1) % 1 // 0=12点顺时针
          const radialN = (r - 0.8925) / 0.0875 // 带内 -1(内缘,与章按钮蓝边留隙) .. +1(外缘)
          // 液团内带内坐标：d = 相对团心的有符号环向距离（-0.5..0.5）
          let d = th01 - thC
          d = ((d % 1) + 1.5) % 1 - 0.5
          // 玻璃管壁高光（描边）：亮线骑在带边界上（壁线即描边，单线不叠）
          const wallHi = Math.exp(-Math.pow(radialN - 1, 2) / 0.045) + Math.exp(-Math.pow(radialN + 1, 2) / 0.045)
          // 内阴影：内壁向管内投的弥散暗梯度（沿环不均匀——噪声调制，浅）
          const innerShade = 0.38 * Math.exp(-Math.pow(radialN + 0.84, 2) / 0.1) * (0.72 + 0.28 * noise(th01 * 24, 0.35))
          // 管体隶属度：边界宽软化（alpha 边不再成线，壁线即描边）
          const bandSoft = sstep(0.995, 0.965, r) * sstep(0.795, 0.815, r)
          if (d > leadEdge || d < -trailEdge) {
            // 空管段：玻璃管体——壁缘高光描边 + 极淡管体（空管也有物件的形）
            const colG0 = mix(lo, silver, Math.min(1, 0.2 + 0.6 * wallHi))
            const colG = mix(colG0, lo, innerShade * 0.85) // 空管也吃内阴影
            const aG = (0.22 + 0.4 * Math.min(1, wallHi)) * bandSoft
            data[i] = colG[0]
            data[i + 1] = colG[1]
            data[i + 2] = colG[2]
            data[i + 3] = Math.round(255 * aG)
            continue
          }
          // 弯月面：距两缘的距离 → 表面张力高光 + 边缘软化
          const eLead = leadEdge - d
          const eTrail = d + trailEdge
          const edge = Math.min(eLead, eTrail)
          // 汞面纹理坐标：贴着液团（u 为团内位置 -1..1），液团移动纹理随行
          const u = d / halfLen
          let p =
            0.6 +
            0.24 * Math.sin(u * 5 - t * 0.9) + // 液面长波涌动（大尺度缓波）
            0.12 * Math.sin(u * 16 - t * 2.2) + // 涟漪（快层传播）
            0.22 * (noise(u * 7 + t * 0.12, radialN * 1.6) * 2 - 1) // 表面反光（大尺度）
          p += 0.5 * Math.exp(-(edge * edge) / 0.0016) // 弯月面高光
          // 主光窗（左上固定，液面缓摆）：液团滑过时整团提亮
          let dglow = th01 - (0.86 + 0.05 * Math.sin(t * 0.5))
          dglow = ((dglow % 1) + 1.5) % 1 - 0.5
          p += 0.34 * Math.exp(-(dglow * dglow) / 0.005)
          // 管面倒角（不对称）：内半带提亮（给内阴影留可投的亮面）、外缘压暗
          p *= 0.92 - 0.3 * sstep(0.05, 1, radialN)
          p *= 1 - innerShade // 内阴影投在提亮后的内半带银面上（才看得见）
          p += 0.24 * wallHi // 玻璃壁柔亮线叠在水银前（玻璃管在前）
          p = Math.max(0, Math.min(1, p))
          // 水银映射：银白主体（汞是亮的），暗部只做窄反射谷不进黑
          let col = mix(lo, mid, sstep(0.3, 0.72, p))
          col = mix(col, silver, sstep(0.72, 0.92, p))
          col = mix(col, hi, sstep(0.95, 1.0, p))
          // 内缘玻璃反弹的环境色（按钮蓝玻璃照进液面，低量）
          col = mix(col, accent, 0.18 * sstep(-0.1, -0.6, radialN) * (1 - sstep(-0.6, -0.95, radialN)))
          // 弯月面边缘软化（1px 级）
          const alphaEdge = sstep(0, 0.02, edge)
          data[i] = col[0]
          data[i + 1] = col[1]
          data[i + 2] = col[2]
          data[i + 3] = Math.round(255 * alphaEdge)
        }
      }
      ctx.putImageData(img, 0, 0)

      if (!reduced && !document.hidden) raf = requestAnimationFrame(draw)
    }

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
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [tokensRev, HOT_BUILD])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
