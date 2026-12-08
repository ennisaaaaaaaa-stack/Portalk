import { Check, ChevronDown, Ghost, Send, Workflow, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type {
  MessagePlan,
  PlanDecision,
  PlanPatch,
  PlanStage,
  RuntimeShell
} from '../../data/contracts/chat'
import { AnchoredMenu } from '../runtime/AnchoredMenu'

/** 编排案泡要的外援：三个下拉的册 + 怎么把回应交出去（App 从数据源接好递进来；组件自己不碰数据源） */
export interface PlanKit {
  shells: RuntimeShell[]
  plannerModels: string[]
  executorModels: string[]
  onPick: (planId: string, patch: PlanPatch) => Promise<void>
  onRespond: (planId: string, decision: PlanDecision, comment?: string) => Promise<void>
}

/** 态 → 卡头那一句 */
const statusLabel: Record<MessagePlan['status'], string> = {
  pending: '编排案 · 待你确认',
  approved: '已允许 · 已发车',
  rejected: '已拒绝',
  revising: '已提意见 · 等它改案'
}

/** 一列阶段至少多宽（em，按管线那档字号）：普通 Agent 泡里 3 个阶段一行放得下，4 个阶段折成 2 + 2、5 个折成 3 + 2 */
const MIN_COL_EM = 12

/** 三个下拉里的一个：壳 / 规划师底模 / 执行底模。样子同编排浮层的底模钮，菜单贴着钮浮在 body 上；
 *  只有一档可选就画成标签（不做成钮） */
function PlanPick({
  label,
  value,
  options,
  onPick
}: {
  label: string
  value: string
  options: Array<{ value: string; text: string }>
  onPick: (value: string) => void
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  if (options.length < 2) {
    return (
      <span className="orch-model plan-pick" data-static>
        <span className="plan-pick__label">{label}</span>
        {options[0]?.text ?? value}
      </span>
    )
  }
  const current = options.find((option) => option.value === value)?.text ?? value
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="orch-model plan-pick"
        data-switchable
        aria-haspopup="menu"
        aria-expanded={open}
        title={`换${label}（改了就是最终值）`}
        onClick={() => setOpen(true)}
      >
        <span className="plan-pick__label">{label}</span>
        {current}
        <ChevronDown size="0.8em" aria-hidden="true" />
      </button>
      {open ? (
        <AnchoredMenu anchorRef={ref} label={label} onClose={() => setOpen(false)}>
          {options.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={option.value === value}
                onClick={() => {
                  setOpen(false)
                  onPick(option.value)
                }}
              >
                <span className="anchored-menu__check" aria-hidden="true">
                  {option.value === value ? <Check size="1em" /> : null}
                </span>
                {option.text}
              </button>
            </li>
          ))}
        </AnchoredMenu>
      ) : null}
    </>
  )
}

/** 阶段管线：排法同编排浮层（左 → 右先 → 后，阶段下每行一只 subagent：小幽灵 + 短号 / 底模 / 要做什么）。
 *  泡里排不下就换行——过卡前要把全案看全，不横向滚。一行放几列按宽度算；换行后每行列数取均衡（5 个阶段 = 3 + 2，不是 4 + 1） */
