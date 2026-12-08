import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

export interface ContextMenuItem {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
  disabledReason?: string
  /** 点击后转入菜单内输入行（加 tag / 改名等）；Enter 提交 */
  prompt?: {
    placeholder: string
    confirmLabel: string
    initialValue?: string
    onSubmit: (value: string) => void
  }
  onSelect?: () => void
}

export interface ContextMenuState {
  x: number
  y: number
  title?: string
  items: ContextMenuItem[]
}

const MENU_WIDTH = 176
const ITEM_HEIGHT = 30

export function ContextMenuOverlay({
  menu,
  onClose
}: {
  menu: ContextMenuState | null
  onClose: () => void
}): React.JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [promptItemId, setPromptItemId] = useState('')
  const [promptValue, setPromptValue] = useState('')

  const clamped = useRef({ x: 0, y: 0 })
  if (menu) {
    // 首帧钳制（估算高度），测量后在 effect 里精修
    const estHeight = menu.items.length * ITEM_HEIGHT + (menu.title ? 26 : 12) + (promptItemId ? 34 : 0)
    clamped.current = {
      x: Math.max(8, Math.min(menu.x, window.innerWidth - MENU_WIDTH - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - estHeight - 8))
    }
  }

  useEffect(() => {
    if (!menu || !ref.current) return
    const rect = ref.current.getBoundingClientRect()
    setPos({
      x: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, onClose])

  // 菜单关闭即清 prompt 残留：否则点过一次「改名」后 promptItemId 永久残留，
  // 而每张会话菜单都含同名项 → 之后任何右键都直接落进上一次的输入模式
  useEffect(() => {
    if (!menu) {
      setPromptItemId('')
      setPromptValue('')
    }
  }, [menu])

  if (!menu) return null

  const activePrompt = menu.items.find((item) => item.id === promptItemId)?.prompt

  const submitPrompt = () => {
    const value = promptValue.trim()
    if (!value) {
      onClose()
      return
    }
    activePrompt?.onSubmit(value)
    onClose()
  }

  return createPortal(
    <div
      className="ctx-overlay"
      onClick={onClose}
      onContextMenu={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div
        ref={ref}
        className="ctx-menu"
        style={{ left: pos.x, top: pos.y }}
        role="menu"
        onClick={(event) => event.stopPropagation()}
      >
        {menu.title ? <div className="ctx-menu__title">{menu.title}</div> : null}
        {activePrompt ? (
          <div className="ctx-menu__prompt">
            <input
              ref={inputRef}
              autoFocus
              value={promptValue}
              placeholder={activePrompt.placeholder}
              onChange={(event) => setPromptValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitPrompt()
              }}
            />
            <button type="button" onClick={submitPrompt} disabled={!promptValue.trim()}>
              {activePrompt.confirmLabel}
            </button>
          </div>
        ) : (
          <ul>
            {menu.items.map((item) => (
              <li key={item.id}>
                {item.prompt ? (
                  <button
                    type="button"
                    className="ctx-menu__item"
                    onClick={() => {
                      setPromptItemId(item.id)
                      setPromptValue(item.prompt?.initialValue ?? '')
                      requestAnimationFrame(() => inputRef.current?.focus())
                    }}
                  >
                    {item.label}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className={`ctx-menu__item${item.danger ? ' is-danger' : ''}${item.disabled ? ' is-disabled' : ''}`}
                    data-tooltip={item.disabled ? item.disabledReason : undefined}
                    disabled={item.disabled}
                    onClick={() => {
                      item.onSelect?.()
                      onClose()
                    }}
                  >
                    {item.label}
                    {item.disabled && item.disabledReason ? (
                      <span className="ctx-menu__hint">{item.disabledReason}</span>
                    ) : null}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    document.body
  )
}

/** 复选勾选标记（菜单选中态用） */
export function MenuCheck(): React.JSX.Element {
  return <Check size={14} aria-hidden="true" />
}
