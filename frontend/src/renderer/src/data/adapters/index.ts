import type { AgentRuntimeDataSource } from '../contracts/agentRuntime'
import type { ChatDataSource } from '../contracts/chat'
import type { HeartbeatDataSource } from '../contracts/heartbeat'
import { mockAgentRuntimeDataSource } from './mockAgentRuntimeDataSource'
import { mockChatDataSource } from './mockChatDataSource'
import { mockHeartbeatDataSource } from './mockHeartbeatDataSource'

export const chatDataSource: ChatDataSource = mockChatDataSource

/** 实时 subagent 态势源（push 型）；将来接真运行时只换这里的实现 */
export const agentRuntimeDataSource: AgentRuntimeDataSource = mockAgentRuntimeDataSource

/** 心跳源（reader v0 触感事件的演示替身，push 型）；接线后换 connector 长连实现 */
export const heartbeatDataSource: HeartbeatDataSource = mockHeartbeatDataSource
