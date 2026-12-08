import { useId } from 'react'
import type { ChatSession } from '../../data/contracts/chat'
import { LiquidFill } from '../primitives/LiquidFill'
import { formatTokens } from './formatTokens'

/** 容量条的分档：过了压缩线 = warn，九成以上 = danger */
function levelOf(session: ChatSession): 'ok' | 'warn' | 'danger' {
  if (session.contextUsed >= session.contextLimit * 0.9) return 'danger'
  if (session.contextUsed >= session.compactAt) return 'warn'
  return 'ok'
}

/** 度盘弧：270° 表盘（开口朝下），圆心 (10,10) 半径 7.4；弧长 = 2πr × 3/4 */
const ARC_PATH = 'M 4.77 15.23 A 7.4 7.4 0 1 1 15.23 15.23'
const ARC_LENGTH = 2 * Math.PI * 7.4 * 0.75

/**
 * 缓存命中率的度数（SVG 弧，不用 LiquidRing：那是按骑缝章 57px 调的逐像素铬环，缩到 20px 只剩一根细线，
 * 还要多养一个逐像素循环）。轨道银灰，值弧 = 容量条同一支渐变；0 = 不画值弧（空盘）。id 只在本组件内唯一即可
 */
function HitArc({ rate }: { rate: number }): React.JSX.Element {
  const gradientId = `hit-arc-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg className="cache-gauge__dial" viewBox="0 0 20 20" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
          <stop className="cache-gauge__stop cache-gauge__stop--deep" offset="0" />
          <stop className="cache-gauge__stop cache-gauge__stop--light" offset="1" />
        </linearGradient>
      </defs>
      <path className="cache-gauge__track" d={ARC_PATH} />
      {rate > 0 ? (
        <path
          className="cache-gauge__value"
          d={ARC_PATH}
          style={{ stroke: `url(#${gradientId})`, strokeDasharray: ARC_LENGTH, strokeDashoffset: ARC_LENGTH * (1 - Math.min(1, rate)) }}
        />
      ) : null}
    </svg>
  )
}

/**
 * 上栏第三行右半（2026-12-06 用户「上下文容量条 + 平均缓存命中率度数」）：读当前 session。
 * - 上下文容量条：占用 / 底模窗容量，竖刻度 = 压缩线（底模容量 65% 的口径）；填充是液态水银（LiquidFill，
 *   九十三轮用户「上下文容量条的填充也做成液态金属吧」）——过了压缩线水银泛红、九成更红：同一支异常红
 *   （= Retry 的字色；九十四轮用户「不要放绿色、黄色元素…红色也要和 Retry 那个字色走同一个颜色」，
 *   原先是琥珀 / 朱砂两档）
 * - 缓存命中率度数：270° 度盘弧灌到命中率，读数在旁边；没数据 = 空盘 + 「—」
 * 两件都是只读仪表，细目走 title / aria；默认就是折叠态（项目规矩：上下文检查器不占正文空间）
 */
export function ContextMeters({ session }: { session: ChatSession }): React.JSX.Element {
  const limit = Math.max(1, session.contextLimit)
  const used = Math.min(Math.max(0, session.contextUsed), limit)
  const percent = (used / limit) * 100
  const compactPercent = session.compactAt > 0 ? Math.min(100, (session.compactAt / limit) * 100) : 65
  const hitPercent = session.cacheHitRate === null ? null : Math.round(session.cacheHitRate * 100)
  const level = levelOf(session)
  const contextTip = `上下文容量：已用 ${used.toLocaleString()} / ${limit.toLocaleString()} tokens，压缩线 ${Math.round(compactPercent)}%${
    session.compactions > 0 ? `，已压缩 ${session.compactions} 次` : ''
  }`
  const hitTip = hitPercent === null ? '平均缓存命中率：还没有数据' : `平均缓存命中率 ${hitPercent}%`
  return (
    <div className="chat-meters">
      <div
        className="ctx-meter"
        data-level={level}
        role="meter"
        aria-label="上下文容量"
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${used.toLocaleString()} / ${limit.toLocaleString()} tokens`}
        title={contextTip}
      >
        <span className="chat-meters__label">上下文</span>
        <span className="ctx-meter__bar" aria-hidden="true">
          <LiquidFill value={used / limit} mood={level} className="ctx-meter__liquid" />
          {compactPercent < 100 ? (
            <span className="ctx-meter__limit" style={{ left: `${compactPercent}%` }} />
          ) : null}
        </span>
        <span className="chat-meters__value">
          {formatTokens(used)} / {formatTokens(limit)}
        </span>
      </div>
      <div className="cache-gauge" title={hitTip}>
        <HitArc rate={hitPercent === null ? 0 : hitPercent / 100} />
        <span className="chat-meters__value">{hitPercent === null ? '—' : `${hitPercent}%`}</span>
        <span className="chat-meters__label">缓存命中</span>
      </div>
    </div>
  )
}
