export type Presence = 'online' | 'working' | 'waiting' | 'offline'

export interface AgentIdentity {
  id: string
  name: string
  role: string
  presence: Presence
  activity?: string
  /** Agent 所在运行时（气泡落款「运行在 X」） */
  runtime?: string
  /** 上传头像；空则回退默认 Agent 头像（粒子球） */
  avatarSrc?: string
}

/** 私聊对象身份：碳基(人类)/硅基(Agent)；群聊无此字段 */
export type ConversationIdentity = 'carbon' | 'silicon'

export interface ConversationSummary {
  id: string
  type: 'direct' | 'group' | 'project' | 'topic'
  title: string
  preview: string
  timestamp: string
  unread: number
  participantIds: string[]
  identity?: ConversationIdentity
  /** 主题对话换绑的 Agent */
  agentId?: string
  /** 主题对话描述（chat-header 描述行，点击可编辑；空则回落 Agent 动态） */
  description?: string
  tags?: string[]
  /** 置顶（会话操作菜单；列表排序置首） */
  pinned?: boolean
  /** 归档（筛选表单「归档」栏可见；常规列表不显示） */
  archived?: boolean
  /** 会话头像（可替换导入）；空则回退默认静态形式 */
  avatarSrc?: string
}

export interface MessageReplyTo {
  id: string
  content: string
  senderType: Message['senderType']
}

/** 合并转发卡片 */
export interface MessageForwardCard {
  title?: string
  messages: Array<{
    senderType: Message['senderType']
    content: string
    timestamp: string
  }>
}

/** Guardian 工具审批决策 */
export type ToolApprovalDecision = 'allow-once' | 'allow-always' | 'deny'

/** Agent 对话内推送的 Guardian 审批（消息内选项卡；decision 回填后锁定） */
export interface MessageApproval {
  id: string
  /** 审批标题（工具动作摘要） */
  title: string
  /** 命令预览（等宽） */
  command?: string
  /** 目录范围 */
  scope?: string
  /** 决策结果；空 = 待审批 */
  decision?: ToolApprovalDecision
}

/** Agent 对话内推送的编排方案确认卡（消息内的一张卡）。发车前过卡：一次只发一个任务的编排案，确认 = 直接发车；
 *  不满意就提意见，脑子改方案重推下一版，循环到点头。分派拍板权在用户手里——卡上三个下拉改了就是最终值
 *  （《编排面》grill 定案「编排方案确认卡」；2026-12-06 九十五轮用户「任务编排气泡…给 user approve…有允许 / 拒绝 / 修改意见的输入框」） */
export interface MessagePlan {
  id: string
  /** 任务名 */
  title: string
  /** 目标一句话 */
  goal: string
  /** 第几版（提了意见重推 +1） */
  version: number
  /** 这一版改了什么（第 2 版起） */
  changes?: string[]
  /** 重推的是哪张卡（第 2 版起） */
  supersedes?: string
  /** 跑在哪只壳上（下拉可改；取 runtimeShells 里的一只） */
  shellId: string
  /** 该壳规划师的底模（下拉可改） */
  plannerModel: string
  /** 执行 subagent 的底模（下拉可改；全案的 subagent 共用） */
  executorModel: string
  /** 阶段管线：左 → 右先 → 后 */
  stages: PlanStage[]
  /** 同类活历史实耗一行（遥测有则带、无则空——估价层不存在，只带实耗） */
  history?: string
  /** 态：pending = 等你过卡；approved = 已允许、已发车；rejected = 已拒绝；revising = 你提了意见、等它重推 */
  status: 'pending' | 'approved' | 'rejected' | 'revising'
  /** 你说的话（拒绝的理由 / 允许时附的一句 / 提的意见） */
  comment?: string
  resolvedAt?: string
  /** 改案剧本（演示用）：第 n 次提意见之后重推的那一版长什么样 */
  revisions?: PlanRevision[]
}

/** 编排案里的一个阶段：排给它的 subagent（小幽灵 + 短号）各要做什么 */
export interface PlanStage {
  id: string
  label: string
  workers: PlanWorker[]
}

export interface PlanWorker {
  /** 壳内唯一短号（同 SubagentWorker.name） */
  name: string
  /** 要做什么（一句话） */
  activity: string
}

/** 编排案改一版：卡上「改了什么」+ 方案上动了哪几处。只动方案，不动用户拨过的三个下拉——分派拍板权在用户手里 */
export interface PlanRevision {
  /** 卡上「这版改了」那几行 */
  notes: string[]
  /** 目标改成（没给 = 不动） */
  goal?: string
  /** 往哪个阶段加 subagent */
  add?: Array<{ stageId: string; worker: PlanWorker }>
}

/** 编排案过卡的三种回应 */
export type PlanDecision = 'approve' | 'reject' | 'revise'

/** 编排案三个下拉改了什么 */
export interface PlanPatch {
  shellId?: string
  plannerModel?: string
  executorModel?: string
}

