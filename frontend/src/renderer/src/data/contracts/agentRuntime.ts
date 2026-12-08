import type { RuntimeShell } from './chat'

/**
 * agent runtime 域契约：右栏编队面板（实时 subagent 态势）的数据面。
 * 与 chat 域解耦——骑缝章（shell 切换/额度环）仍走 chat snapshot；
 * 本域回答三件事：多少个壳在同时运行 / 编排中有哪些分身与临时工、各自在做什么 /
 * 当前 Agent 的 To Do List。真数据源（Hermes WS / IPC 桥）将来只换 adapter。
 */

/** 编排参与者类型：分身 = 常驻有身份；临时工 = 按任务临时拉起、干完即撤。
 *  不是所有 runtime 都区分这两种（2026-12-06 九十四轮用户）——可以没有这一项；界面上也不区分，一律一只小幽灵 */
export type SubagentKind = 'clone' | 'temp'

export type SubagentStatus = 'working' | 'waiting' | 'done'

/** 一只可选的底模（壳的模型册里的一项；下拉取自名片客观数据表「本壳有什么」） */
export interface SubagentModelOption {
  id: string
  /** 展示名（GLM-5.4 / GLM-5.3 / GLM-5.3-Air） */
  label: string
}

/** 编排中的一个 subagent 此刻的快照 */
export interface SubagentWorker {
  id: string
  agentId: string
  kind?: SubagentKind
  /** 显示代号：壳内唯一的短号（01 / 02…），行上画在小幽灵后面。不带「分身 / 临时工」之类的中文注明 */
  name: string
  /** 底模：该 worker 跑在哪个基座模型上（行上展示；可换——单独换或随整壳一键换） */
  model: string
  /** 此刻在做什么（一句话，实时轮换） */
  activity: string
  status: SubagentStatus
  /** 挂在哪个 runtime 壳上 */
  shellId: string
  /** 所属分身 session；空 = 直属 agent。三级派发：agent → 分身 → 临时工 */
  parentId?: string
  /** 0..1；无量化产出的工作（盯盘/待命）为 null。编排条上画成行内细进度条（2026-12-06 用户「进度如何」） */
  progress: number | null
}

/** Agent 的 To Do：数组顺序即优先级 */
export type TodoStatus = 'todo' | 'doing' | 'done'

export interface AgentTodo {
  id: string
  agentId: string
  content: string
  status: TodoStatus
}

/** runtime 壳的实时运行态（编队面板行；额度随壳走，托管才有）。
 * 2026-11-15 用户定案四态：工作中(running) / 待机(idle) / 休眠(sleep) / 网关异常(gateway-error)；
 * stopped = 已停止（杀后态，可一键拉起回 running） */
export type ShellRunStatus =
  | 'running'
  | 'idle'
  | 'sleep'
  | 'gateway-error'
  | 'stopped'

export interface AgentRuntimeShellState extends RuntimeShell {
  status: ShellRunStatus
  /** 这只壳手上的底模册：名下 subagent 能换到哪些底模（下拉的选项；空 = 这只壳的 subagent 换不了） */
  models: SubagentModelOption[]
}

/** 工作流阶段的状态：done = 已交付；active = 进行中；pending = 排队等上游；blocked = 卡住（壳待机 / 网关异常 / 已停止） */
export type StageStatus = 'done' | 'active' | 'pending' | 'blocked'

/** 阶段交付留档里的一行：收工那一刻谁在这儿、干了什么（名字 / 底模 / 那句话都定格；人去了下一阶段或已撤场也留着） */
export interface StageDelivery {
  id: string
  name: string
  model: string
  activity: string
}

/** 一条工作流里的一个阶段；workerIds = 这个阶段上的 subagent */
export interface WorkflowStage {
  id: string
  label: string
  status: StageStatus
  workerIds: string[]
  /** 卡住原因等直显备注（如「原 subagent 已被掐断，等重新派活」）；空 = 没有备注 */
  note?: string
  /** 交付留档：这个阶段里每有一只 subagent 交付就记一行（它干了什么；先交付、先撤场的也留着）。阶段没收工时行照
   *  workerIds 里的现状画；收工后分身领下一件事去下一阶段，这一阶段只留这句档——它在那边的「在做什么」不该挂在
   *  已交付的这一阶段下（没有 = 这个阶段还没有人交付过） */
  delivered?: StageDelivery[]
}

/**
 * 工作流：一份任务书在壳内的执行编排（壳内编排归 runtime 自家，这里是它此刻形状的快照）。
 * 输入坞上方的编排条按壳切换着看（《编排面》§7 任务书小窗：可收起 / 展开，窗内看各壳编排情况；
 * 2026-12-06 用户「输入栏上方一个可展开的编排可视化，有交互按钮去切换看不同 runtime 的实际编排情况」）
 */
export interface OrchestrationWorkflow {
  id: string
  shellId: string
  /** 任务书名 */
  title: string
  /** 发车时间（直显文案） */
  startedAt?: string
  stages: WorkflowStage[]
}

export interface AgentRuntimeSnapshot {
  /** 当前身份绑定的 agent */
  agentId: string
  shells: AgentRuntimeShellState[]
  workers: SubagentWorker[]
  todos: AgentTodo[]
  /** 各壳在跑的工作流（含排队 / 卡住的） */
  workflows: OrchestrationWorkflow[]
}

export interface AgentRuntimeDataSource {
  getSnapshot(): Promise<AgentRuntimeSnapshot>
  /** 订阅实时变化（push）；返回退订函数。监听器收到通知后重拉 getSnapshot */
  subscribe(listener: () => void): () => void
  /** 结束一个 worker 的 session：杀分身 = 连同名下临时工一起撤；杀临时工只摘自己 */
  killWorker(workerId: string): Promise<void>
  /** 给一只 subagent 换底模：它接下来的回合跑在新底模上，手上的活与上下文不断
   *  （《编排面》grill 定案「分派拍板权永远在用户手里」；2026-12-06 用户「分身底模是要可以切换的」） */
  setWorkerModel(workerId: string, modelId: string): Promise<void>
  /** 一键：某只壳名下的 subagent 全部换底模，之后这只壳新拉起的也用它 */
  setShellWorkerModel(shellId: string, modelId: string): Promise<void>
  /** 停止 runtime shell（杀后态 stopped，可 wake 回 running） */
  killShell(shellId: string): Promise<void>
  /** 一键拉起：stopped/sleep/gateway-error 的壳回 running */
  wakeShell(shellId: string): Promise<void>
}
