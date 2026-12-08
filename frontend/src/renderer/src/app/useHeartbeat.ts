import { useEffect, useState } from 'react'
import { heartbeatDataSource } from '../data/adapters'
import type { HeartbeatSnapshot } from '../data/contracts/heartbeat'

/** 构建标记（同 useAgentRuntime 的 HOT_BUILD）：模块每次（热）求值都是一个全新的字符串，放进订阅 effect 的依赖。
 *  没有它，数据源热更新后 effect 不重跑，订阅还挂在上一版实例上（九十三轮真窗黑屏就是这么来的） */
const HOT_BUILD = `useHeartbeat build ${Math.random().toString(36).slice(2)}`

/**
 * 订阅心跳快照（风格对齐 useAgentRuntime）。
 * 首帧拉一次，之后数据源每有节拍变化即重拉；卸载时退订（mock 源随之停表）。
 * 首帧前返回 null，树延迟渲染。
 */
export function useHeartbeat(): HeartbeatSnapshot | null {
  const [heartbeat, setHeartbeat] = useState<HeartbeatSnapshot | null>(null)

  useEffect(() => {
    let active = true
    const pull = () => {
      void heartbeatDataSource.getSnapshot().then((next) => {
        if (active) setHeartbeat(next)
      })
    }
    pull()
    const unsubscribe = heartbeatDataSource.subscribe(pull)
    return () => {
      active = false
      unsubscribe()
    }
  }, [HOT_BUILD])

  return heartbeat
}
