import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, Send, X } from 'lucide-react'
import type { ConversationSummary } from '../../data/contracts/chat'

interface ForwardDialogProps {
  conversations: ConversationSummary[]
  /** 转发来源会话（不出现在目标列表里） */
  sourceConversationId: string
  onCancel: () => void
  onConfirm: (targetConversationId: string) => void
}

/** 轻量转发目标选择：搜索 + 单选会话 */
export function ForwardDialog({
  conversations,
  sourceConversationId,
  onCancel,
  onConfirm
}: ForwardDialogProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')

  const targets = useMemo(
    () => conversations.filter((c) => c.id !== sourceConversationId),
    [conversations, sourceConversationId]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    if (!q) return targets
    return targets.filter((c) => `${c.title} ${c.preview}`.toLocaleLowerCase().includes(q))
  }, [query, targets])

  return createPortal(
    <div className="fwd-overlay" onClick={onCancel}>
      <div
        className="fwd-dialog"
        role="dialog"
        aria-label="转发到"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="fwd-dialog__header">
          <span>转发到</span>
          <button type="button" aria-label="关闭" onClick={onCancel}>
            <X size={15} />
          </button>
        </header>
        <label className="fwd-dialog__search">
          <Search size={13} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            placeholder="搜索会话..."
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <ul className="fwd-dialog__list">
          {filtered.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                className={selectedId === conversation.id ? 'is-selected' : ''}
                onClick={() => setSelectedId(conversation.id)}
                onDoubleClick={() => onConfirm(conversation.id)}
              >
                <strong>{conversation.title}</strong>
                <small>{conversation.preview}</small>
              </button>
            </li>
          ))}
          {filtered.length === 0 ? (
            <li className="fwd-dialog__empty">没有匹配的会话</li>
          ) : null}
        </ul>
        <footer className="fwd-dialog__footer">
          <button type="button" className="fwd-dialog__send" disabled={!selectedId} onClick={() => onConfirm(selectedId)}>
            <Send size={13} aria-hidden="true" />
            发送
          </button>
        </footer>
      </div>
    </div>,
    document.body
  )
}