/** 思维链（可折叠） */
export interface MessageCoT {
  steps: string[]
  seconds?: number
}

export interface Message {
  id: string
  conversationId: string
  /** 所属 session；空 = 该对话的主 session */
  sessionId?: string
  senderId: string
  senderType: 'human' | 'agent' | 'system'
  content: string
  timestamp: string
  deliveryStatus: 'sending' | 'sent' | 'failed'
  attachment?: {
    title: string
    meta: string
    /** 图片附件预览（dataURL/objectURL） */
    src?: string
  }
  /** 引用回复 */
  replyTo?: MessageReplyTo
  /** 合并转发卡片 */
  forward?: MessageForwardCard
  /** 思维链（默认折叠） */
  cot?: MessageCoT
  /** 语音消息：点气泡本体播放；duration（秒）驱动条长伸缩，durationText 待接真数据（可为空） */
  voice?: { duration?: number; durationText?: string }
  /** Agent 推送的 Guardian 审批（消息内选项卡，decision 回填后锁定） */
  approval?: MessageApproval
  /** Agent 推送的编排方案确认卡（消息内的一张卡，status 回填后锁定；content 那句话是卡前的引语） */
  plan?: MessagePlan
}

export interface FavoriteItem {
  id: string
  title: string
  content: string
}

export interface AgentTask {
  id: string
  agentId: string
  title: string
  status: 'running' | 'processing' | 'waiting' | 'done'
  /** 0..1；waiting 状态下为 null */
  progress: number | null
}

/** session 种类：对话 = 聊天线本身；编排 = 另起一段去派活的手脚（《编排面》§1：不阻塞聊天） */
export type SessionKind = 'chat' | 'orchestration'

/**
 * Agent session：一段连续的上下文窗。一个对话下可以有多段（换题 / 压缩后新开 / 编排线另起），各自独立计量；
 * 消息按 sessionId 归段（没带的消息属于该对话的主 session = sessions 里排第一的那段）。
 * 上栏的 session 切换器 / 上下文容量条 / 缓存命中率度数读这里（2026-12-06 用户「对话交互主体上栏，加…」）。
 */
export interface ChatSession {
  id: string
  conversationId: string
  kind: SessionKind
  /** 展示名（行业报告梳理 / 竞品简报编排） */
  label: string
  /** 承接的 runtime 壳（气泡落款「运行在 X」同一口径） */
  runtime?: string
  /** 底模 */
  model: string
  /** 上下文窗容量（tokens） */
  contextLimit: number
  /** 当前占用（tokens） */
  contextUsed: number
  /** 压缩线（tokens）：到了这条线触发上下文压缩；口径 = 底模容量 65%（2026-12-04 定） */
  compactAt: number
  /** 平均缓存命中率 0..1；null = 还没有数据（刚开的 session） */
  cacheHitRate: number | null
  /** 已压缩次数 */
  compactions: number
  /** 开档 / 最近活动（直显文案） */
  startedAt: string
  lastActiveAt: string
}

export interface SystemStatus {
  label: string
  tone: 'ok' | 'warn' | 'error'
}

/** runtime shell 五小时额度窗（托管 runtime 才追踪；骑缝章额度仪表的数据面） */
export interface RuntimeShellQuota {
  /** 0..100 已用百分比 */
  usedPercent: number
  tokensUsed: number
  tokensLimit: number
  /** 窗口重置时间（直显文案，如 "19:32"） */
  resetsAt?: string
}

/** Agent runtime shell：骑缝章切换器的数据面。开源 runtime 无额度概念（环为空心） */
export interface RuntimeShell {
  id: string
  label: string
  /** 托管=额度实弧仪表；开源=空心环、hover 仅提示不追踪 */
  managed: boolean
  quota?: RuntimeShellQuota
}

/** Guardian 工具审批：tier 1 只读 / 2 项目操作 / 3 系统级（视觉与决策语义分级） */
export type ToolApprovalTier = 1 | 2 | 3

export interface ToolApproval {
  id: string
  agentId: string
  /** 审批标题（工具动作摘要） */
  title: string
  /** 命令预览（等宽代码块） */
  command: string
  /** 📁 目录范围 */
  scope?: string
  tier: ToolApprovalTier
  /** ISO 时间戳；相对时间由 UI 渲染时计算 */
  createdAt: string
}

