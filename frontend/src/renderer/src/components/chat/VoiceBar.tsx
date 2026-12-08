import { useEffect, useMemo, useRef, useState } from 'react'

/** 流动谱：16 槽加权循环（比重=槽数），相邻槽色相衔接成环，流动时即"光在点阵上流"。
    纯蓝系（甜心定案）：accent(5cacff) 主导不变 → 四蓝各≈等量 → accent-deep/浅蓝/冰蓝/最浅蓝各 1 槽。
    无白无紫无粉无绿：白及 7c6bff、b16bff、cc9eff、e9ffe1 均已移除 */
const FLOW = [
  'rgb(var(--orbit-accent) / 0.95)',
  'rgb(var(--orbit-voice-flow-blue-a) / 0.85)',
  'rgb(var(--orbit-accent-deep) / 0.85)',
  'rgb(var(--orbit-voice-flow-blue-d) / 0.85)',
  'rgb(var(--orbit-voice-flow-blue-c) / 0.85)',
  'rgb(var(--orbit-voice-flow-blue-e) / 0.85)',
  'rgb(var(--orbit-voice-flow-icyan) / 0.8)',
  'rgb(var(--orbit-voice-flow-blue-f) / 0.75)',
  'rgb(var(--orbit-voice-flow-blue-b) / 0.85)',
  'rgb(var(--orbit-accent) / 0.95)',
  'rgb(var(--orbit-voice-flow-blue-b) / 0.85)',
  'rgb(var(--orbit-voice-flow-blue-a) / 0.85)',
  'rgb(var(--orbit-accent) / 0.95)',
  'rgb(var(--orbit-voice-flow-blue-c) / 0.85)',
  'rgb(var(--orbit-voice-flow-blue-d) / 0.85)',
  'rgb(var(--orbit-accent) / 0.95)'
]

/** 流动谱相位→颜色：列距 0.9 槽、行距 0.35 槽、时间流速 1.7 槽/秒（左→右流动） */
function flowColor(col: number, di: number, t: number): string {
  const phase = ((col * 0.9 + di * 0.35 - t * 1.7) % FLOW.length + FLOW.length) % FLOW.length
  return FLOW[Math.floor(phase)]
}

/** 时长→列数：点距恒定，条长随语音伸缩（16..52 列封顶；无时长数据回退 26 列） */
function colsFor(duration?: number): number {
  if (!duration || duration <= 0) return 26
  return Math.min(52, Math.max(16, Math.round(14 + duration * 0.9)))
}

/** 尖峰行波包络：t 秒相位推进（播放时由 rAF 驱动，t=0 即静止帧），输出 0.05..1 列强度 */
function envelope(col: number, t: number): number {
  const spike = Math.pow(Math.abs(Math.sin(col * 2.1 - t * 5 + 0.9)), 2.6)
  const drift = 0.3 + 0.25 * Math.sin(col * 0.5 + t * 0.8 + 2.2)
  return Math.min(1, Math.max(0.05, spike * 0.62 + drift * 0.38))
}

/** 列点数 0..5：对称列渲染 2n+1 颗（中心点恒在）；帧间增减即真实点数变化 */
function dotCount(col: number, t: number): number {
  return Math.min(5, Math.round(envelope(col, t) * 5))
}

interface VoiceBarProps {
  /** 语音秒数：驱动条长伸缩 */
  duration?: number
  /** 语音时长展示文本；空则不渲染时长位（气泡贴条） */
  durationText?: string
}

/** 语音条：小圆点阵尖峰波（列状点阵、上下对称），点本体即播放/暂停。
    播放动效 = rAF 逐帧重算各列点数（真实增删）+ 点色沿矩阵流动（换色即"流光"）；
    非播放态完全静态：暂停回归静止帧，无任何动画 */
export function VoiceBar({ duration, durationText }: VoiceBarProps): React.JSX.Element {
  const [playing, setPlaying] = useState(false)
  const cols = useMemo(() => colsFor(duration), [duration])
  const baseCounts = useMemo(
    () => Array.from({ length: cols }, (_, col) => dotCount(col, 0)),
    [cols],
  )
  const [counts, setCounts] = useState<number[]>(baseCounts)
  const phaseRef = useRef(0)

  // 列数变化（时长不同）时回归静止帧
  useEffect(() => {
    phaseRef.current = 0
    setCounts(baseCounts)
  }, [baseCounts])

  useEffect(() => {
    if (!playing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    let last = 0
    const tick = (now: number): void => {
      if (now - last >= 33) {
        last = now
        phaseRef.current += 0.033
        const t = phaseRef.current
        setCounts(Array.from({ length: cols }, (_, col) => dotCount(col, t)))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, cols])

  return (
    <button
      type="button"
      className={`voice-bar${playing ? ' is-playing' : ''}`}
      aria-pressed={playing}
      aria-label={playing ? '暂停语音' : '播放语音'}
      onClick={() => {
        if (playing) {
          // 暂停即回归静止帧：非播放态不留任何中间帧残留
          phaseRef.current = 0
          setCounts(baseCounts)
        }
        setPlaying(!playing)
      }}
    >
      <span className="voice-bar__wave" aria-hidden="true">
        {counts.map((n, col) => (
          <span key={col} className="voice-bar__col">
            {Array.from({ length: n * 2 + 1 }, (_, di) => (
              <i
                key={di}
                className="voice-bar__dot"
                style={{ background: flowColor(col, di, playing ? phaseRef.current : 0) }}
              />
            ))}
          </span>
        ))}
      </span>
      {durationText ? <span className="voice-bar__time">{durationText}</span> : null}
    </button>
  )
}
