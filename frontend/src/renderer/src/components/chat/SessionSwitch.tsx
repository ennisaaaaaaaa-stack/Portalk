import { Check, ChevronDown, Layers, Plus } from 'lucide-react'
import { useState } from 'react'
import type { ChatSession, SessionKind } from '../../data/contracts/chat'
import { formatTokens } from './formatTokens'

const kindLabel: Record<SessionKind, string> = { chat: '对话', orchestration: '编排' }

interface SessionSwitchProps {
  /** 当前对话下的全部 session（顺序即菜单顺序；第一段 = 主 session） */
  sessions: ChatSession[]
  activeId: string
  onSelect: (sessionId: string) => void
  onCreate: () => void
}

/**
 * session 切换器（对话头第三行的第一件，2026-12-06 用户「按钮：切换 session」）：
 * quiet glass chip（与主题对话的 Agent 选择器同族，明暗两套材质跟着它走）+ 下拉列出本对话的全部 session——
 * 种类（对话 / 编排）、名字、底模 · 上下文占用 · 最近活动；底下一条「新开 session」。
 */
export function SessionSwitch({
  sessions,
  activeId,
  onSelect,
  onCreate
}: SessionSwitchProps): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  if (sessions.length === 0) return null
  const active = sessions.find((session) => session.id === activeId) ?? sessions[0]
  return (
    <div className="agent-selector session-switch">
      <button
        type="button"
        className="agent-selector__trigger session-switch__trigger"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="切换 session"
      >
        <Layers size="1.1em" aria-hidden="true" />
        <span className="session-switch__label">{active.label}</span>
        <ChevronDown size="0.9em" aria-hidden="true" />
      </button>
      {open ? (
        <>
          <div className="menu-overlay" onClick={() => setOpen(false)} />
          <ul className="agent-selector__menu session-switch__menu" role="listbox" aria-label="切换 session">
            {sessions.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={session.id === active.id}
                  onClick={() => {
                    onSelect(session.id)
                    setOpen(false)
                  }}
                >
                  <span className="session-switch__kind" data-kind={session.kind}>
                    {kindLabel[session.kind]}
                  </span>
                  <span className="session-switch__text">
                    <span className="session-switch__name">{session.label}</span>
                    <span className="session-switch__meta">
                      {session.model} · {formatTokens(session.contextUsed)} / {formatTokens(session.contextLimit)} ·{' '}
                      {session.lastActiveAt}
                    </span>
                  </span>
                  {session.id === active.id ? <Check size="1em" aria-hidden="true" /> : null}
                </button>
              </li>
            ))}
            <li className="session-switch__new">
              <button
                type="button"
                onClick={() => {
                  onCreate()
                  setOpen(false)
                }}
              >
                <Plus size="1em" aria-hidden="true" />
                <span>新开 session</span>
              </button>
            </li>
          </ul>
        </>
      ) : null}
    </div>
  )
}
