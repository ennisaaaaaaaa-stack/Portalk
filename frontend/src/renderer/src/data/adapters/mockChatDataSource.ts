import demoSnapshot from '../fixtures/chat.demo.json'
import type {
  ChatDataSource,
  ChatSession,
  ChatWorkspaceSnapshot,
  ConversationSummary,
  FavoriteItem,
  ForwardMessagesInput,
  Message,
  MessagePlan,
  PlanDecision,
  PlanPatch,
  SendMessageInput,
  SessionKind,
  ToolApprovalDecision
} from '../contracts/chat'

/**
 * Mock 数据源：内存态为唯一事实源。
 * getSnapshot 返回深拷贝；所有变更方法先落内存再返回结果——
 * 将来接真后端时，仅需把这里的方法换成真实请求，UI 层零改动。
 *
 * 会话操作持久化（2026-11-15）：归档/置顶是用户决策，reload 不应遗忘——
 * 每次变更后快照落 localStorage（key 带版本号，fixture 更新时 bump STATE_VERSION
 * 即可全量重置；调试想回到演示初始态：localStorage.removeItem(KEY) 后刷新）。
 * 消息发送等演示性变更同样保留，与列表操作一致。
 */
const STATE_KEY = 'portalk.mock.chat.state.v1'
let state: ChatWorkspaceSnapshot | null = null

/**
 * 老存档补新字段。2026-11-15 立的口径是「fixture 更新就 bump 版本号全量重置」，但换号会把真窗里的
 * 置顶 / 归档 / 发过的消息一起冲掉——加字段这种向后兼容的改动改走补齐：老存档没有 sessions 就取 fixture
 * 那一份，fixture 里带 sessionId 的新消息也一并补进来（已删掉的对话不补）
 */
function migrate(loaded: ChatWorkspaceSnapshot): ChatWorkspaceSnapshot {
  const demo = demoSnapshot as unknown as ChatWorkspaceSnapshot
  if (!Array.isArray(loaded.sessions)) {
    const alive = new Set(loaded.conversations.map((conversation) => conversation.id))
    loaded.sessions = structuredClone(demo.sessions).filter((item) => alive.has(item.conversationId))
    loaded.activeSessionId = demo.activeSessionId
    const known = new Set(loaded.messages.map((message) => message.id))
    for (const message of demo.messages) {
      if (message.sessionId && alive.has(message.conversationId) && !known.has(message.id)) {
        loaded.messages.push(structuredClone(message))
      }
    }
  }
  // 编排案的演示卡不论存档新旧都要补齐（补过的不重复）
  seedPlans(loaded, demo)
  return loaded
}

/** 补过的编排案演示卡按 id 记在这儿（和快照分开存）：补一次就不再补——用户删掉的那张不会每次刷新又冒回来 */
const SEEDED_KEY = 'portalk.mock.chat.seeded.v1'

/**
 * 老存档补编排案的演示卡（2026-12-06 九十五轮）：带 plan 的消息是新东西，老存档里一张都没有。
 * - 同 id 的旧文字消息（msg-orch-1 原先是一句「确认卡已推」）：就地换成带卡的那一版，位置不动；
 * - 新卡插在那段对话、那段 session 的最后一条消息之后——演示里「等你过卡」的那张要出现在对话末尾。
 * 已删掉的对话不补
 */
