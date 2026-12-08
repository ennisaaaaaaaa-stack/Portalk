import { Check, Cog, Keyboard, Power, Sword } from 'lucide-react'
import { useRef, useState } from 'react'
import type { AgentRuntimeSnapshot, AgentTodo, ShellRunStatus } from '../../data/contracts/agentRuntime'
import { LiquidBar } from '../primitives/LiquidBar'

/**
 * 右栏编队面板内容层。
 * 上半 = To Do（文字与内框居中）；
 * 下半 = Runtime shell 状态行（2026-11-15 用户定案：替换 subagent 编队展示——
 * 一壳一行，terminal 风暗底板）：状态动效(小标) - 壳名 - 唤醒(Power) - 停止(Sword)。
 * 四态：工作中(running 蓝·脉冲) / 待机(idle 白) / 休眠(sleep·Zz 蓝) / 网关异常
 * (gateway-error 红·闪烁) / 停止(stopped 灰)。悬停图标出现玻璃小标注明含义。
 * 空间预算：todos:agents = 2:1（下半 = 原下半的一半，2026-11-15 用户定案）。
 * 小标挂在 body 层（.arc-panel__tip）：滚动容器的 overflow 会裁掉行内浮动标签——
 * 委托 mouseover/out + 事件坐标定位，小标不受滚动裁切。
 */

const shellStatusLabel: Record<ShellRunStatus, string> = {
  running: '工作中',
  idle: '待机',
  sleep: '休眠',
  'gateway-error': '网关异常',
  stopped: '已停止'
}

function ShellRow({
  shellId,
  label,
  status,
  onKill,
  onWake
}: {
  shellId: string
  label: string
  status: ShellRunStatus
  onKill: (shellId: string) => void
  onWake: (shellId: string) => void
}): React.JSX.Element {
  const wakeable = status !== 'running'
  return (
    <li className="shell-row" data-status={status}>
      <span
        className="shell-row__state"
        data-tip={shellStatusLabel[status]}
        aria-label={shellStatusLabel[status]}
      >
        {status === 'sleep' ? <span className="shell-row__zz">Zz</span> : <i className="shell-row__dot" />}
      </span>
      <span className="shell-row__name">{label}</span>
      <span className="shell-row__btns">
        {wakeable ? (
          <button
            type="button"
            className="shell-row__btn"
            data-tip="一键拉起（唤醒 shell）"
            aria-label={`一键拉起 ${label}`}
            onClick={() => onWake(shellId)}
          >
            <Power size={12} />
          </button>
        ) : null}
        {status !== 'stopped' ? (
          <button
            type="button"
            className="shell-row__btn is-kill"
            data-tip="停止 shell（结束会话）"
            aria-label={`停止 ${label}`}
            onClick={() => onKill(shellId)}
          >
            <Sword size={12} />
          </button>
        ) : null}
      </span>
    </li>
  )
}

function TodoRow({ todo }: { todo: AgentTodo }): React.JSX.Element {
  return (
    <li className="runtime-todo" data-status={todo.status}>
      <span className="runtime-todo__glyph" aria-hidden="true">
        {todo.status === 'done' ? <Check size={11} strokeWidth={2.4} /> : null}
      </span>
      <span className="runtime-todo__content">{todo.content}</span>
    </li>
  )
}

export function AgentRuntimePanel({
  snapshot,
  clipPath,
  onKillShell,
  onWakeShell
}: {
  snapshot: AgentRuntimeSnapshot
  clipPath?: string
  onKillShell: (shellId: string) => void
  onWakeShell: (shellId: string) => void
}): React.JSX.Element {
  const doneTodos = snapshot.todos.filter((todo) => todo.status === 'done').length
  // 小标：body 层单例（滚动容器外不受 overflow 裁切），hover 目标的矩形定位
  const bodyRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  // 编队列表的滚动条由 LiquidBar 接管（液态水银柱）
  const agentsRef = useRef<HTMLElement>(null)

  const showTip = (target: HTMLElement, text: string): void => {
    const body = bodyRef.current
    const tip = tipRef.current
    if (!body || !tip) return
    const br = body.getBoundingClientRect()
    const tr = target.getBoundingClientRect()
    tip.textContent = text
    // 居中对齐目标 → 测宽 → 水平收拢进 body 边界（arc 裁切路径会切掉越缘部分——
    // 用户报「右缘线被吃掉」）
    tip.style.left = `${tr.left - br.left + tr.width / 2}px`
    tip.style.top = `${tr.top - br.top - 0.45 * 16}px`
    const tw = tip.offsetWidth
    const cx = tr.left - br.left + tr.width / 2
    const min = tw / 2 + 4
    const max = body.clientWidth - tw / 2 - 4
    tip.style.left = `${Math.min(max, Math.max(min, cx))}px`
    tip.style.opacity = '1'
  }

  const hideTip = (): void => {
    if (tipRef.current) tipRef.current.style.opacity = '0'
  }

  // 委托：mouseover 命中 [data-tip] 即定位显示；mouseout 离开即隐藏
  const onBodyOver = (e: React.MouseEvent): void => {
    const el = (e.target as HTMLElement).closest('[data-tip]')
    if (el) showTip(el as HTMLElement, el.getAttribute('data-tip') ?? '')
  }
  const onBodyOut = (e: React.MouseEvent): void => {
    if ((e.target as HTMLElement).closest('[data-tip]')) hideTip()
  }

  return (
    <div
      className="arc-panel__body"
      ref={bodyRef}
      style={clipPath ? { clipPath } : undefined}
      onMouseOver={onBodyOver}
      onMouseOut={onBodyOut}
    >
      {/* 上半：To Do（文字与内框居中） */}
      <section className="arc-panel__todos" aria-label="Agent 待办清单">
        <header className="runtime-head">
          <h2>To Do</h2>
          <span className="runtime-head__meta">
            <strong>{doneTodos}</strong>/{snapshot.todos.length} 完成
          </span>
        </header>
        <ul className="runtime-todos">
          {snapshot.todos.map((todo) => (
            <TodoRow key={todo.id} todo={todo} />
          ))}
        </ul>
      </section>

      {/* 下半：Runtime shell 状态行（terminal 风暗底板，一壳一行；无大标题） */}
      <section ref={agentsRef} className="arc-panel__agents" aria-label="Runtime shell 状态">
        <ul className="shell-list">
          {snapshot.shells.map((shell) => (
            <ShellRow
              key={shell.id}
              shellId={shell.id}
              label={shell.label}
              status={shell.status}
              onKill={onKillShell}
              onWake={onWakeShell}
            />
          ))}
        </ul>
      </section>
      {/* 液态水银柱滚动条：铺在上面编队列表的原生滚动条 gutter 上 */}
      <LiquidBar trackRef={agentsRef} />

      {/* 小标单例：body 层绝对定位，跟随 hover 目标 */}
      <div className="arc-panel__tip" ref={tipRef} aria-hidden="true" />
    </div>
  )
}
