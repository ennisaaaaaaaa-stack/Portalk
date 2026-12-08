import {
  Activity,
  Brain,
  Cog,
  FileText,
  Folder,
  Ghost,
  Globe,
  Network,
  PenLine,
  Pencil,
  Search,
  Terminal
} from 'lucide-react'
import type { HeartbeatNode, HeartbeatSnapshot } from '../../data/contracts/heartbeat'
import { HEARTBEAT_VISIBLE_NODES } from '../../data/contracts/heartbeat'
import { ParticleOrb } from '../primitives/ParticleOrb'

/**
 * 心跳树（P2 呈现件）：agent 活动的语义账，挂在消息流的 agent-activity 槽位。
 * 11-18 定案：显示「在干什么」不是只显示「活着」——节点直显人话（plainLine），
 * 原始工具 detail 留节点里给排障（hover 玻璃小标 = machineLine，审批卡双层同家风）；
 * worker 事件缩进并配成员位标签（小幽灵 + 短号，同编排浮层的 subagent 行；2026-12-06 九十四轮用户
 * 「分身都用小 ghost 符号」）；只留最近几根，更旧的折叠计数；
 * 「在想」呼吸点、收束 heartbeat 脉冲。纯展示件：数据由 useHeartbeat 订阅推送。
 */

/** 工具名 → 语义图标（映射表只认工具标识，不认翻译文案） */
const TOOL_ICONS: Record<string, typeof Search> = {
  search_web: Search,
  fetch_url: Globe,
  read_file: FileText,
  write_file: PenLine,
  edit_file: Pencil,
  list_dir: Folder,
  run_terminal: Terminal,
  recall_memory: Brain,
  delegate_task: Network
}

function HeartbeatLine({
  node,
  workerName
}: {
  node: HeartbeatNode
  workerName?: string
}): React.JSX.Element {
  const ToolIcon = node.tool ? (TOOL_ICONS[node.tool] ?? Cog) : undefined
  const Glyph = node.kind === 'heartbeat' ? Activity : ToolIcon
  return (
    <li
      className={`heartbeat-line${node.workerId ? ' is-worker' : ''}`}
      data-kind={node.kind}
      data-active={node.active || undefined}
    >
      <span className="heartbeat-line__glyph" aria-hidden="true">
        {node.kind === 'thinking' ? <i className="hb-think-dot" /> : null}
        {Glyph ? <Glyph size={12} strokeWidth={2} /> : null}
      </span>
      {node.workerId ? (
        <span className="heartbeat-line__who">
          <Ghost size="1.15em" strokeWidth={2} aria-hidden="true" />
          {workerName ?? '—'}
        </span>
      ) : null}
      <span className="heartbeat-line__text">{node.plainLine}</span>
      {node.kind === 'tool' && node.active ? (
        <span className="type-caret" aria-hidden="true" />
      ) : null}
      {node.machineLine ? (
        <span className="heartbeat-line__tip" role="tooltip">
          {node.machineLine}
        </span>
      ) : null}
    </li>
  )
}

export function HeartbeatTree({
  snapshot,
  workerNames
}: {
  snapshot: HeartbeatSnapshot
  /** 成员位 id → 显示短号（runtime 快照配名；配不上就只有幽灵 +「—」） */
  workerNames?: Record<string, string>
}): React.JSX.Element {
  const visible = snapshot.nodes.slice(-HEARTBEAT_VISIBLE_NODES)
  const folded = snapshot.nodes.length - visible.length

  return (
    <article className="message-row agent-activity heartbeat" data-mine={false}>
      {/* 工作态粒子球（活动行同款 40.8 档）；收束后停拍转静态 */}
      <ParticleOrb size={40.8} seed={13} active={snapshot.state === 'working'} />
      <div className="agent-activity__body heartbeat-tree" data-state={snapshot.state}>
        {folded > 0 ? (
          <span className="heartbeat-tree__fold">…{folded} 拍之前</span>
        ) : null}
        <ul className="heartbeat-tree__lines">
          {visible.map((node) => (
            <HeartbeatLine key={node.id} node={node} workerName={node.workerId ? workerNames?.[node.workerId] : undefined} />
          ))}
        </ul>
      </div>
    </article>
  )
}
