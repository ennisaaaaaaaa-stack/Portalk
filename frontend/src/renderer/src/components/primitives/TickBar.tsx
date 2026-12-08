import { useLayoutEffect, useRef, useState } from 'react'

interface TickBarProps {
  /** 进度 0..1 */
  value: number
  /** 刻度根数；不给 = 按宽度自动铺满（细刻度每 0.42em 一根）。工作流的进度一个阶段一根 */
  ticks?: number
  /** fine = 细刻度（subagent 行，密而矮）；coarse = 粗刻度（工作流，根数少、个头大一档） */
  size?: 'fine' | 'coarse'
  /** 读屏文字（如「01 号 的进度 45%」） */
  label: string
  className?: string
}

/** 细刻度的间距（em）和最少根数：卡片正文宽 150～200px 时约 32～43 根 */
const FINE_PITCH_EM = 0.42
const FINE_MIN = 8

/**
 * 刻度进度条（2026-12-06 九十四轮用户「进度条想要这种 短竖线 可以比 Reference 短」——参考图是一排竖向的小胶囊，
 * 亮的是主色、没到的暗一档）。每根是一个 <i>：圆头要真元素才画得出来，渐变 / 遮罩只能画方的。
 * 根数按宽度算（ResizeObserver），进度换算成整根——不出现半根。尺寸全是 em，间距跟着字号走。
 */
export function TickBar({ value, ticks, size = 'fine', label, className }: TickBarProps): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const [auto, setAuto] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || ticks !== undefined) return undefined
    const measure = (): void => {
      const font = parseFloat(getComputedStyle(el).fontSize) || 11
      setAuto(Math.max(FINE_MIN, Math.floor(el.clientWidth / (font * FINE_PITCH_EM))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ticks])
  const count = ticks ?? auto
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  const lit = Math.round(clamped * count)
  return (
    <span
      ref={ref}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      data-progress={Math.round(clamped * 100)}
      className={`tick-bar tick-bar--${size}${className ? ` ${className}` : ''}`}
    >
      {Array.from({ length: count }, (_, index) => (
        <i key={index} data-on={index < lit || undefined} />
      ))}
    </span>
  )
}