function seedPlans(loaded: ChatWorkspaceSnapshot, demo: ChatWorkspaceSnapshot): void {
  if (!loaded.planModels) loaded.planModels = structuredClone(demo.planModels)
  let seeded: string[] = []
  try {
    const raw = localStorage.getItem(SEEDED_KEY)
    if (raw) seeded = JSON.parse(raw) as string[]
  } catch {
    /* 记坏了当没补过：大不了再补一次（同 id 的会被就地替换，不会重复插） */
  }
  if (!Array.isArray(seeded)) seeded = []
  const alive = new Set(loaded.conversations.map((conversation) => conversation.id))
  let touched = false
  for (const message of demo.messages) {
    if (!message.plan || seeded.includes(message.id) || !alive.has(message.conversationId)) continue
    seeded.push(message.id)
    touched = true
    const at = loaded.messages.findIndex((item) => item.id === message.id)
    if (at >= 0) {
      loaded.messages[at] = structuredClone(message)
      continue
    }
    // 没带 sessionId 的消息属于该对话的主 session；用户后来发的都带了 id——两边按同一个口径归段再比
    const mainId = loaded.sessions.find((item) => item.conversationId === message.conversationId)?.id
    const slot = (item: Message): string => `${item.conversationId}|${item.sessionId ?? mainId ?? ''}`
    const target = slot(message)
    const lastOf = (match: (item: Message) => boolean): number => {
      for (let i = loaded.messages.length - 1; i >= 0; i -= 1) if (match(loaded.messages[i])) return i
      return -1
    }
    const sameSession = lastOf((item) => slot(item) === target)
    const index = sameSession >= 0 ? sameSession : lastOf((item) => item.conversationId === message.conversationId)
    // 落在这段对话最后的那张（存档里别的对话的消息排在后面不算）：列表预览跟着换成卡前那句
    const wasLast = !loaded.messages.slice(index + 1).some((item) => item.conversationId === message.conversationId)
    loaded.messages.splice(index + 1, 0, structuredClone(message))
    // 落在对话末尾的那张：列表预览跟着换成卡前那句
    const conversation = loaded.conversations.find((item) => item.id === message.conversationId)
    if (wasLast && conversation) conversation.preview = message.content
  }
  if (touched) {
    try {
      localStorage.setItem(SEEDED_KEY, JSON.stringify(seeded))
    } catch {
      /* 存不下就只在内存里补这一次 */
    }
  }
}

function ensureState(): ChatWorkspaceSnapshot {
  if (!state) {
    try {
      const saved = localStorage.getItem(STATE_KEY)
      if (saved) state = migrate(JSON.parse(saved) as ChatWorkspaceSnapshot)
    } catch {
      /* 损坏的存档按无存档处理，回落 fixture */
    }
    if (!state) state = structuredClone(demoSnapshot) as ChatWorkspaceSnapshot
  }
  return state
}

function persist(): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(ensureState()))
  } catch {
    /* 存储失败（隐私模式/超限）静默：内存态仍是事实源 */
  }
}

const delay = (ms = 260) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function nowTime(): string {
  return new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function nextId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
}

/** 一条消息落在哪段 session：激活项在该对话里就用它，否则落主 session（没带 sessionId 的消息按这条规则归段） */
function sessionFor(s: ChatWorkspaceSnapshot, conversationId: string): ChatSession | undefined {
  return (
    s.sessions.find((item) => item.id === s.activeSessionId && item.conversationId === conversationId) ??
    s.sessions.find((item) => item.conversationId === conversationId)
  )
}

/** 发一条消息 = 上下文长一截（演示口径：按字数估 token），命中率随对话变长缓慢爬升；
 *  到了压缩线就压一次——占用落回三成、压缩计数 +1（容量条看得到「压缩」这件事） */
function bumpContext(s: ChatWorkspaceSnapshot, sessionId: string | undefined, chars: number): void {
  const session = s.sessions.find((item) => item.id === sessionId)
  if (!session) return
  session.contextUsed += 320 + Math.round(chars * 1.6)
  if (session.contextUsed >= session.compactAt) {
    session.contextUsed = Math.round(session.contextLimit * 0.3)
    session.compactions += 1
  }
  session.contextUsed = Math.min(session.contextUsed, session.contextLimit)
  session.cacheHitRate = session.cacheHitRate === null ? 0.62 : Math.min(0.99, session.cacheHitRate + 0.003)
  session.lastActiveAt = nowTime()
}

/** 改案重推要等多久（毫秒）：UI 隔这么久再读一次快照，新卡在它之前 600ms 落进内存 */
const REVISE_FOLLOW_UP_MS = 2400

/** 按 id 找那张卡和它所在的消息 */
function planOf(s: ChatWorkspaceSnapshot, planId: string): { message: Message; plan: MessagePlan } {
  const message = s.messages.find((m) => m.plan?.id === planId)
  const plan = message?.plan
  if (!message || !plan) throw new Error('plan not found: ' + planId)
  return { message, plan }
}

/** 对话列表的预览跟着最后一条走（同 sendMessage 的做法） */
function touchConversation(s: ChatWorkspaceSnapshot, conversationId: string, preview: string, timestamp: string): void {
  const conversation = s.conversations.find((c) => c.id === conversationId)
  if (conversation) {
    conversation.preview = preview
    conversation.timestamp = timestamp
  }
}

/** 改案重推：按卡上带的改案剧本出下一版，作为一条新消息排在那张卡（和你的那句话）后面。
 *  剧本演完了就只抬版本号——方案不再动，卡上如实写「这版没再改」 */
