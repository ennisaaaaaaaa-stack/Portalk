import { Check, ChevronDown, Ghost, Sword, Workflow } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  AgentRuntimeShellState,
  AgentRuntimeSnapshot,
  OrchestrationWorkflow,
  ShellRunStatus,
  StageDelivery,
  SubagentModelOption,
  SubagentWorker,
  WorkflowStage
} from '../../data/contracts/agentRuntime'
import { RefractionGlass } from '../primitives/RefractionGlass'
import { TickBar } from '../primitives/TickBar'
import { AnchoredMenu } from './AnchoredMenu'

const shellStatusLabel: Record<ShellRunStatus, string> = {
  running: '工作中',
  idle: '待机',
  sleep: '休眠',
  'gateway-error': '网关异常',
  stopped: '已停止'
}

/** 壳不在跑（或没活）的时候，浮层里那一句说明（去哪儿唤醒 = 右栏，这里不放停止 / 唤醒） */
const stallNote: Record<ShellRunStatus, string> = {
  running: '手上没有进行中的编排',
  idle: '壳在待机，排给它的活卡在开工前——右栏一键拉起后继续',
  sleep: '壳在休眠，没有进行中的编排',
  'gateway-error': '网关异常，没干完的活已挂起——重连后自动继续',
  stopped: '壳已停止，没干完的活已挂起——右栏一键拉起后继续'
}

/** 阶段表里还在场的 subagent（死 id 顺手滤掉） */
function stageWorkers(stage: WorkflowStage, workers: SubagentWorker[]): SubagentWorker[] {
  return stage.workerIds.map((id) => workers.find((worker) => worker.id === id)).filter(
    (worker): worker is SubagentWorker => worker !== undefined
  )
}

/** 壳的底模册。快照来自上一版数据源（热更新期间订阅可能还挂在旧实例上，内存态是旧形状）时壳上没有这一项——
 *  当空册子处理（底模只作标签、整壳钮禁用），别让一处缺字段把整棵树卸成黑屏（2026-12-06 九十三轮真窗黑屏） */
function rosterOf(shell: AgentRuntimeShellState): SubagentModelOption[] {
  return shell.models ?? []
}

/** 壳的状态标：休眠 = Zz，其余 = 状态点（颜色 / 动效走 data-status，同右栏） */
function ShellMark({ status }: { status: ShellRunStatus }): React.JSX.Element {
  return (
    <span className="orch-mark" data-status={status} aria-hidden="true">
      {status === 'sleep' ? <span className="orch-mark__zz">Zz</span> : <i className="orch-mark__dot" />}
    </span>
  )
}

/** 底模下拉的项（单独换 / 整壳一键共用）：勾在 current 那一档上 */
function ModelItems({
  models,
  current,
  onPick
}: {
  models: SubagentModelOption[]
  current: string | null
  onPick: (modelId: string) => void
}): React.JSX.Element {
  return (
    <>
      {models.map((model) => {
        const checked = model.label === current
        return (
          <li key={model.id}>
            <button type="button" role="menuitemradio" aria-checked={checked} onClick={() => onPick(model.id)}>
              <span className="anchored-menu__check" aria-hidden="true">
                {checked ? <Check size="1em" /> : null}
              </span>
              {model.label}
            </button>
          </li>
        )
      })}
    </>
  )
}

/** 一行 subagent：状态点 · 小幽灵 + 短号 · 底模（可换）· 掐断 · 在做什么 · 进度刻度。
 *  不写「分身 / 临时工」——不是所有 runtime 都区分这两种，一律一只小幽灵（2026-12-06 九十四轮用户） */
