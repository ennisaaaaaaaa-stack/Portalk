import demoRuntime from '../fixtures/agentRuntime.demo.json'
import type {
  AgentRuntimeDataSource,
  AgentRuntimeSnapshot,
  OrchestrationWorkflow,
  ShellRunStatus,
  SubagentWorker,
  WorkflowStage
} from '../contracts/agentRuntime'

/**
 * Mock 实时数据源：项目首个 push 型源，内存态为唯一事实源。
 * 首个监听者 subscribe 时启动 tick 定时器驱动模拟节拍（进度爬行 / 在做什么轮换 /
 * todo 推进 / 临时工生灭 / 托管壳额度漂移 / 工作流按阶段推进），有变化才通知监听器，UI 重拉快照；
 * 全部退订即停表。将来接真运行时（Hermes WS / IPC 桥）只换本文件，UI 零改动。
 */
let state: AgentRuntimeSnapshot | null = null
const listeners = new Set<() => void>()
let timer: number | null = null

const TICK_MS = 1400

function ensureState(): AgentRuntimeSnapshot {
  if (!state) {
    state = structuredClone(demoRuntime) as AgentRuntimeSnapshot
    // 各壳的短号从出厂态在册的最大号起算（之后只增不减，见 nextCode）——得在有人被掐掉之前就记下，
    // 不然掐掉「02」时它已经不在册，起算点落在 01，接手的又拿 02
    for (const shell of state.shells) {
      const codes = state.workers.filter((w) => w.shellId === shell.id).map((w) => Number(w.name)).filter((n) => Number.isFinite(n))
      codeSeq.set(shell.id, codes.length > 0 ? Math.max(...codes) : 0)
    }
  }
  return state
}

/* ---------- 模拟节拍素材池（仅 mock 演示用；真数据源无此段） ---------- */

/** 分身的活动轮换池：键 = worker id @ 阶段 id（同一只分身在不同阶段说的话不一样） */
const cloneActivities: Record<string, string[]> = {
  'worker-clone-1@wf-report-organize': ['整理行业报告 · 第2章', '比对第1章数据口径', '起草第3章大纲'],
  'worker-clone-5@wf-report-organize': ['汇总访谈要点成纪要', '归并访谈编码表', '核对纪要引文'],
  'worker-clone-3@wf-report-draft': ['起草第1章初稿', '起草第2章初稿', '补写执行建议清单'],
  'worker-clone-2@wf-pricing-watch': ['盯竞品定价页变动', '归档今日竞品截图', '汇总竞品动态差异'],
  'worker-clone-4@wf-pricing-compare': ['跑竞品价格比对脚本', '拉平两家的规格口径', '补竞品评价样本']
}

/** 阶段的通用句式（fixture 里没排人的阶段：分身领下一件事进来时从这儿挑一句） */
const stageLines: Record<string, string[]> = {
  'wf-report-draft': ['起草第1章初稿', '起草第2章初稿', '补写执行建议清单'],
  'wf-report-review': ['审校数据口径', '核对来源与引用'],
  'wf-report-deliver': ['折交接块 · 回投对话 session', '整理交付清单'],
  'wf-pricing-brief': ['出竞品简报初稿', '给竞品简报配图'],
  'wf-scaffold-build': ['搭周报模板骨架', '写模板渲染函数'],
  'wf-scaffold-test': ['跑模板自检', '补边界用例'],
  'wf-validator-build': ['写依赖图校验器', '补 depends_on 环检测'],
  'wf-validator-test': ['跑突变测试', '核对被咬结果']
}

/** 一个阶段的活有哪几句（三处取并集）：阶段的通用句式 + 各只分身在它这里的轮换句 + 出厂时挂在这里的临时工各自的活。
 *  临时工挂进某个阶段时从这儿领一句没人说的——卡上不写「临时工」之后（九十四轮），阶段里冒出别的阶段 / 别的工作流的活
 *  读着就像派错了（2026-12-07 真快放才跑到：以前是从整只壳的杂活池里随机领；只查通用句式表的话，表里没条目的阶段还会漏） */
function stagePool(stageId: string): string[] {
  const own = Object.entries(cloneActivities)
    .filter(([key]) => key.endsWith(`@${stageId}`))
    .flatMap(([, lines]) => lines)
  const seeded = demoRuntime.workflows.flatMap((flow) => flow.stages).find((stage) => stage.id === stageId)?.workerIds ?? []
  const temps = demoRuntime.workers.filter((worker) => seeded.includes(worker.id) && worker.kind === 'temp')
  return [...new Set([...own, ...(stageLines[stageId] ?? []), ...temps.map((worker) => worker.activity)])]
}

