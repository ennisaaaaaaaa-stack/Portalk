import { useEffect, useState } from 'react'
import { agentRuntimeDataSource } from '../data/adapters'
import type { AgentRuntimeSnapshot } from '../data/contracts/agentRuntime'

/** 构建标记（同各 primitive 的 HOT_BUILD）：模块每次（热）求值都是一个全新的字符串，放进订阅 effect 的依赖。
 *  没有它，热更新后 effect 不重跑，订阅还挂在上一版数据源实例上——那一版的内存态是旧形状。
 *  2026-12-06 九十三轮真窗黑屏就是这么来的：下午给壳加了底模册，真窗靠热更新换上了新组件，这个钩子却还喂着
 *  旧实例的快照（壳上没有 models），一点开编排浮层就 TypeError，整棵树被卸掉。带上它，热更新后先退订旧实例
 *  （旧实例没人听了就停表）、改订新实例 */
const HOT_BUILD = `useAgentRuntime build ${Math.random().toString(36).slice(2)}`

/**
 * 订阅实时 agent runtime 快照（项目首个订阅 hook，风格对齐 useClock）。
 * 首帧拉一次，之后数据源每有节拍变化即重拉；卸载时退订（mock 源随之停表）。
 * 首帧前返回 null，面板延迟渲染。
 */
export function useAgentRuntime(): AgentRuntimeSnapshot | null {
  const [runtime, setRuntime] = useState<AgentRuntimeSnapshot | null>(null)

  useEffect(() => {
    let active = true
    const pull = () => {
      void agentRuntimeDataSource.getSnapshot().then((next) => {
        if (active) setRuntime(next)
      })
    }
    pull()
    const unsubscribe = agentRuntimeDataSource.subscribe(pull)
    return () => {
      active = false
      unsubscribe()
    }
  }, [HOT_BUILD])

  return runtime
}