function WorkerRow({
  worker,
  models,
  onPickModel,
  onKill
}: {
  worker: SubagentWorker
  /** 这只壳的底模册；不足两项 = 换不了，底模只作标签 */
  models: SubagentModelOption[]
  onPickModel: (workerId: string, modelId: string) => void
  onKill: (workerId: string) => void
}): React.JSX.Element {
  const modelRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const switchable = worker.status !== 'done' && models.length > 1
  const who = `${worker.name} 号`
  return (
    <li className="orch-worker" data-status={worker.status}>
      <i className="orch-worker__dot" aria-hidden="true" />
      <span className="orch-worker__who">
        <Ghost size="1.15em" strokeWidth={1.9} aria-hidden="true" />
        {worker.name}
      </span>
      {switchable ? (
        <button
          ref={modelRef}
          type="button"
          className="orch-model"
          data-switchable
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={`换底模：${who}接下来跑在选定的底模上，手上的活不断`}
          onClick={() => setMenuOpen(true)}
        >
          {worker.model}
          <ChevronDown size="0.8em" aria-hidden="true" />
        </button>
      ) : (
        <span className="orch-model" title="底模">
          {worker.model}
        </span>
      )}
      {worker.status !== 'done' ? (
        <button
          type="button"
          className="orch-worker__kill"
          aria-label={`掐断 ${who}`}
          title={`掐断 ${who}（结束它的 session；它名下的一起撤）`}
          onClick={() => onKill(worker.id)}
        >
          <Sword size="0.95em" aria-hidden="true" />
        </button>
      ) : (
        <span className="orch-worker__flag" role="img" aria-label="已交付">
          <Check size="0.95em" aria-hidden="true" />
        </span>
      )}
      <span className="orch-worker__activity" title={worker.activity}>
        {worker.activity}
      </span>
      {worker.progress === null ? null : (
        <TickBar className="orch-worker__bar" value={worker.progress} label={`${who}的进度`} />
      )}
      {menuOpen ? (
        <AnchoredMenu anchorRef={modelRef} label={`${who} subagent 的底模`} onClose={() => setMenuOpen(false)}>
          <ModelItems models={models} current={worker.model} onPick={(modelId) => {
            setMenuOpen(false)
            onPickModel(worker.id, modelId)
          }} />
        </AnchoredMenu>
      ) : null}
    </li>
  )
}

/** 交付留档的一行（阶段收工时谁在这儿干了什么）：定格的档，不跟着那只 subagent 现在的状态走，没有掐断 / 换底模 */
function DeliveredRow({ entry }: { entry: StageDelivery }): React.JSX.Element {
  return (
    <li className="orch-worker" data-status="done" data-delivered>
      <i className="orch-worker__dot" aria-hidden="true" />
      <span className="orch-worker__who">
        <Ghost size="1.15em" strokeWidth={1.9} aria-hidden="true" />
        {entry.name}
      </span>
      <span className="orch-model" title="底模">
        {entry.model}
      </span>
      <span className="orch-worker__flag" role="img" aria-label="已交付">
        <Check size="0.95em" aria-hidden="true" />
      </span>
      <span className="orch-worker__activity" title={entry.activity}>
        {entry.activity}
      </span>
    </li>
  )
}

/** 阶段列：表头（状态点 + 阶段名 + 一句态）+ 这个阶段上的 subagent */
function StageColumn({
  stage,
  models,
  workers,
  last,
  alert,
  onPickModel,
  onKill
}: {
  stage: WorkflowStage
  models: SubagentModelOption[]
  workers: SubagentWorker[]
  last: boolean
  /** 卡住算不算异常（被掐空 / 壳网关异常）：算 = 红；壳只是待机 / 休眠 / 被停 = 灰，不喊狼 */
  alert: boolean
  onPickModel: (workerId: string, modelId: string) => void
  onKill: (workerId: string) => void
}): React.JSX.Element {
  // 已交付的阶段：先画交付留档（收工时谁在这儿干了什么——人去了下一阶段，这儿只剩这句档），
  // 再画还挂在册上的（出厂态的已交付阶段没有留档，照现状画）
  const records = stage.status === 'done' ? (stage.delivered ?? []) : []
  const recorded = new Set(records.map((entry) => entry.id))
  const list = stageWorkers(stage, workers).filter((worker) => !recorded.has(worker.id))
  const working = list.filter((worker) => worker.status === 'working').length
  // 已交付 = 做了什么；进行中 = 在做什么；排队 / 卡住 = 没做什么（卡住有备注就说备注）
  const meta =
    stage.status === 'done'
      ? '已交付'
      : stage.status === 'active'
        ? working > 0
          ? `${working} 在工作`
          : '进行中'
        : stage.status === 'pending'
          ? list.length > 0
            ? `排队 · ${list.length} 只待命`
            : '排队'
          : (stage.note ?? '卡住')
  const blank =
    stage.status === 'pending' ? '还没排人' : stage.status === 'done' ? '这一阶段没有挂 subagent' : stage.note ?? '没有人'
  return (
    <li
      className="orch-col"
      data-status={stage.status}
      data-alert={alert || undefined}
      aria-current={stage.status === 'active' ? 'step' : undefined}
    >
      <header className="orch-col__head">
        <i className="orch-col__dot" aria-hidden="true" />
        <span className="orch-col__label">{stage.label}</span>
        <span className="orch-col__meta">{meta}</span>
        {!last ? <i className="orch-col__tail" aria-hidden="true" /> : null}
      </header>
      {records.length > 0 || list.length > 0 ? (
        <ul className="orch-col__workers">
          {records.map((entry) => (
            <DeliveredRow key={entry.id} entry={entry} />
          ))}
          {list.map((worker) => (
            <WorkerRow key={worker.id} worker={worker} models={models} onPickModel={onPickModel} onKill={onKill} />
          ))}
        </ul>
      ) : (
        <p className="orch-col__none">{blank}</p>
      )}
    </li>
  )
}