function pushRevision(s: ChatWorkspaceSnapshot, message: Message): void {
  const prev = message.plan
  if (!prev) return
  const step = prev.revisions?.[prev.version - 1]
  const exhausted = step === undefined
  const plan: MessagePlan = {
    id: nextId('plan'),
    title: prev.title,
    goal: step?.goal ?? prev.goal,
    version: prev.version + 1,
    changes: step ? [...step.notes] : ['方案没再改动——还有哪里不合适，接着说'],    supersedes: prev.id,
    shellId: prev.shellId,
    plannerModel: prev.plannerModel,
    executorModel: prev.executorModel,
    stages: structuredClone(prev.stages),
    history: prev.history,
    status: 'pending',
    revisions: prev.revisions
  }
  for (const add of step?.add ?? []) {
    plan.stages.find((stage) => stage.id === add.stageId)?.workers.push({ ...add.worker })
  }
  const next: Message = {
    id: nextId('msg'),
    conversationId: message.conversationId,
    sessionId: message.sessionId,
    senderId: message.senderId,
    senderType: 'agent',
    content: exhausted ? `又看了一遍，重推了一版（v${plan.version}）：` : `按你的意见改了一版（v${plan.version}）：`,
    timestamp: nowTime(),
    deliveryStatus: 'sent',
    plan
  }
  s.messages.push(next)
  touchConversation(s, next.conversationId, next.content, next.timestamp)
}