export interface ChatWorkspaceSnapshot {
  currentUserId: string
  currentUserName: string
  /** 头像图 URL；空则回退首字母圆盘 */
  currentUserAvatar: string
  agents: AgentIdentity[]
  conversations: ConversationSummary[]
  messages: Message[]
  favorites: FavoriteItem[]
  tasks: AgentTask[]
  systemStatus: SystemStatus
  /** 可选 runtime shell 列表 + 当前激活项（骑缝章切换器） */
  runtimeShells: RuntimeShell[]
  activeRuntimeShellId: string
  /** Guardian 待审批队列 */
  pendingApprovals: ToolApproval[]
  /** 全部 session（按对话归组；每段对话的第一段 = 主 session） */
  sessions: ChatSession[]
  /** 激活的 session（上栏切换器落的；不在当前对话里时 UI 回落到主 session） */
  activeSessionId: string
  /** 编排案两个底模下拉的册（壳取 runtimeShells）：规划师底模 / 执行 subagent 底模各能选什么 */
  planModels: { planner: string[]; executor: string[] }
}

export interface SendMessageInput {
  conversationId: string
  content: string
  replyToId?: string
  attachment?: Message['attachment']
}

export interface ForwardMessagesInput {
  sourceConversationId: string
  messageIds: string[]
  targetConversationId: string
  /** true = 合并转发（单条转发卡片）；false = 逐条 */
  asMerge?: boolean
}

export interface ChatDataSource {
  getSnapshot(): Promise<ChatWorkspaceSnapshot>
  sendMessage(input: SendMessageInput): Promise<{ userMessage: Message }>
  /** 重发：按 id 找到的消息直接翻回 sent；找不到则按 content 新建 */
  retryMessage(input: { conversationId: string; messageId: string; content: string }): Promise<{ message: Message }>
  /** 撤回：消息转为系统提示行 */
  revokeMessage(conversationId: string, messageId: string): Promise<{ message: Message }>
  deleteMessages(conversationId: string, messageIds: string[]): Promise<{ removedIds: string[] }>
  forwardMessages(input: ForwardMessagesInput): Promise<{ messages: Message[] }>
  favoriteMessages(input: { conversationId: string; messageIds: string[] }): Promise<{ favorites: FavoriteItem[] }>
  createTopic(input?: { agentId?: string; title?: string }): Promise<{ conversation: ConversationSummary }>
  createGroup(input?: { title?: string; memberIds?: string[] }): Promise<{ conversation: ConversationSummary }>
  renameConversation(conversationId: string, title: string): Promise<{ conversation: ConversationSummary }>
  /** 主题对话描述（chat-header 描述行点击编辑）；仅主题对话 */
  setConversationDescription(conversationId: string, description: string): Promise<{ conversation: ConversationSummary }>
  deleteConversation(conversationId: string): Promise<{ removedId: string }>
  /** 归档/取消归档：归档后常规列表不显示、「归档」筛选栏可见；仅主题对话（对话动力学：私聊唯一/群聊走解散） */
  archiveConversation(conversationId: string, archived?: boolean): Promise<{ removedId: string }>
  /** 清空消息记录：会话保留在列表，消息全部移除；仅主题对话 */
  clearConversationMessages(conversationId: string): Promise<{ conversationId: string }>
  /** 置顶/取消置顶（全类型可用；置顶行排序置首） */
  pinConversation(conversationId: string, pinned: boolean): Promise<{ conversation: ConversationSummary }>
  setConversationAgent(conversationId: string, agentId: string): Promise<{ conversation: ConversationSummary }>
  addConversationTag(conversationId: string, tag: string): Promise<{ conversation: ConversationSummary }>
  /** 切换激活 runtime shell（骑缝章下拉；返回整体快照便于一次刷新） */
  setActiveRuntimeShell(shellId: string): Promise<{ snapshot: ChatWorkspaceSnapshot }>
  /** 审批决策：写入对应消息的 approval.decision（锁定选项卡） */
  resolveApproval(approvalId: string, decision: ToolApprovalDecision): Promise<{ snapshot: ChatWorkspaceSnapshot }>
  /** 编排案三个下拉：改了就是最终值（壳 / 规划师底模 / 执行 subagent 底模）；卡过了就不再改 */
  updatePlan(planId: string, patch: PlanPatch): Promise<{ snapshot: ChatWorkspaceSnapshot }>
  /** 编排案过卡：approve = 直接发车；reject = 不发（可带一句）；revise = 带着意见改案、重推下一版。
   *  followUpMs 有值 = 重推要等它想一会儿：隔这么久再读一次快照，新卡那时才在 */
  resolvePlan(
    planId: string,
    decision: PlanDecision,
    comment?: string
  ): Promise<{ snapshot: ChatWorkspaceSnapshot; followUpMs?: number }>
  /** 更新当前用户头像（dataURL，来自设置-个人资料） */
  setAvatar(dataUrl: string): Promise<{ snapshot: ChatWorkspaceSnapshot }>
  /** 切换 session（上栏切换器）：激活项落快照；返回整体快照便于一次刷新 */
  switchSession(sessionId: string): Promise<{ snapshot: ChatWorkspaceSnapshot }>
  /** 新开一段 session（指定对话；kind 缺省 = 对话）；开完即激活 */
  createSession(input: { conversationId: string; kind?: SessionKind }): Promise<{ snapshot: ChatWorkspaceSnapshot }>
}