/** 一条工作流：标题行 + 横向的阶段管线（左 → 右 = 先 → 后；长了横向滚） */
function FlowBlock({
  workflow,
  models,
  workers,
  shellAlert,
  onPickModel,
  onKill
}: {
  workflow: OrchestrationWorkflow
  models: SubagentModelOption[]
  workers: SubagentWorker[]
  /** 壳网关异常：它的卡住都算异常 */
  shellAlert?: boolean
  onPickModel: (workerId: string, modelId: string) => void
  onKill: (workerId: string) => void
}): React.JSX.Element {
  const total = workflow.stages.length
  const done = workflow.stages.filter((stage) => stage.status === 'done').length
  return (
    <section className="orch-flow" aria-label={workflow.title}>
      <header className="orch-flow__head">
        <h3 className="orch-flow__title" title={workflow.title}>
          {workflow.title}
        </h3>
        <span className="orch-flow__meta">
          {workflow.startedAt ? `${workflow.startedAt} 发车 · ` : ''}
          {done}/{total} 阶段
        </span>
        <TickBar
          className="orch-flow__ticks"
          size="coarse"
          ticks={Math.max(total, 1)}
          value={total > 0 ? done / total : 0}
          label={`${done}/${total} 阶段`}
        />
      </header>
      <div className="orch-pipe">
        <ol className="orch-track">
          {workflow.stages.map((stage, index) => (
            <StageColumn
              key={stage.id}
              stage={stage}
              models={models}
              workers={workers}
              last={index === total - 1}
              alert={stage.note !== undefined || shellAlert === true}
              onPickModel={onPickModel}
              onKill={onKill}
            />
          ))}
        </ol>
      </div>
    </section>
  )
}

/** 整壳一键换底模的钮（浮层表头右端）：名下在册的 subagent 全换过去，之后新拉起的也用它 */
function ShellModelButton({
  shell,
  workers,
  onPick
}: {
  shell: AgentRuntimeShellState
  workers: SubagentWorker[]
  onPick: (modelId: string) => void
}): React.JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const models = rosterOf(shell)
  const live = workers.filter((worker) => worker.status !== 'done')
  const labels = new Set(live.map((worker) => worker.model))
  const current = labels.size === 1 ? ([...labels][0] ?? null) : null
  const text = live.length === 0 ? '没有在册的 subagent' : current === null ? '底模不一' : `全部 ${current}`
  const disabled = live.length === 0 || models.length < 2
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="orch-model orch-model--bulk"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        title="整壳一键换底模：这只壳名下的 subagent 全部换过去，之后新拉起的也用它"
        onClick={() => setOpen(true)}
      >
        {text}
        {disabled ? null : <ChevronDown size="0.8em" aria-hidden="true" />}
      </button>
      {open ? (
        <AnchoredMenu anchorRef={ref} label={`${shell.label} 名下全部 subagent 的底模`} onClose={() => setOpen(false)}>
          <ModelItems
            models={models}
            current={current}
            onPick={(modelId) => {
              setOpen(false)
              onPick(modelId)
            }}
          />
        </AnchoredMenu>
      ) : null}
    </>
  )
}

