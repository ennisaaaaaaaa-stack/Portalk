/**
 * heartbeat 域契约：心跳树（P2 呈现件）的数据面。
 * 吃 reader v0 的统一触感事件（遥测→语义翻译后的事件账），成员位给结构
 * （workerId 归属：直属 agent 空 / 分身·临时工 = runtime 域 worker id）。
 * 11-18 定案：树上节点是人话（plainLine），原始工具 detail 留在节点里给排障
 * （machineLine）——与审批卡 machineLine/plainLine 双层同家风；
 * 长静默段不是死了，是「在想」；message_end 落一颗 heartbeat。
 * 真数据源（connector 出站长连推触感事件）将来只换 adapter。
 */

/** 节点种类：tool=工具事件（语义翻译后）；thinking=长静默段的「在想」；
 *  heartbeat=message_end（一轮工作收束的脉冲） */
export type HeartbeatKind = 'tool' | 'thinking' | 'heartbeat'

/** 心跳树上的一个节点（时间序追加；UI 只留最近几根，旧的折叠计数） */
export interface HeartbeatNode {
  id: string
  kind: HeartbeatKind
  /** 语义短语（人话：「在搜索资料」「在写文件」「在想」）——树上直显 */
  plainLine: string
  /** 机械面（工具名+参数摘要）——排障用，hover 玻璃小标可见；thinking/heartbeat 可空 */
  machineLine?: string
  /** 工具名（reader 事件的原始工具标识；UI 按它配图标，不解析文案） */
  tool?: string
  /** 成员位归属：直属 agent 空；分身/临时工 = SubagentWorker.id（UI 配 worker 名） */
  workerId?: string
  /** 相对时刻文案（「刚刚」「14 秒前」由 UI 解算；契约存秒偏移避免跨机时钟） */
  agoSec: number
  /** true = 工具正在跑（节点带进行中动效）；完成节点为 false */
  active: boolean
}

/** 心跳树快照：一轮工作（session 内）的活动账 */
export interface HeartbeatSnapshot {
  agentId: string
  /** working=一轮工作进行中（树可见）；idle=收束（树淡出，只留余韵） */
  state: 'idle' | 'working'
  /** 时间序（旧→新）；新节点到达即追加 */
  nodes: HeartbeatNode[]
}

export interface HeartbeatDataSource {
  getSnapshot(): Promise<HeartbeatSnapshot>
  /** 订阅实时变化（push）；监听器收到通知后重拉 getSnapshot */
  subscribe(listener: () => void): () => void
  /**
   * 开一轮工作（用户发言/任务下达的入口）。
   * 真数据源里由 connector 侧触感事件自然触发，此方法仅为演示源节拍入口。
   */
  beginTurn(): void
}

/** 心跳树 UI 只留最近几根可见节点，更旧的折叠为计数（2026-11-22 照照自判 v0） */
export const HEARTBEAT_VISIBLE_NODES = 4