/** 壳不在跑的时候，它上面待命的 subagent 说的一句话（按壳的状态） */
const stallReason: Record<ShellRunStatus, string> = {
  running: '',
  idle: '壳待机',
  sleep: '壳休眠',
  'gateway-error': '网关异常',
  stopped: '壳已停止'
}

/** 不计进度的 subagent（盯盘 / 待命这类没有量化产出的活）：开工也不给进度，阶段靠别人收工 */
const openEnded = new Set(['worker-clone-2'])

/** 临时工任务池（拉起新临时工时抽取） */
const tempTasks = [
  '抓取小红书评论样本',
  '汇总访谈要点',
  '清洗账本事件表',
  '抓取竞品评价页',
  '备份会话快照',
  '跑竞品价格比对'
]

/** 临时工底模：轻档基座（分身用 GLM-5.3，见 fixture） */
const TEMP_MODEL = 'GLM-5.3-Air'

/** todo 计划池（全部清完后换下一份，演示常青） */
const todoPlans: string[][] = [
  ['梳理行业报告核心观点', '起草回复建议稿', '整理本周竞品动态简报', '规划下周实验清单', '归档 10 月账本事件'],
  ['校准额度仪表数据面', '复盘周二编排超时', '补齐分身叁的素材包', '起草周报骨架', '清点临时工工时'],
  ['复核第2章数据口径', '给竞品简报配图', '回填访谈编码表', '整理下期主题候选']
]

/** 新拉起的 subagent 的 id 序号从 100 起：fixture 里已经有 1–5，接着数会撞 id——阶段按 id 认人，撞了撤场时会把
 *  同 id 的另一只一起带走（原 mock 就有这个潜伏 bug，2026-12-06 加阶段语义后才暴露） */
let tempSeq = 100
/** 新拉起的 subagent 的显示代号：这只壳名下发到几号了（只增不减——撤场的号不回收，不然掐掉「02」接手的还叫「02」，
 *  读着像没掐掉）。两位短号，标在小幽灵后面（2026-12-06 九十四轮用户「不需要中文注明是临时工还是分身，
 *  分身都用小 ghost 符号」）；起算 = 在册的最大号（出厂态 01–10），之后一直往上数 */
const codeSeq = new Map<string, number>()
function nextCode(s: AgentRuntimeSnapshot, shellId: string): string {
  const inRoster = s.workers.filter((w) => w.shellId === shellId).map((w) => Number(w.name)).filter((n) => Number.isFinite(n))
  const next = Math.max(codeSeq.get(shellId) ?? 0, ...inRoster) + 1
  codeSeq.set(shellId, next)
  return String(next).padStart(2, '0')
}
/** 给新拉起的临时工挑一句话的池子：这只壳名下在册（没交付）的临时工手上那几句先避开——同一个阶段两只临时工
 *  干同一件事，读着像重派了（2026-12-06 九十三轮 QA 快放看到：比对阶段两只都在「抓取竞品评价页」）；都占着就放开挑 */
function freshTasks(s: AgentRuntimeSnapshot, shellId: string): string[] {
  const taken = new Set(
    s.workers.filter((w) => w.kind === 'temp' && w.shellId === shellId && w.status !== 'done').map((w) => w.activity)
  )
  const free = tempTasks.filter((line) => !taken.has(line))
  return free.length > 0 ? free : tempTasks
}
let planSeq = 0
/** done 临时工的撤场倒计时（tick 数；干完即撤，给"已完成"留 2-3 拍可见） */
const tempRemoval = new Map<string, number>()
/** 整条交付的工作流再留几拍就回到出厂形态 */
const FINISHED_HOLD = 4
const finishedTicks = new Map<string, number>()
/** 壳停住时各 subagent 手上那句话（按 worker id）：壳回到 running、卡住的阶段重新开工时还回去——接着原来那件事干。
 *  不存的话临时工恢复 working 之后一直挂着「待命 · 壳已停止…」（它带着自己的任务，换句逻辑不碰它），
 *  分身则被当成领了新差事重新抽一句（2026-12-06 九十二轮 QA 看到） */