/** 浮层离条多远（px） */
const POP_GAP = 8
/** 浮层离视口边至少多远（px） */
const POP_MARGIN = 12

/**
 * 编排条（输入坞上方，《编排面》§7 的任务书小窗；2026-12-06 用户「输入栏上方一个可展开的编排可视化」）。
 * 九十三轮重排（用户「壳组件只要一个按钮就够了，下拉可以选择」「排版有一点局促…横向竖向都可以有滚动条」
 * 「能清晰呈现每个壳当前后台跑了多少个任务，有多少 subagent 在工作，进度如何，做了什么，在做什么，没做什么」
 * 「可以随时掐断任何一个 subagent；掐断 shell 不放这里，右上角已经有了」）。
 * 九十四轮（用户「一次只显示一个 shell 的编排，点 shell 名字下拉可以选择和切换 shell 看编排。但不是一次性看全部」
 * 「不需要中文注明是临时工还是分身，分身都用小 ghost 符号…都可以单独切换」）：
 * - 条 = 一行：「编排」+ 选中那只壳的摘要 + 壳钮（下拉切换看哪只壳；一次只看一只）。材质 = 输入坞同一块折射玻璃。
 * - 展开 = 浮层（挂在 body 上、贴在条的正上方，不挤对话区）：表头 = 这只壳（状态标 / 名字 / 状态 / 任务数 /
 *   在工作数 / 阶段进度 / 整壳换底模）+ 图例；下面每条工作流是一条横向的阶段管线——左 → 右先 → 后，每个阶段一列、
 *   名下 subagent 一行一只（小幽灵 + 短号 / 底模钮 / 掐断 / 在做什么 / 进度）。
 *   浮层定高、内容竖向滚，管线长了横向滚。
 * 壳的停止 / 唤醒不在这儿（右栏已有，不重复）。
 */