function PlanPipe({ stages, model }: { stages: PlanStage[]; model: string }): React.JSX.Element {
  const ref = useRef<HTMLOListElement>(null)
  const [cols, setCols] = useState(stages.length)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = (): void => {
      const font = parseFloat(getComputedStyle(el).fontSize) || 11
      const fit = Math.max(1, Math.floor(el.clientWidth / (font * MIN_COL_EM)))
      const rows = Math.ceil(stages.length / fit)
      setCols(Math.ceil(stages.length / rows))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [stages.length])
  return (
    <ol
      ref={ref}
      className="orch-track plan-track"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      aria-label="阶段管线"
    >
      {stages.map((stage, index) => {
        const slot = index % cols
        const start = slot === 0
        const end = slot === cols - 1 || index === stages.length - 1
        return (
          <li
            key={stage.id}
            className="orch-col plan-stage"
            data-status="pending"
            data-start={start || undefined}
            data-end={end || undefined}
          >
            <header className="orch-col__head">
              <i className="orch-col__dot" aria-hidden="true" />
              <span className="orch-col__label">{stage.label}</span>
              <span className="orch-col__meta">
                第 {index + 1} 步 · {stage.workers.length} 只
              </span>
              {end ? null : <i className="orch-col__tail" aria-hidden="true" />}
            </header>
            <ul className="orch-col__workers">
              {stage.workers.map((worker) => (
                <li key={worker.name} className="orch-worker plan-row" data-status="waiting">
                  <i className="orch-worker__dot" aria-hidden="true" />
                  <span className="orch-worker__who">
                    <Ghost size="1.15em" strokeWidth={1.9} aria-hidden="true" />
                    {worker.name}
                  </span>
                  <span className="orch-model" title="底模">
                    {model}
                  </span>
                  <span className="orch-worker__activity">{worker.activity}</span>
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * 编排方案确认卡（Agent 气泡里的一张卡；《编排面》grill 定案「新核心件」，2026-12-06 九十五轮用户
 * 「任务编排气泡 一次只发一个任务的编排案 然后给 user approve 的；所以有允许 / 拒绝 / 修改意见的输入框」）。
 * 等你过卡时：卡头 + 目标 + 阶段管线 + 三个下拉（壳 / 规划师底模 / 执行底模，改了就是最终值）+ 允许 / 拒绝 / 修改意见；
 * 过完卡收成一行（已允许 · 已发车 / 已拒绝 / 已提意见），想重看方案点右边展开。
 * 确认 = 直接发车不反问；提意见 = 它改案重推下一版（新卡另起一条消息，这张收起）
 */
export function PlanBubble({ plan, kit }: { plan: MessagePlan; kit: PlanKit }): React.JSX.Element {
  const [showPlan, setShowPlan] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const resolved = plan.status !== 'pending'
  const workers = plan.stages.reduce((sum, stage) => sum + stage.workers.length, 0)
  const StatusIcon = plan.status === 'approved' ? Check : plan.status === 'rejected' ? X : Workflow

  /** 交出去之后这张卡就锁了；没交成才把钮放回来（比如连点两下，第二下会被数据源拒掉） */
  const respond = (decision: PlanDecision, comment?: string): void => {
    setBusy(true)
    void kit.onRespond(plan.id, decision, comment).then(
      () => undefined,
      () => setBusy(false)
    )
  }
  const pick = (patch: PlanPatch): void => {
    void kit.onPick(plan.id, patch).then(
      () => undefined,
      () => undefined
    )
  }
  const comment = note.trim() || undefined

  return (
    <section className="plan-bubble" data-status={plan.status} aria-label={`编排案：${plan.title}`}>
      <header className="plan-bubble__head">
        <StatusIcon size="1.05em" aria-hidden="true" />
        <span className="plan-bubble__kicker">{statusLabel[plan.status]}</span>
        <h3 className="plan-bubble__title">{plan.title}</h3>
        <span className="plan-bubble__ver">v{plan.version}</span>
        <span className="plan-bubble__meta">
          {plan.stages.length} 阶段 · {workers} 只 subagent
          {resolved && plan.resolvedAt ? ` · ${plan.resolvedAt}` : ''}
        </span>
        {resolved ? (
          <button
            type="button"
            className="plan-bubble__toggle"
            aria-expanded={showPlan}
            aria-label={showPlan ? '收起编排案' : '展开编排案'}
            onClick={() => setShowPlan((value) => !value)}
          >
            <ChevronDown size="0.95em" aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {resolved && plan.comment ? (
        <p className="plan-bubble__comment">
          {plan.status === 'revising' ? '你的意见' : '你附了一句'}：「{plan.comment}」
        </p>
      ) : null}
      {!resolved || showPlan ? (
        <div className="plan-bubble__body">
          <p className="plan-bubble__goal">{plan.goal}</p>
          {plan.changes?.length ? (
            <ul className="plan-bubble__changes" aria-label="这一版改了什么">
              {plan.changes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          <PlanPipe stages={plan.stages} model={plan.executorModel} />
          {resolved ? null : (
            <>
              <div className="plan-bubble__picks" role="group" aria-label="分派（改了就是最终值）">
                <PlanPick
                  label="壳"
                  value={plan.shellId}
                  options={kit.shells.map((shell) => ({ value: shell.id, text: shell.label }))}
                  onPick={(shellId) => pick({ shellId })}
                />
                <PlanPick
                  label="规划师"
                  value={plan.plannerModel}
                  options={kit.plannerModels.map((model) => ({ value: model, text: model }))}
                  onPick={(plannerModel) => pick({ plannerModel })}
                />
                <PlanPick
                  label="执行"
                  value={plan.executorModel}
                  options={kit.executorModels.map((model) => ({ value: model, text: model }))}
                  onPick={(executorModel) => pick({ executorModel })}
                />
              </div>
              {plan.history ? <p className="plan-bubble__history">{plan.history}</p> : null}
              <div className="plan-bubble__actions">
                <button
                  type="button"
                  className="plan-act plan-act--allow"
                  disabled={busy}
                  onClick={() => respond('approve', comment)}
                >
                  <Check size="0.95em" aria-hidden="true" />
                  允许
                </button>
                <button
                  type="button"
                  className="plan-act plan-act--deny"
                  disabled={busy}
                  onClick={() => respond('reject', comment)}
                >
                  <X size="0.95em" aria-hidden="true" />
                  拒绝
                </button>
                <form
                  className="plan-note"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (comment && !busy) respond('revise', comment)
                  }}
                >
                  <input
                    className="plan-note__input"
                    value={note}
                    placeholder="修改意见…"
                    aria-label="修改意见（回车发送）"
                    onChange={(event) => setNote(event.target.value)}
                    onKeyDown={(event) => {
                      // 中文输入法选字那一下的回车不算发送
                      if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
                    }}
                  />
                  <button
                    type="submit"
                    className="plan-note__send"
                    disabled={!comment || busy}
                    aria-label="发送修改意见"
                  >
                    <Send size="0.95em" aria-hidden="true" />
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  )
}