const parkedActivity = new Map<string, string>()
/** 换过的底模：modelOverrides = 单独换的（worker id → model id）；shellModels = 整壳一键换的（shell id → model id），
 *  之后这只壳新拉起的临时工也用它（2026-12-06 九十三轮用户「分身底模是要可以切换的，可以单独选也可以一键选一个壳的全部
 *  subagent」）。回收重置时单独换过的照旧保留——换底模是用户的决定，不随演示重置飘走 */
const modelOverrides = new Map<string, string>()
const shellModels = new Map<string, string>()
/** 底模展示名：模型册里查不到（册子改了 / 没这一项）就落回兜底 */
function modelLabel(shellId: string, modelId: string | undefined, fallback: string): string {
  const shell = state?.shells.find((item) => item.id === shellId)
  return (modelId && shell?.models.find((item) => item.id === modelId)?.label) || fallback
}
/** 被掐空了的阶段（stage id）：原 subagent 全被掐断——阶段卡住等重新派活，不算收工（不然掐掉干活的那只 = 阶段白拿
 *  一个 done）；壳在跑的话 RESPAWN_AFTER 拍后拉一只新临时工接手（runtime 发现 subagent 没了会补派） */
const RESPAWN_AFTER = 5
const KILLED_NOTE = '原 subagent 已被掐断，等重新派活'
const starved = new Map<string, { left: number; activity: string; shellId: string }>()
/** 掐断时留下的「那句话」：去掉交付尾巴，也去掉「接手 · 」前缀——接手的临时工再被掐，下一只别叠成「接手 · 接手 · …」
 *  （2026-12-06 九十三轮 QA 连掐两次看到） */
function handoffLine(activity: string): string {
  return activity.replace(/^(?:接手 · )+/, '').replace(/ · 已交付$/, '')
}
/** 往阶段的交付留档里记一行（同一只只记一次）。谁一交付就记——临时工交付完两拍就撤，等不到阶段收工再记，
 *  它那份活就留不下（2026-12-06 九十三轮 QA 看到：整理阶段少了 临时工-01） */