export function OrchestrationStrip({
  snapshot,
  onKillWorker,
  onSetWorkerModel,
  onSetShellWorkerModel
}: {
  snapshot: AgentRuntimeSnapshot
  /** 掐断一个 subagent */
  onKillWorker: (workerId: string) => void
  /** 单独换一只 subagent 的底模 */
  onSetWorkerModel: (workerId: string, modelId: string) => void
  /** 整壳一键换底模 */
  onSetShellWorkerModel: (shellId: string, modelId: string) => void
}): React.JSX.Element | null {
  const { shells, workers, workflows } = snapshot
  const [open, setOpen] = useState(false)
  // 看哪只壳（一次只看一只）
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [shellMenu, setShellMenu] = useState(false)
  const [pop, setPop] = useState<{
    left: number
    bottom: number
    width: number
    veilLeft: number
    veilWidth: number
    veilHeight: number
  } | null>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const shellBtnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // 上一次写出去的定位（place 比对用）
  const popRef = useRef<{ left: number; bottom: number; width: number; veilLeft: number; veilWidth: number; veilHeight: number } | null>(null)
  const popId = useId()
  // 没有任何工作流 = 没任务进行，整条不弹（组件里判）。早退要放在全部 hook 之后
  const empty = shells.length === 0 || workflows.length === 0

  // 没选过 / 选的那只已经不在了：落在第一只有活儿的壳上（都没有就第一只）
  const picked =
    (pickedId ? shells.find((shell) => shell.id === pickedId) : undefined) ??
    shells.find((shell) => workflows.some((workflow) => workflow.shellId === shell.id)) ??
    shells[0]
  const flows = picked ? workflows.filter((workflow) => workflow.shellId === picked.id) : []
  const own = picked ? workers.filter((worker) => worker.shellId === picked.id) : []
  const working = own.filter((worker) => worker.status === 'working').length
  const waiting = own.filter((worker) => worker.status === 'waiting').length
  const stages = flows.flatMap((flow) => flow.stages)
  const done = stages.filter((stage) => stage.status === 'done').length

  /** 浮层贴条：横向居中于条，宽 = 视口的 62%（封顶 66rem × 字号倍率），不超出对话栏的宽——不去压左右两栏；
   *  排不下就在里头滚。遮罩 = 对话栏里条以上的那一块：点它 = 收起。左右两栏和下面的输入坞不盖——壳的停止 / 唤醒
   *  在右栏，浮层开着也要能点；输入坞里也照样能打字 */
  const place = useCallback((): void => {
    const anchor = anchorRef.current
    if (!anchor) return
    const root = getComputedStyle(document.documentElement)
    const rootFont = parseFloat(root.fontSize) || 16
    const fontScale = Number(root.getPropertyValue('--orbit-font-scale')) || 1
    const rect = anchor.getBoundingClientRect()
    // 对话栏 = 条所在的 footer（.composer-shell）
    const column = anchor.closest('.composer-shell')?.getBoundingClientRect()
    const columnW = column?.width ?? window.innerWidth
    const width = Math.min(
      window.innerWidth * 0.62,
      66 * rootFont * fontScale,
      columnW - POP_MARGIN * 2,
      window.innerWidth - POP_MARGIN * 2
    )
    const next = {
      left: Math.min(Math.max(POP_MARGIN, rect.left + rect.width / 2 - width / 2), window.innerWidth - POP_MARGIN - width),
      bottom: window.innerHeight - rect.top + POP_GAP,
      width,
      veilLeft: column?.left ?? 0,
      veilWidth: columnW,
      veilHeight: Math.max(0, rect.top - POP_GAP)
    }
    // 位置没变就不动状态：祖先们各挂了一个 ResizeObserver，打开那一刻各回调一次，别白重渲染整份浮层
    const prev = popRef.current
    if (prev && (Object.keys(next) as (keyof typeof next)[]).every((key) => prev[key] === next[key])) return
    popRef.current = next
    setPop(next)
  }, [])

  useLayoutEffect(() => {
    if (!open) return undefined
    place()
    // 条挪了（输入坞长高 / 窗口缩放 / 版面重排）浮层跟着挪：盯着条和它一路往上的祖先的尺寸
    const onResize = (): void => place()
    window.addEventListener('resize', onResize)
    const observers: ResizeObserver[] = []
    for (let node: HTMLElement | null = anchorRef.current; node && node !== document.body; node = node.parentElement) {
      const observer = new ResizeObserver(place)
      observer.observe(node)
      observers.push(observer)
    }
    return () => {
      window.removeEventListener('resize', onResize)
      for (const observer of observers) observer.disconnect()
    }
  }, [open, place])

  // 焦点进浮层（键盘用户接着 Tab 就是第一只 subagent 的底模钮 / 掐断钮）；要等定位那一帧过完，藏着的元素聚不了焦
  const placed = pop !== null
  useEffect(() => {
    if (open && placed) panelRef.current?.focus()
  }, [open, placed])

  const close = (): void => {
    setOpen(false)
    setShellMenu(false)
    if (toggleRef.current?.isConnected) toggleRef.current.focus()
  }

  if (empty || !picked) return null

  const pickShell = (shellId: string): void => {
    setPickedId(shellId)
    setShellMenu(false)
    setOpen(true)
  }

  return (
    <>
      <div className="orchestration" ref={anchorRef} data-open={open || undefined}>
        <RefractionGlass
          className="orchestration__bar"
          radius={17}
          displace={0}
          saturation={1.22}
          distortionScale={-90}
          greenOffset={10}
          blueOffset={20}
          borderWidth={0.28}
        >
          <button
            ref={toggleRef}
            type="button"
            className="orchestration__toggle"
            aria-expanded={open}
            aria-controls={popId}
            onClick={() => (open ? close() : setOpen(true))}
          >
            <Workflow size="1.1em" aria-hidden="true" />
            <span className="orchestration__heading">编排</span>
            <span className="orchestration__summary">
              {flows.length} 个任务 · {working} 个 subagent 在工作
            </span>
            <ChevronDown size="0.85em" className="orchestration__chevron" aria-hidden="true" />
          </button>
          <button
            ref={shellBtnRef}
            type="button"
            className="orch-shell"
            data-status={picked.status}
            aria-haspopup="menu"
            aria-expanded={shellMenu}
            aria-label={`看哪只壳的编排（现在是 ${picked.label}）`}
            title="切换看哪只壳的编排"
            onClick={() => setShellMenu(true)}
          >
            <ShellMark status={picked.status} />
            <span className="orch-shell__name">{picked.label}</span>
            <ChevronDown size="0.8em" aria-hidden="true" />
          </button>
          {shellMenu ? (
            <AnchoredMenu anchorRef={shellBtnRef} label="看哪只壳的编排" onClose={() => setShellMenu(false)}>
              {shells.map((shell) => {
                const shellFlows = workflows.filter((workflow) => workflow.shellId === shell.id).length
                const shellWorking = workers.filter(
                  (worker) => worker.shellId === shell.id && worker.status === 'working'
                ).length
                const checked = shell.id === picked.id
                return (
                  <li key={shell.id}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={checked}
                      onClick={() => pickShell(shell.id)}
                    >
                      <span className="anchored-menu__check" aria-hidden="true">
                        {checked ? <Check size="1em" /> : null}
                      </span>
                      <ShellMark status={shell.status} />
                      {shell.label}
                      <span className="anchored-menu__meta">
                        {shellStatusLabel[shell.status]}
                        {shellFlows > 0 ? ` · ${shellFlows} 个任务 · ${shellWorking} 在工作` : ''}
                      </span>
                    </button>
                  </li>
                )
              })}
            </AnchoredMenu>
          ) : null}
        </RefractionGlass>
      </div>
      {open
        ? createPortal(
            <>
              <div
                className="orch-pop__veil"
                style={pop ? { left: pop.veilLeft, width: pop.veilWidth, height: pop.veilHeight } : { height: 0 }}
                onClick={close}
              />
              <div
                className="orch-pop"
                id={popId}
                style={pop ? { left: pop.left, bottom: pop.bottom, width: pop.width } : { visibility: 'hidden' }}
              >
                <RefractionGlass
                  className="orch-pop__glass"
                  radius={20}
                  displace={0}
                  saturation={1.22}
                  distortionScale={-90}
                  greenOffset={10}
                  blueOffset={20}
                  borderWidth={0.28}
                >
                  <div
                    ref={panelRef}
                    className="orch-pop__panel"
                    role="dialog"
                    aria-label="编排详情"
                    tabIndex={-1}
                    onKeyDown={(event) => {
                      // 菜单自己的 Esc 在菜单里就拦下了（只关菜单）；走到这儿 = 关浮层
                      if (event.key === 'Escape') close()
                    }}
                  >
                    <header className="orch-pop__head">
                      <ShellMark status={picked.status} />
                      <h2 className="orch-pop__title">{picked.label}</h2>
                      <span className="orch-pop__status" data-status={picked.status}>
                        {shellStatusLabel[picked.status]}
                      </span>
                      <span className="orch-pop__meta">
                        {flows.length} 个任务 · {working} 个 subagent 在工作
                        {waiting > 0 ? ` · ${waiting} 待命` : ''} · 阶段 {done}/{stages.length}
                      </span>
                      <ShellModelButton
                        shell={picked}
                        workers={own}
                        onPick={(modelId) => onSetShellWorkerModel(picked.id, modelId)}
                      />
                      <span className="orch-pop__legend" aria-hidden="true">
                        <i className="orch-legend__dot" data-status="working" />
                        在工作
                        <i className="orch-legend__dot" data-status="waiting" />
                        待命 / 排队
                        <i className="orch-legend__dot" data-status="done" />
                        已交付
                        <i className="orch-legend__dot" data-status="blocked" />
                        卡住（异常）
                      </span>
                    </header>
                    <div className="orch-pop__body">
                      <section className="orch-shell-sec" data-status={picked.status} aria-label={`${picked.label} 的编排`}>
                        {picked.status !== 'running' ? <p className="orch-shell-note">{stallNote[picked.status]}</p> : null}
                        {flows.length > 0 ? (
                          flows.map((workflow) => (
                            <FlowBlock
                              key={workflow.id}
                              workflow={workflow}
                              models={rosterOf(picked)}
                              workers={workers}
                              shellAlert={picked.status === 'gateway-error'}
                              onPickModel={onSetWorkerModel}
                              onKill={onKillWorker}
                            />
                          ))
                        ) : (
                          <p className="orchestration__empty">{stallNote[picked.status]}</p>
                        )}
                      </section>
                    </div>
                  </div>
                </RefractionGlass>
              </div>
            </>,
            document.body
          )
        : null}
    </>
  )
}