export const mockChatDataSource = {
  async getSnapshot(): Promise<ChatWorkspaceSnapshot> {
    const snapshot = structuredClone(ensureState())
    persist() // 读路径顺带落盘：任何变更最迟在下次读取时持久化（UI 变更后必刷新）
    return snapshot
  },

  async sendMessage(input: SendMessageInput): Promise<{ userMessage: Message }> {
    const s = ensureState()
    await delay(420)
    let replyTo: Message['replyTo']
    if (input.replyToId) {
      const src = s.messages.find((m) => m.id === input.replyToId && m.conversationId === input.conversationId)
      if (src) replyTo = { id: src.id, content: src.content, senderType: src.senderType }
    }
    const userMessage: Message = {
      id: nextId('msg'),
      conversationId: input.conversationId,
      sessionId: sessionFor(s, input.conversationId)?.id,
      senderId: s.currentUserId,
      senderType: 'human',
      content: input.content,
      timestamp: nowTime(),
      deliveryStatus: 'sent',
      replyTo,
      attachment: input.attachment
    }
    s.messages.push(userMessage)
    bumpContext(s, userMessage.sessionId, input.content.length)
    const conv = s.conversations.find((c) => c.id === input.conversationId)
    if (conv) {
      conv.preview = input.attachment ? `[附件] ${input.attachment.title}` : input.content
      conv.timestamp = userMessage.timestamp
    }
    return { userMessage: structuredClone(userMessage) }
  },

  async retryMessage(input: {
    conversationId: string
    messageId: string
    content: string
  }): Promise<{ message: Message }> {
    const s = ensureState()
    await delay(420)
    const target = s.messages.find((m) => m.id === input.messageId && m.conversationId === input.conversationId)
    if (target) {
      target.deliveryStatus = 'sent'
      target.content = input.content
      target.timestamp = nowTime()
      return { message: structuredClone(target) }
    }
    const message: Message = {
      id: nextId('msg'),
      conversationId: input.conversationId,
      sessionId: sessionFor(s, input.conversationId)?.id,
      senderId: s.currentUserId,
      senderType: 'human',
      content: input.content,
      timestamp: nowTime(),
      deliveryStatus: 'sent'
    }
    s.messages.push(message)
    bumpContext(s, message.sessionId, input.content.length)
    return { message: structuredClone(message) }
  },

  async revokeMessage(conversationId: string, messageId: string): Promise<{ message: Message }> {
    const s = ensureState()
    const target = s.messages.find((m) => m.id === messageId && m.conversationId === conversationId)
    if (!target) throw new Error('message not found')
    await delay(180)
    target.senderType = 'system'
    target.senderId = 'system'
    target.content = '撤回了一条消息'
    target.attachment = undefined
    target.replyTo = undefined
    target.cot = undefined
    target.voice = undefined
    return { message: structuredClone(target) }
  },

  async deleteMessages(
    conversationId: string,
    messageIds: string[]
  ): Promise<{ removedIds: string[] }> {
    const s = ensureState()
    await delay(180)
    const idSet = new Set(messageIds)
    s.messages = s.messages.filter((m) => !(m.conversationId === conversationId && idSet.has(m.id)))
    return { removedIds: messageIds }
  },

  async forwardMessages(input: ForwardMessagesInput): Promise<{ messages: Message[] }> {
    const s = ensureState()
    await delay(420)
    const sourceConv = s.conversations.find((c) => c.id === input.sourceConversationId)
    const picked = s.messages.filter(
      (m) => m.conversationId === input.sourceConversationId && input.messageIds.includes(m.id)
    )
    // 按消息在会话中的原始顺序转发
    const ordered = input.messageIds
      .map((id) => picked.find((m) => m.id === id))
      .filter((m): m is Message => !!m)

    const created: Message[] = []
    if (input.asMerge) {
      const card: Message = {
        id: nextId('msg'),
        conversationId: input.targetConversationId,
        sessionId: sessionFor(s, input.targetConversationId)?.id,
        senderId: s.currentUserId,
        senderType: 'human',
        content: `[合并转发] ${sourceConv?.title ?? ''} 的 ${ordered.length} 条消息`,
        timestamp: nowTime(),
        deliveryStatus: 'sent',
        forward: {
          title: sourceConv?.title,
          messages: ordered.map((m) => ({
            senderType: m.senderType,
            content: m.content || (m.voice ? '[语音]' : ''),
            timestamp: m.timestamp
          }))
        }
      }
      s.messages.push(card)
      created.push(card)
    } else {
      for (const m of ordered) {
        const copy: Message = {
          id: nextId('msg'),
          conversationId: input.targetConversationId,
          sessionId: sessionFor(s, input.targetConversationId)?.id,
          senderId: s.currentUserId,
          senderType: 'human',
          content: m.content,
          timestamp: nowTime(),
          deliveryStatus: 'sent',
          attachment: m.attachment ? { ...m.attachment } : undefined,
          voice: m.voice ? { ...m.voice } : undefined
        }
        s.messages.push(copy)
        created.push(copy)
      }
    }
    const targetConv = s.conversations.find((c) => c.id === input.targetConversationId)
    if (targetConv && created.length > 0) {
      targetConv.preview = created[created.length - 1].content
      targetConv.timestamp = created[created.length - 1].timestamp
    }
    return { messages: structuredClone(created) }
  },

  async favoriteMessages(input: {
    conversationId: string
    messageIds: string[]
  }): Promise<{ favorites: FavoriteItem[] }> {
    const s = ensureState()
    await delay(180)
    const created: FavoriteItem[] = []
    for (const id of input.messageIds) {
      const m = s.messages.find((msg) => msg.id === id && msg.conversationId === input.conversationId)
      if (!m || s.favorites.some((f) => f.id === m.id)) continue
      const fav: FavoriteItem = {
        id: m.id,
        title: m.content.slice(0, 24) || '（无文字）',
        content: m.content
      }
      s.favorites.push(fav)
      created.push(fav)
    }
    return { favorites: structuredClone(created) }
  },

  async createTopic(input?: {
    agentId?: string
    title?: string
  }): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    await delay(260)
    const agent = input?.agentId ? s.agents.find((a) => a.id === input.agentId) : undefined
    const conversation: ConversationSummary = {
      id: nextId('conv-topic'),
      type: 'topic',
      title: input?.title || (agent ? `与 ${agent.name} 的新主题` : '新的主题对话'),
      preview: '主题对话已创建。',
      timestamp: nowTime(),
      unread: 0,
      participantIds: agent ? [s.currentUserId, agent.id] : [s.currentUserId],
      agentId: agent?.id,
      tags: []
    }
    s.conversations.unshift(conversation)
    return { conversation: structuredClone(conversation) }
  },

  async createGroup(input?: {
    title?: string
    memberIds?: string[]
  }): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    await delay(260)
    const members = Array.from(new Set([s.currentUserId, ...(input?.memberIds ?? [])]))
    const conversation: ConversationSummary = {
      id: nextId('conv-group'),
      type: 'group',
      title: input?.title || '新的群聊',
      preview: '群聊已创建，快去说点什么吧。',
      timestamp: nowTime(),
      unread: 0,
      participantIds: members,
      tags: []
    }
    s.conversations.unshift(conversation)
    return { conversation: structuredClone(conversation) }
  },

  async renameConversation(conversationId: string, title: string): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    const conv = s.conversations.find((c) => c.id === conversationId)
    if (!conv) throw new Error('conversation not found')
    await delay(180)
    conv.title = title
    return { conversation: structuredClone(conv) }
  },

  // 主题对话描述：会话字段写入（chat-header 描述行点击编辑）
  async setConversationDescription(
    conversationId: string,
    description: string
  ): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    await delay(180)
    s.conversations = s.conversations.map((c) =>
      c.id === conversationId ? { ...c, description } : c
    )
    const conversation = s.conversations.find((c) => c.id === conversationId)
    if (!conversation) throw new Error('conversation not found: ' + conversationId)
    return { conversation: structuredClone(conversation) }
  },

  async deleteConversation(conversationId: string): Promise<{ removedId: string }> {
    const s = ensureState()
    await delay(260)
    s.conversations = s.conversations.filter((c) => c.id !== conversationId)
    s.messages = s.messages.filter((m) => m.conversationId !== conversationId)
    s.sessions = s.sessions.filter((item) => item.conversationId !== conversationId)
    return { removedId: conversationId }
  },

  // 归档：打 archived 标记——常规列表不显示、「归档」筛选栏可见；消息记录保留
  async archiveConversation(conversationId: string, archived = true): Promise<{ removedId: string }> {
    const s = ensureState()
    await delay(260)
    s.conversations = s.conversations.map((c) =>
      c.id === conversationId ? { ...c, archived, pinned: archived ? false : c.pinned } : c
    )
    return { removedId: conversationId }
  },

  // 清空消息记录：会话保留在列表（预览一并清空），消息全部移除
  async clearConversationMessages(conversationId: string): Promise<{ conversationId: string }> {
    const s = ensureState()
    await delay(260)
    s.messages = s.messages.filter((m) => m.conversationId !== conversationId)
    s.conversations = s.conversations.map((c) =>
      c.id === conversationId ? { ...c, preview: '', unread: 0 } : c
    )
    return { conversationId }
  },

  async pinConversation(
    conversationId: string,
    pinned: boolean
  ): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    await delay(200)
    s.conversations = s.conversations.map((c) =>
      c.id === conversationId ? { ...c, pinned } : c
    )
    const conversation = s.conversations.find((c) => c.id === conversationId)
    if (!conversation) throw new Error('conversation not found: ' + conversationId)
    return { conversation: structuredClone(conversation) }
  },

  async setConversationAgent(
    conversationId: string,
    agentId: string
  ): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    const conv = s.conversations.find((c) => c.id === conversationId)
    if (!conv) throw new Error('conversation not found')
    await delay(180)
    conv.agentId = agentId
    if (!conv.participantIds.includes(agentId)) conv.participantIds.push(agentId)
    return { conversation: structuredClone(conv) }
  },

  async addConversationTag(
    conversationId: string,
    tag: string
  ): Promise<{ conversation: ConversationSummary }> {
    const s = ensureState()
    const conv = s.conversations.find((c) => c.id === conversationId)
    if (!conv) throw new Error('conversation not found')
    await delay(180)
    conv.tags = conv.tags ?? []
    if (tag && !conv.tags.includes(tag)) conv.tags.push(tag)
    return { conversation: structuredClone(conv) }
  },

  async setAvatar(dataUrl: string): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    s.currentUserAvatar = dataUrl
    return structuredClone({ snapshot: s })
  },

  async resolveApproval(
    approvalId: string,
    decision: ToolApprovalDecision
  ): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    await delay(180)
    const msg = s.messages.find((m) => m.approval?.id === approvalId)
    if (!msg || !msg.approval) throw new Error('approval not found')
    // 决策写回消息（选项卡锁定）；真后端在此落策略（allow-always 写白名单 / deny 记拒绝历史）
    msg.approval.decision = decision
    return { snapshot: structuredClone(s) }
  },

  // 编排案三个下拉：改了就是最终值（卡过了就锁，不许再改）
  async updatePlan(planId: string, patch: PlanPatch): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    const { plan } = planOf(s, planId)
    if (plan.status !== 'pending') throw new Error('plan already resolved: ' + planId)
    if (patch.shellId !== undefined) {
      if (!s.runtimeShells.some((shell) => shell.id === patch.shellId)) throw new Error('unknown shell: ' + patch.shellId)
      plan.shellId = patch.shellId
    }
    if (patch.plannerModel !== undefined) {
      if (!s.planModels.planner.includes(patch.plannerModel)) throw new Error('unknown planner model: ' + patch.plannerModel)
      plan.plannerModel = patch.plannerModel
    }
    if (patch.executorModel !== undefined) {
      if (!s.planModels.executor.includes(patch.executorModel)) {
        throw new Error('unknown executor model: ' + patch.executorModel)
      }
      plan.executorModel = patch.executorModel
    }
    return { snapshot: structuredClone(s) }
  },

  // 编排案过卡：允许 = 直接发车；拒绝 = 不发；提意见 = 它带着意见改案、重推下一版
  async resolvePlan(
    planId: string,
    decision: PlanDecision,
    comment?: string
  ): Promise<{ snapshot: ChatWorkspaceSnapshot; followUpMs?: number }> {
    const s = ensureState()
    const { message, plan } = planOf(s, planId)
    const text = comment?.trim()
    if (decision === 'revise' && !text) throw new Error('revise needs a comment')
    await delay(180)
    if (plan.status !== 'pending') throw new Error('plan already resolved: ' + planId)
    plan.comment = text || undefined
    plan.resolvedAt = nowTime()
    // 你说的话进对话流（引用那张卡）——和在输入坞里回它一样
    if (text) {
      const mine: Message = {
        id: nextId('msg'),
        conversationId: message.conversationId,
        sessionId: message.sessionId,
        senderId: s.currentUserId,
        senderType: 'human',
        content: text,
        timestamp: plan.resolvedAt,
        deliveryStatus: 'sent',
        replyTo: { id: message.id, content: plan.title, senderType: 'agent' }
      }
      s.messages.push(mine)
      bumpContext(s, mine.sessionId, text.length)
    }
    if (decision === 'revise') {
      plan.status = 'revising'
      // 真后端这里是编排脑子在想；演示里隔一会儿把下一版落进内存（下次读快照时才看得见、才落盘）
      window.setTimeout(() => pushRevision(s, message), REVISE_FOLLOW_UP_MS - 600)
      return { snapshot: structuredClone(s), followUpMs: REVISE_FOLLOW_UP_MS }
    }
    plan.status = decision === 'approve' ? 'approved' : 'rejected'
    return { snapshot: structuredClone(s) }
  },

  async setActiveRuntimeShell(shellId: string): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    await delay(180)
    const shell = s.runtimeShells.find((r) => r.id === shellId)
    if (!shell) throw new Error('runtime shell not found')
    s.activeRuntimeShellId = shellId
    // 切壳 = 全体 Agent 换 runtime（气泡落款同步改写，mock 语义；真后端由 shell 会话承接）
    for (const agent of s.agents) agent.runtime = shell.label
    return { snapshot: structuredClone(s) }
  },

  async switchSession(sessionId: string): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    if (!s.sessions.some((item) => item.id === sessionId)) throw new Error('session not found: ' + sessionId)
    await delay(120)
    s.activeSessionId = sessionId
    return { snapshot: structuredClone(s) }
  },

  // 新开一段：插在该对话主 session 之后、开完即激活；上下文从零起（命中率要等有数据才有）
  async createSession(input: {
    conversationId: string
    kind?: SessionKind
  }): Promise<{ snapshot: ChatWorkspaceSnapshot }> {
    const s = ensureState()
    const mine = s.sessions.filter((item) => item.conversationId === input.conversationId)
    const primary = mine[0]
    const kind: SessionKind = input.kind ?? 'chat'
    const stamp = nowTime()
    const session: ChatSession = {
      id: nextId('sess'),
      conversationId: input.conversationId,
      kind,
      label: kind === 'orchestration' ? '编排 · 新任务' : `新对话 · ${stamp}`,
      runtime: primary?.runtime,
      model: primary?.model ?? 'GLM-5.3',
      contextLimit: primary?.contextLimit ?? 1000000,
      contextUsed: 0,
      compactAt: primary?.compactAt ?? 650000,
      cacheHitRate: null,
      compactions: 0,
      startedAt: stamp,
      lastActiveAt: stamp
    }
    await delay(180)
    s.sessions.splice(primary ? s.sessions.indexOf(primary) + 1 : s.sessions.length, 0, session)
    s.activeSessionId = session.id
    return { snapshot: structuredClone(s) }
  }
}
