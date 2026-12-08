import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessagesSquare, X } from 'lucide-react'
import type { MessageForwardCard } from '../../data/contracts/chat'
import { SheetRefraction } from '../primitives/RefractionGlass'

/** 气泡内预览条数（V1 ForwardBubble 语义：最多 4 条，其余进全量浮窗） */
const PREVIEW_LIMIT = 4

/** 记录浮窗的钉定位置：拖拽后写回，重开浮窗沿用（会话内持久） */
let pinnedPos: { x: number; y: number } | null = null

/**
 * 合并转发卡片：气泡内嵌预览（≤4 条）+ 点击弹出全量记录浮窗。
 * 浮窗头部可拖拽（视口边界钳制），遮罩/Esc/X 关闭。
 */
export function ForwardCard({ card }: { card: MessageForwardCard }): React.JSX.Element {
  const [recordOpen, setRecordOpen] = useState(false)
  const title = card.title?.trim() || '合并转发的聊天记录'
  const preview = card.messages.slice(0, PREVIEW_LIMIT)

  return (
    <>
      <button
        type="button"
        className="forward-card"
        onClick={() => setRecordOpen(true)}
        aria-label={`查看合并转发：${title}，共 ${card.messages.length} 条消息`}
      >
        <span className="forward-card__head">
          <MessagesSquare size={15} aria-hidden="true" />
          <strong>{title}</strong>
          <small>{card.messages.length} 条消息</small>
        </span>
        <ul className="forward-card__list">
          {preview.map((m, index) => (
            <li key={index}>
              <span className="forward-card__who">{m.senderType === 'agent' ? 'AI' : '我'}</span>
              <span className="forward-card__text">{m.content || '[语音消息]'}</span>
            </li>
          ))}
        </ul>
        <span className="forward-card__more">
          {card.messages.length > PREVIEW_LIMIT
            ? `共 ${card.messages.length} 条 · 点击查看全量记录`
            : '点击查看全量记录'}
        </span>
      </button>
      {recordOpen ? <ForwardRecordWindow card={card} title={title} onClose={() => setRecordOpen(false)} /> : null}
    </>
  )
}

/** 全量记录浮窗：头部拖拽（视口钳制），Esc/遮罩/X 关闭 */
function ForwardRecordWindow({
  card,
  title,
  onClose
}: {
  card: MessageForwardCard
  title: string
  onClose: () => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  // 初始位置 = 上次钉定处；无钉定时首帧隐藏挂载、量完居中
  const [pos, setPos] = useState<{ x: number; y: number } | null>(
    pinnedPos ? { ...pinnedPos } : null
  )

  useEffect(() => {
    const clampToViewport = () => {
      const el = ref.current
      if (!el || !pinnedPos) return
      const r = el.getBoundingClientRect()
      const clamped = {
        x: Math.max(8, Math.min(pinnedPos.x, innerWidth - r.width - 8)),
        y: Math.max(8, Math.min(pinnedPos.y, innerHeight - r.height - 8))
      }
      pinnedPos = clamped
      setPos(clamped)
    }
    const center = () => {
      const el = ref.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const centered = {
        x: Math.max(8, Math.min((innerWidth - r.width) / 2, innerWidth - r.width - 8)),
        y: Math.max(8, Math.min((innerHeight - r.height) / 2, innerHeight - r.height - 8))
      }
      pinnedPos = centered
      setPos(centered)
    }
    // 有钉定位置→钳制回视口；无→首帧居中并写入钉定
    if (pinnedPos) clampToViewport()
    else center()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', clampToViewport)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', clampToViewport)
    }
  }, [onClose])

  // 拖拽：头部按下记录偏移，window 级 move/up 跟随并钳制视口内
  const onHeadPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('.forward-record__close')) return
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const offX = event.clientX - r.left
    const offY = event.clientY - r.top
    const onMove = (ev: PointerEvent) => {
      const next = {
        x: Math.max(8, Math.min(ev.clientX - offX, innerWidth - el.offsetWidth - 8)),
        y: Math.max(8, Math.min(ev.clientY - offY, innerHeight - el.offsetHeight - 8))
      }
      pinnedPos = next
      setPos(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return createPortal(
    <>
      <div className="forward-record__mask" onClick={onClose} />
      <div
        ref={ref}
        className="forward-record"
        style={pos ? { left: pos.x, top: pos.y } : { visibility: 'hidden' }}
        role="dialog"
        aria-label={`合并转发记录：${title}`}
      >
        {/* 晨光水纹下的一块蓝玻璃折射画布（体色在 shader 里乘出来，和 Agent 泡 / 设置浮窗同一份材质）；别的主题不挂 */}
        <SheetRefraction className="sheet-refraction" radius={12} meniscus={48} />
        <div className="forward-record__head" onPointerDown={onHeadPointerDown}>
          <span className="forward-record__title">{title}</span>
          <span className="forward-record__count">{card.messages.length} 条消息</span>
          <button
            type="button"
            className="forward-record__close"
            aria-label="关闭合并转发记录"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="forward-record__list">
          {card.messages.map((m, index) => (
            <div className="forward-record__entry" key={index}>
              <div className="forward-record__entry-meta">
                <span>{m.senderType === 'agent' ? 'AI' : '我'}</span>
                <span>{m.timestamp}</span>
              </div>
              <p className="forward-record__entry-text">{m.content || '[语音消息]'}</p>
            </div>
          ))}
        </div>
      </div>
    </>,
    document.body
  )
}
