import type {
  HeartbeatDataSource,
  HeartbeatNode,
  HeartbeatSnapshot
} from '../contracts/heartbeat'

/**
 * Mock 心跳源：模拟 reader v0 的统一触感事件账（push 型，与 runtime mock 同节拍家风）。
 * beginTurn() 开一轮工作：工具事件 burst（静态映射表语义翻译，零延迟）→
 * 长静默段补「在想」→ message_end 落 heartbeat → 收束淡出。
 * 分身事件挂 runtime fixture 的稳定成员位 id（成员位给结构，UI 侧配名）。
 * 将来接真数据源（connector 出站长连推触感事件）只换本文件，UI 零改动。
 */

let state: HeartbeatSnapshot = {
  agentId: 'agent-pianist',
  state: 'idle',
  nodes: []
}
const listeners = new Set<() => void>()
let timer: number | null = null

const TICK_MS = 1400

/* ---------- 语义映射表（reader classifyToolUse 静态起步档：翻到工具级，不翻参数级） ---------- */

const TOOL_PHRASES: Record<string, string> = {
  search_web: '在搜索资料',
  fetch_url: '在抓网页',
  read_file: '在读文件',
  write_file: '在写文件',
  edit_file: '在改文件',
  list_dir: '在翻目录',
  run_terminal: '在跑命令',
  recall_memory: '在翻记忆',
  delegate_task: '在派分身干活'
}

/** 机械面参数摘要池（machineLine = 工具名 + 参数样本，排障用） */
const TOOL_ARGS: Record<string, string[]> = {
  search_web: ['"行业报告 竞品定价"', '"磨豆机 品类 调研"'],
  fetch_url: ['example.com/report/ch2', 'docs.example.com/api'],
  read_file: ['reports/ch2-draft.md', 'data/competitors.json'],
  write_file: ['reports/ch2-draft.md', 'notes/outline.md'],
  edit_file: ['reports/ch2-draft.md'],
  list_dir: ['reports/', 'data/'],
  run_terminal: ['node stats.js --quiet', 'git status --short'],
  recall_memory: ['十月 账本事件', '竞品动态 简报'],
  delegate_task: ['比对第1章数据口径']
}

/** 一轮工作的工具序列脚本池（beginTurn 抽一段；delegate_task 后 1-2 拍挂分身） */
const TURN_SCRIPTS: string[][] = [
  ['recall_memory', 'search_web', 'fetch_url', 'read_file', 'write_file'],
  ['list_dir', 'read_file', 'edit_file', 'run_terminal'],
  ['recall_memory', 'delegate_task', 'search_web', 'write_file'],
  ['search_web', 'read_file', 'write_file', 'run_terminal', 'edit_file']
]

/** 分身成员位（挂 runtime fixture 的稳定 id；UI 从 runtime 快照配名） */
const CLONE_WORKER_ID = 'worker-clone-1'

const THINKING_LINE = '在想'
const HEARTBEAT_LINE = '这一轮说完了'
const MAX_NODES = 12
/** heartbeat 落账后的余韵拍数（拍尽清账退场） */
const FADE_TICKS = 3

let script: string[] = []
let scriptIndex = 0
/** 下一个事件的倒计时（tick 数） */
let nextIn = 0
/** 距上一个事件的静默拍数（≥2 拍补「在想」） */
let quietTicks = 0
/** heartbeat 后的收束倒计时（拍数归零 → idle 清账） */
let fadeTicks = 0
let nodeSeq = 0

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function pushNode(node: Omit<HeartbeatNode, 'id' | 'agoSec'>): void {
  nodeSeq += 1
  state.nodes = [...state.nodes, { id: `hb-${nodeSeq}`, agoSec: 0, ...node }].slice(-MAX_NODES)
  notify()
}

function scheduleNext(): void {
  if (scriptIndex >= script.length) {
    // 工具 burst 收尾：留 1-2 拍静默（若静默已补「在想」则顺延），随后落 heartbeat
    nextIn = 1 + Math.floor(Math.random() * 2)
    return
  }
  nextIn = 1 + Math.floor(Math.random() * 2)
}

function tick(): void {
  let dirty = false

  // 节点账龄爬行
  for (const node of state.nodes) {
    node.agoSec += 1
  }
  dirty = true

  if (state.state === 'working') {
    if (nextIn > 0) {
      nextIn -= 1
      quietTicks += 1
      // 长静默段（message_end 前无工具事件）=「在想」，不是死了
      if (quietTicks >= 2 && scriptIndex < script.length) {
        const last = state.nodes[state.nodes.length - 1]
        if (!last || last.kind !== 'thinking') {
          pushNode({ kind: 'thinking', plainLine: THINKING_LINE, machineLine: undefined, active: true })
          return
        }
        dirty = true
      }
    } else if (scriptIndex < script.length) {
      const tool = script[scriptIndex]
      scriptIndex += 1
      quietTicks = 0
      // delegate_task 后 1-2 拍的工具事件挂到分身（成员位归属）
      const delegated =
        scriptIndex >= 2 && script[scriptIndex - 2] === 'delegate_task' && Math.random() < 0.8
      pushNode({
        kind: 'tool',
        tool,
        plainLine: TOOL_PHRASES[tool] ?? `在调用 ${tool}`,
        machineLine: `${tool} · ${pick(TOOL_ARGS[tool] ?? ['—'])}`,
        workerId: delegated ? CLONE_WORKER_ID : undefined,
        active: true
      })
      // 上一根同源节点翻完成（同 agent 或同 worker 的前一根 active 落定）
      markPrecedingDone()
      scheduleNext()
    } else if (nextIn <= 0 && quietTicks >= 1) {
      // message_end：一轮工作收束的脉冲；翻 idle（树转余韵档，fade 拍数归零后清账退场）
      pushNode({ kind: 'heartbeat', plainLine: HEARTBEAT_LINE, machineLine: undefined, active: false })
      markPrecedingDone()
      script = []
      quietTicks = 0
      state = { ...state, state: 'idle' }
      fadeTicks = FADE_TICKS
    }
  } else if (fadeTicks > 0) {
    fadeTicks -= 1
    if (fadeTicks <= 0) {
      state.nodes = []
      dirty = true
    }
  }

  if (dirty) notify()
}

/** 新事件落账后，把前面同归属的 active 节点翻完成 */
function markPrecedingDone(): void {
  const last = state.nodes[state.nodes.length - 1]
  if (!last) return
  for (let i = state.nodes.length - 2; i >= 0; i -= 1) {
    const node = state.nodes[i]
    if (node.workerId !== last.workerId) continue
    if (node.active) {
      node.active = false
      notify()
    }
    break
  }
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

export const mockHeartbeatDataSource: HeartbeatDataSource = {
  async getSnapshot(): Promise<HeartbeatSnapshot> {
    return structuredClone(state)
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    startTimer()
    return () => {
      listeners.delete(listener)
      stopTimerIfIdle()
    }
  },

  beginTurn(): void {
    if (state.state === 'working') return
    script = pick(TURN_SCRIPTS)
    scriptIndex = 0
    quietTicks = 0
    fadeTicks = 0
    nextIn = 1
    state = { ...state, state: 'working', nodes: [] }
    notify()
  }
}