function recordDelivery(stage: WorkflowStage, worker: SubagentWorker): void {
  if ((stage.delivered ?? []).some((entry) => entry.id === worker.id)) return
  stage.delivered = [
    ...(stage.delivered ?? []),
    { id: worker.id, name: worker.name, model: worker.model, activity: handoffLine(worker.activity) }
  ]
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

/* ---------- 工作流的阶段语义 ---------- */

/** 按 id 找阶段 */
function findStage(s: AgentRuntimeSnapshot, stageId: string): WorkflowStage | undefined {
  for (const workflow of s.workflows) {
    const stage = workflow.stages.find((item) => item.id === stageId)
    if (stage) return stage
  }
  return undefined
}

/** 这只 subagent 此刻挂在哪个阶段 */
function stageOfWorker(s: AgentRuntimeSnapshot, workerId: string): WorkflowStage | undefined {
  for (const workflow of s.workflows) {
    for (const stage of workflow.stages) {
      if (stage.workerIds.includes(workerId)) return stage
    }
  }
  return undefined
}

/** 阶段里还在场的 subagent；workerIds 里的死 id（临时工撤场留下的）顺手摘掉 */
function liveWorkers(s: AgentRuntimeSnapshot, stage: WorkflowStage): SubagentWorker[] {
  const alive = s.workers.filter((worker) => stage.workerIds.includes(worker.id))
  if (alive.length !== stage.workerIds.length) stage.workerIds = alive.map((worker) => worker.id)
  return alive
}

/** 进了新阶段说的一句话：临时工带着自己的任务不换（拉起时已按所在阶段的池领过）；分身从自己在这个阶段的池里挑，没登记就用阶段的通用句式。
 *  used = 这一批里已经有人说过的话（同一阶段几只分身别撞同一句） */
function activityFor(worker: SubagentWorker, stage: WorkflowStage, used: Set<string>): string {
  if (worker.kind !== 'clone') return worker.activity
  const lines = cloneActivities[`${worker.id}@${stage.id}`] ?? stageLines[stage.id]
  if (!lines) return `${stage.label} · 进行中`
  const others = lines.filter((line) => line !== worker.activity && !used.has(line))
  const fresh = others.length > 0 ? others : lines.filter((line) => line !== worker.activity)
  const text = fresh.length > 0 ? pick(fresh) : lines[0]
  used.add(text)
  return text
}

/** 阶段开工：领下一件事进来的分身（carried）+ 阶段里已经待命的都转 working */
function openStage(s: AgentRuntimeSnapshot, stage: WorkflowStage, carried: SubagentWorker[]): void {
  stage.status = 'active'
  for (const worker of carried) {
    if (!stage.workerIds.includes(worker.id)) stage.workerIds.push(worker.id)
  }
  const said = new Set<string>()
  for (const id of stage.workerIds) {
    const worker = s.workers.find((item) => item.id === id)
    if (!worker || (worker.status !== 'waiting' && !carried.includes(worker))) continue
    worker.status = 'working'
    // 领下一件事 = 从头来；没进度的（待命那种）给个起点，盯盘的照旧不计
    if (carried.includes(worker) || (worker.progress === null && !openEnded.has(worker.id))) {
      worker.progress = 0.05 + Math.random() * 0.1
    }
    // 壳唤醒接着干：卡住前那句话还回去；领下一件事的（carried）和本来就待命的照常领一句
    const parked = carried.includes(worker) ? undefined : parkedActivity.get(worker.id)
    if (parked !== undefined) {
      parkedActivity.delete(worker.id)
      worker.activity = parked
    } else {
      worker.activity = activityFor(worker, stage, said)
    }
  }
}

/** 壳的状态 ↔ 阶段状态对齐：壳不在跑，它上面的 active 阶段卡住、干活的转待命；壳回到 running，卡住的阶段重新开工 */
function alignStages(s: AgentRuntimeSnapshot): boolean {
  let dirty = false
  for (const workflow of s.workflows) {
    const shell = s.shells.find((item) => item.id === workflow.shellId)
    const running = shell?.status === 'running'
    for (const stage of workflow.stages) {
      // 被掐空的阶段只等补人：壳回 running 也不开工（没人可开），壳停了也不改它的备注
      if (starved.has(stage.id)) continue
      if (stage.status === 'active' && !running) {
        stage.status = 'blocked'
        const reason = stallReason[shell?.status ?? 'stopped']
        for (const worker of liveWorkers(s, stage)) {
          if (worker.status !== 'working') continue
          parkedActivity.set(worker.id, worker.activity)
          worker.status = 'waiting'
          worker.activity = `待命 · ${reason}，等唤醒后继续`
        }
        dirty = true
      } else if (stage.status === 'blocked' && running) {
        openStage(s, stage, [])
        dirty = true
      }
    }
  }
  return dirty
}

/** 整条交付后回到出厂形态：阶段表照 fixture 重铺；撤了的临时工从 fixture 复活，各只的状态 / 活动复位（换过的底模保留） */
function recycle(s: AgentRuntimeSnapshot, workflow: OrchestrationWorkflow): void {
  const origin = demoRuntime.workflows.find((item) => item.id === workflow.id)
  if (!origin) return
  for (const stage of workflow.stages) starved.delete(stage.id)
  workflow.stages = structuredClone(origin.stages) as WorkflowStage[]
  const shellDefault = shellModels.get(workflow.shellId)
  for (const id of new Set(workflow.stages.flatMap((stage) => stage.workerIds))) {
    const seed = demoRuntime.workers.find((item) => item.id === id)
    if (!seed) continue
    const worker = s.workers.find((item) => item.id === id)
    if (worker) {
      worker.status = seed.status as SubagentWorker['status']
      worker.progress = seed.progress
      worker.activity = seed.activity
    } else {
      s.workers.push(structuredClone(seed) as SubagentWorker)
    }
    const revived = s.workers.find((item) => item.id === id)
    if (revived) revived.model = modelLabel(workflow.shellId, modelOverrides.get(id) ?? shellDefault, seed.model)
    tempRemoval.delete(id)
    parkedActivity.delete(id)
  }
}

/** 阶段推进（每拍）：先对齐壳状态；active 阶段的 subagent 全部交付 → 阶段 done，分身领下一件事进下一个阶段；
 *  整条交付的留 FINISHED_HOLD 拍再回收（演示常青） */
function advanceWorkflows(s: AgentRuntimeSnapshot): boolean {
  let dirty = alignStages(s)
  for (const workflow of s.workflows) {
    const running = s.shells.find((item) => item.id === workflow.shellId)?.status === 'running'
    for (const stage of workflow.stages) {
      // 被掐空的阶段不算收工（见 starved）
      if (stage.status !== 'active' || starved.has(stage.id)) continue
      let workers = liveWorkers(s, stage)
      // 阶段开着、壳在跑，干活的都交付了、还剩待命的 → 待命的上工。待命只在阶段开工那一刻转 working，
      // 头一批先交付了就没人再叫它，这个阶段永远停在「进行中」（2026-12-06 九十三轮 QA 看到：竞品价格比对 / 比对）
      if (running && workers.some((worker) => worker.status === 'waiting') && !workers.some((worker) => worker.status === 'working')) {
        openStage(s, stage, [])
        workers = liveWorkers(s, stage)
        dirty = true
      }
      // 没人了 / 全部交付 = 这个阶段收工（空阶段开了就收工，不停在 active）
      if (workers.length > 0 && !workers.every((worker) => worker.status === 'done')) continue
      stage.status = 'done'
      // 交付留档：收工时谁在这儿干了什么（先交付的已经逐个记过了，这儿补齐还挂在册上的）。分身接着去下一阶段，
      // 这一阶段只留这句档——不摘的话它下一阶段的「在做什么」带着干活的状态挂在这个已交付的阶段下（同轮 QA 看到）
      for (const worker of workers) recordDelivery(stage, worker)
      stage.workerIds = []
      dirty = true
      const next = workflow.stages.find((item) => item.status === 'pending')
      if (next) openStage(s, next, workers.filter((worker) => worker.kind === 'clone'))
    }
    if (workflow.stages.length > 0 && workflow.stages.every((stage) => stage.status === 'done')) {
      const left = (finishedTicks.get(workflow.id) ?? FINISHED_HOLD) - 1
      if (left <= 0) {
        finishedTicks.delete(workflow.id)
        recycle(s, workflow)
      } else {
        finishedTicks.set(workflow.id, left)
      }
    } else {
      finishedTicks.delete(workflow.id)
    }
  }
  return dirty
}

function tick(): void {
  const s = ensureState()
  let dirty = false

  // 临时工撤场：倒计时归零摘除
  for (const [id, left] of tempRemoval) {
    if (left <= 0) {
      tempRemoval.delete(id)
      parkedActivity.delete(id)
      modelOverrides.delete(id)
      s.workers = s.workers.filter((w) => w.id !== id)
    } else {
      tempRemoval.set(id, left - 1)
    }
    dirty = true
  }

  // 进度爬行；爬满翻 done（临时工登记撤场，分身等同阶段收工后领下一件事）
  for (const worker of s.workers) {
    if (worker.status !== 'working' || worker.progress === null) continue
    const next = worker.progress + 0.02 + Math.random() * 0.05
    if (next >= 1) {
      worker.progress = 1
      worker.status = 'done'
      worker.activity = `${worker.activity.replace(/ · 已交付$/, '')} · 已交付`
      if (worker.kind === 'temp') tempRemoval.set(worker.id, 2)
      // 这一下是在哪个阶段交付的，就记进那个阶段的留档
      const stage = stageOfWorker(s, worker.id)
      if (stage && stage.status !== 'done') recordDelivery(stage, worker)
    } else {
      worker.progress = next
    }
    dirty = true
  }

  // 工作流按阶段推进
  if (advanceWorkflows(s)) dirty = true

  // 分身节拍：active 阶段里正在干活的，小概率换一句在做什么（进度不回退——回了阶段就永远收不了工）
  for (const worker of s.workers) {
    if (worker.kind !== 'clone' || worker.status !== 'working') continue
    const stage = stageOfWorker(s, worker.id)
    if (!stage || stage.status !== 'active' || Math.random() >= 0.06) continue
    const pool = cloneActivities[`${worker.id}@${stage.id}`] ?? stageLines[stage.id]
    if (!pool || pool.length < 2) continue
    // 同阶段别的 subagent 正在说的那句不挑（两只分身同时「核对来源与引用」读着像重派了：九十三轮 QA 快放看到）
    const said = new Set(
      liveWorkers(s, stage).filter((other) => other.id !== worker.id).map((other) => other.activity)
    )
    const others = pool.filter((line) => line !== worker.activity && !said.has(line))
    if (others.length > 0) {
      worker.activity = pick(others)
      dirty = true
    }
  }

  // 临时工偶发生灭：低于上限时小概率拉起新的（挂在某只分身所在的阶段下，偶发直属 agent）
  const temps = s.workers.filter((w) => w.kind === 'temp')
  if (temps.length < 3 && Math.random() < 0.07) {
    tempSeq += 1
    const running = s.shells.filter((sh) => sh.status === 'running')
    const shell = pick(running.length > 0 ? running : s.shells)
    // 挂靠的分身只从「阶段正开着」的里挑：挂到已交付阶段下的临时工进不了任何阶段，编排条上看不见它
    const clonesHere = s.workers.filter(
      (w) => w.kind === 'clone' && w.shellId === shell.id && stageOfWorker(s, w.id)?.status === 'active'
    )
    const parent = clonesHere.length > 0 && Math.random() < 0.8 ? pick(clonesHere) : undefined
    const stage = parent ? stageOfWorker(s, parent.id) : undefined
    // 挂在某个阶段下的临时工：从该阶段的活里领一句没人说的（见 stagePool）。这个阶段没有没人做的活就不拉这只——
    // 别让它去领别的阶段 / 别的工作流的活充数（池子只有两句、都被在册的分身说了的时候，九十五轮真快放 300 秒里撞到 18 次）。
    // 不挂靠阶段的（直属 agent）照旧领壳级的杂活，它不进任何阶段
    const taken = new Set(s.workers.filter((w) => w.shellId === shell.id && w.status !== 'done').map((w) => w.activity))
    const free = (stage ? stagePool(stage.id) : []).filter((line) => !taken.has(line))
    if (!stage || free.length > 0) {
      tempSeq += 1
      const worker: SubagentWorker = {
        id: `worker-temp-${tempSeq}`,
        agentId: s.agentId,
        kind: 'temp',
        name: nextCode(s, shell.id),
        model: modelLabel(shell.id, shellModels.get(shell.id), TEMP_MODEL),
        activity: stage ? pick(free) : pick(freshTasks(s, shell.id)),
        status: 'working',
        shellId: shell.id,
        parentId: parent?.id,
        progress: 0.04 + Math.random() * 0.08
      }
      s.workers.push(worker)
      if (stage && stage.status !== 'done') stage.workerIds.push(worker.id)
      dirty = true
    }
  }

  // 被掐空的阶段补人：壳在跑才补；补上的那只带着被掐断的那句话接手，阶段重新开工
  for (const [stageId, info] of starved) {
    const stage = findStage(s, stageId)
    if (!stage) {
      starved.delete(stageId)
      continue
    }
    if (s.shells.find((item) => item.id === info.shellId)?.status !== 'running') continue
    if (info.left > 1) {
      info.left -= 1
      continue
    }
    starved.delete(stageId)
    delete stage.note
    tempSeq += 1
    const replacement: SubagentWorker = {
      id: `worker-temp-${tempSeq}`,
      agentId: s.agentId,
      kind: 'temp',
      name: nextCode(s, info.shellId),
      model: modelLabel(info.shellId, shellModels.get(info.shellId), TEMP_MODEL),
      activity: `接手 · ${info.activity}`,
      status: 'working',
      shellId: info.shellId,
      progress: 0.05 + Math.random() * 0.05
    }
    s.workers.push(replacement)
    stage.workerIds.push(replacement.id)
    openStage(s, stage, [])
    dirty = true
  }

  // todo 推进：无 doing 则首位 todo 上工；doing 小概率收尾；全清则换下一份计划
  const doing = s.todos.find((t) => t.status === 'doing')
  if (doing) {
    if (Math.random() < 0.12) {
      doing.status = 'done'
      dirty = true
    }
  } else {
    const firstTodo = s.todos.find((t) => t.status === 'todo')
    if (firstTodo && Math.random() < 0.3) {
      firstTodo.status = 'doing'
      dirty = true
    }
  }
  if (s.todos.every((t) => t.status === 'done') && Math.random() < 0.2) {
    planSeq = (planSeq + 1) % todoPlans.length
    const plan = todoPlans[planSeq]
    s.todos = plan.map((content, i) => ({
      id: `todo-plan${planSeq}-${i + 1}`,
      agentId: s.agentId,
      content,
      status: i === 0 ? 'doing' : 'todo'
    }))
    dirty = true
  }

  // 托管壳额度慢漂移；开源壳偶发 running↔idle（托管壳编排期间常驻）
  for (const shell of s.shells) {
    if (shell.managed && shell.quota && shell.status === 'running') {
      const delta = Math.random() * 0.2
      shell.quota.usedPercent = Math.min(100, shell.quota.usedPercent + delta)
      shell.quota.tokensUsed = Math.round(shell.quota.tokensUsed + (shell.quota.tokensLimit * delta) / 100)
      dirty = true
    } else if (!shell.managed && Math.random() < 0.015) {
      shell.status = shell.status === 'running' ? 'idle' : 'running'
      dirty = true
    }
  }
  // 壳状态这一拍刚变过（上面的偶发翻转）：阶段跟着对齐，别等下一拍
  if (alignStages(s)) dirty = true

  if (dirty) notify()
}

function notify(): void {
  for (const listener of listeners) listener()
}

function startTimer(): void {
  if (timer === null) timer = window.setInterval(tick, TICK_MS)
}

function stopTimerIfIdle(): void {
  if (timer !== null && listeners.size === 0) {
    window.clearInterval(timer)
    timer = null
  }
}

export const mockAgentRuntimeDataSource: AgentRuntimeDataSource = {
  async getSnapshot(): Promise<AgentRuntimeSnapshot> {
    return structuredClone(ensureState())
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    startTimer()
    return () => {
      listeners.delete(listener)
      stopTimerIfIdle()
    }
  },

  killWorker(workerId: string): Promise<void> {
    const s = ensureState()
    const target = s.workers.find((w) => w.id === workerId)
    if (target) {
      // 杀分身 = 连同名下临时工一起撤；杀临时工只摘自己；阶段表里也摘干净
      const gone = new Set([workerId, ...s.workers.filter((w) => w.parentId === workerId).map((w) => w.id)])
      const lostActivity = handoffLine(target.activity)
      s.workers = s.workers.filter((w) => !gone.has(w.id))
      for (const workflow of s.workflows) {
        for (const stage of workflow.stages) {
          const had = stage.workerIds.length
          stage.workerIds = stage.workerIds.filter((id) => !gone.has(id))
          // 掐空了：这个阶段卡住等补人，不算收工（见 starved）
          if (stage.status !== 'done' && had > 0 && stage.workerIds.length === 0) {
            stage.status = 'blocked'
            stage.note = KILLED_NOTE
            starved.set(stage.id, { left: RESPAWN_AFTER, activity: lostActivity, shellId: workflow.shellId })
          }
        }
      }
      for (const id of gone) {
        tempRemoval.delete(id)
        parkedActivity.delete(id)
        modelOverrides.delete(id)
      }
      alignStages(s)
      notify()
    }
    return Promise.resolve()
  },

  setWorkerModel(workerId: string, modelId: string): Promise<void> {
    const s = ensureState()
    const worker = s.workers.find((w) => w.id === workerId)
    const shell = worker ? s.shells.find((item) => item.id === worker.shellId) : undefined
    // 交了活的不换（它已经跑完）；册子里没有的底模不认
    if (worker && worker.status !== 'done' && shell?.models.some((item) => item.id === modelId)) {
      modelOverrides.set(workerId, modelId)
      worker.model = modelLabel(worker.shellId, modelId, worker.model)
      notify()
    }
    return Promise.resolve()
  },

  setShellWorkerModel(shellId: string, modelId: string): Promise<void> {
    const s = ensureState()
    const shell = s.shells.find((item) => item.id === shellId)
    if (!shell?.models.some((item) => item.id === modelId)) return Promise.resolve()
    shellModels.set(shellId, modelId)
    for (const worker of s.workers) {
      if (worker.shellId !== shellId || worker.status === 'done') continue
      modelOverrides.delete(worker.id)
      worker.model = modelLabel(shellId, modelId, worker.model)
    }
    notify()
    return Promise.resolve()
  },

  // 停止 shell：杀后态 stopped（行保留，可一键拉起回 running）；它上面的阶段随之卡住
  killShell(shellId: string): Promise<void> {
    const s = ensureState()
    s.shells = s.shells.map((sh) =>
      sh.id === shellId ? { ...sh, status: 'stopped' as const } : sh
    )
    alignStages(s)
    notify()
    return Promise.resolve()
  },

  // 一键拉起：stopped/sleep/gateway-error 回 running；卡住的阶段重新开工
  wakeShell(shellId: string): Promise<void> {
    const s = ensureState()
    s.shells = s.shells.map((sh) =>
      sh.id === shellId ? { ...sh, status: 'running' as const } : sh
    )
    alignStages(s)
    notify()
    return Promise.resolve()
  }
}
