import {
  AlarmClock,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  Cog,
  Keyboard,
  CircleDashed,
  CircleCheck,
  Copy,
  FileText,
  Folder,
  Forward,
  Hourglass,
  Languages,
  Layers,
  Merge,
  MessageCircle,
  Mic,
  Minus,
  MoreHorizontal,
  Network,
  Orbit as OrbitIcon,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Reply,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Tag,
  Trash2,
  Settings as SettingsGear,
  UserRound,
  Waves,
  X
} from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TOKENS_REV_EVENT, setParticleGrade } from '../design-system/accentHue'
import { setAmbientFrozen, ambientFrozen } from '../design-system/ambient'
import { BACKDROP_SOLVED_EVENT, sampleBackdropLum } from '../design-system/backdropLum'
import { activeScene, type SceneId } from '../design-system/backdropScene'
import LiquidGlass from 'liquid-glass-react'
import portalkLogo from '../assets/portalk-logo.png'
import agentDefaultAvatar from '../assets/agent-default-avatar.png'
import topicDefaultAvatar from '../assets/topic-default-avatar.png'
import { DotMatrixTime } from '../components/primitives/DotMatrixTime'
import { GlassSurface } from '../components/primitives/GlassSurface'
import { IconButton } from '../components/primitives/IconButton'
import { ParticleOrb } from '../components/primitives/ParticleOrb'
import { LiquidBar } from '../components/primitives/LiquidBar'
import { LiquidLogo } from '../components/primitives/LiquidLogo'
import { LiquidRing } from '../components/primitives/LiquidRing'
import {
  ContextMenuOverlay,
  MenuCheck,
  type ContextMenuItem,
  type ContextMenuState
} from '../components/chat/ContextMenuOverlay'
import { ForwardCard } from '../components/chat/ForwardCard'
import { ForwardDialog } from '../components/chat/ForwardDialog'
import { MultiSelectBar } from '../components/chat/MultiSelectBar'
import { SendFailure } from '../components/chat/SendFailure'
import { VoiceBar } from '../components/chat/VoiceBar'
import { SettingsModal } from '../components/settings/SettingsModal'
import { AgentRuntimePanel } from '../components/runtime/AgentRuntimePanel'
import { OrchestrationStrip } from '../components/runtime/OrchestrationStrip'
import { ContextMeters } from '../components/chat/ContextMeters'
import { SessionSwitch } from '../components/chat/SessionSwitch'
import { HeartbeatTree } from '../components/chat/HeartbeatTree'
import { PlanBubble, type PlanKit } from '../components/chat/PlanBubble'
import { RefractionCanvas, RefractionGlass } from '../components/primitives/RefractionGlass'
import { RefractionOverlay } from '../components/primitives/RefractionOverlay'
import { MeteorBackdrop } from '../components/primitives/MeteorBackdrop'
import { RippleBackdrop } from '../components/primitives/RippleBackdrop'
import { agentRuntimeDataSource, chatDataSource, heartbeatDataSource } from '../data/adapters'
import { useAgentRuntime } from './useAgentRuntime'
import { useHeartbeat } from './useHeartbeat'
import type {
  ChatWorkspaceSnapshot,
  ConversationSummary,
  FavoriteItem,
  Message,
  MessageApproval,
  RuntimeShell,
  ToolApprovalDecision
} from '../data/contracts/chat'

type WindowPreset = 'compact' | 'standard' | 'reference'

const presenceLabel = {
  working: '进行中',
  online: '在线',
  waiting: '等待中',
  offline: '离线'
} as const

const taskStatusLabel = {
  running: '进行中',
  processing: '处理中',
  waiting: '等待中',
  done: '已完成'
} as const

const taskStatusIcon = {
  running: Waves,
  processing: Layers,
  waiting: Hourglass,
  done: Check
} as const

/** 冰霜背板重栅格化踢脚：色相 token 连续写入后，Chromium 合成器偶发不重绘
 *  ::before 的 backdrop 层（计算值已变、像素仍是旧帧——2026-11-15 输入坞事故：
 *  40px 模糊注入零像素差）。TOKENS_REV_EVENT 时给 body 挂 0.001° 扰动类，
 *  强制全部冰霜层重栅格，两帧后撤除。 */
/** 启动时对当前默认背景做亮度采样（光罩/墨罩自适应 + 字色解算的初始值） */
function useBackdropLumBootstrap(): void {
  useEffect(() => {
    const url = getComputedStyle(document.documentElement)
      .getPropertyValue('--orbit-background-image')
      .trim()
      .replace(/^url\(|\)$/g, '')
      .replace(/['"]/g, '')
    if (url) void sampleBackdropLum(url)
  }, [])
}

function useFrostBackdropKick(): void {
  useEffect(() => {
    const onTokensRev = () => {
      document.body.classList.add('frost-kick')
      requestAnimationFrame(() => {
        requestAnimationFrame(() => document.body.classList.remove('frost-kick'))
      })
    }
    window.addEventListener(TOKENS_REV_EVENT, onTokensRev)
    return () => window.removeEventListener(TOKENS_REV_EVENT, onTokensRev)
  }, [])
}

function useClock(): { date: string; time: string; weekday: string } {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => {
      // 环境总闸：遮罩浮窗打开时时钟冻结（暗区闪烁根修之一）；关闭即追平真实时间
      if (ambientFrozen()) return
      setNow(new Date())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  const parts = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now)
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''

  return {
    date: `${getPart('year')}.${getPart('month')}.${getPart('day')}`,
    time: new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(now),
    weekday: new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now).toUpperCase()
  }
}

/**
 * 顶部导航带（原始骨架 1+2）：左右对称横带（窗口 21%→79%），
 * 底边中心为二次贝塞尔抛物线拱（严格对称、无尖头、顺滑），
 * 头像球（骨架 2）= "眼睛"，是左右两半 UI 按钮的分割中心。
 * 玻璃材质与左栏/输入坞/右栏完全同配方（2026-11-15 统一）：.eye-tab-glass 蒙版层
 * （::before frost+backdrop / ::after 光场+背景副本细节层），svg 只描银边不填墨。
 * viewBox 即 1600x1000 参考窗口的 px 坐标（带宽 5.56rem=89px）。
 */
/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进量几何的 effect 依赖。
 *  Fast Refresh 只重渲染、不重跑依赖没变的 effect——不加重跑，热更新后新代码会读到上一版的几何对象
 *  （实测：真窗里拐角字段不存在，路径算出 NaN，左半边的线整条消失）。
 *  不用 Symbol：React 开发版比较依赖时会把依赖数组拼成字符串（长度变化的警告分支），Symbol 一拼就抛异常、
 *  整棵树被卸载（2026-11-29 真窗白屏实锤）
 *  换成新组件函数的那一刻标记就变，effect 当即用新闭包重跑；生产构建里无感 */
const HOT_BUILD = `App build r30b ${Math.random().toString(36).slice(2)}`

/** 顶带装饰线的几何（px，顶栏坐标系；顶栏贴着窗口顶，所以纵坐标就是离窗口顶的距离） */
interface TopContourGeo {
  width: number
  height: number
  top: number
  lidY: number
  fade: number
  period: number
  /** 窗口边框：离窗口四边的距离、折角斜切边的竖向 / 横向边长、右侧竖线的横坐标、底边的纵坐标、右侧竖线的起点 */
  frame: { inset: number; chamferV: number; chamferH: number; rightX: number; bottomY: number; rightEnd: number }
  left: { waistTop: number; vertex: number; foot: number }
  right: { foot: number; vertex: number; waistTop: number; end: number }
  /** 底边线上的开口（横坐标区间，升序）：左下粒子球正下方 */
  cuts: [number, number][]
}

/** 文字列左缘的横坐标（视口坐标）：装饰线顶点（腰 ↔ 底边的拐点）落在这条线上——名字首字符 = 气泡左缘
 *  （2026-11-29 用户「字母和气泡的对齐跟这个点走怎么样」，红笔从顶点垂直往下画到首条消息）。
 *  量不到文字块就退回标题首字符的左缘，再退回标题盒子的左缘 */
function measureChatTextX(): number | null {
  const text = document.querySelector('.chat-header__text')
  if (text) {
    const rect = text.getBoundingClientRect()
    if (rect.width > 4) return rect.left
  }
  const title = document.querySelector('.chat-header__text h2')
  if (!title) return null
  const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    const offset = text.search(/\S/)
    if (offset < 0) continue
    const range = document.createRange()
    range.setStart(node, offset)
    range.setEnd(node, offset + 1)
    return range.getBoundingClientRect().left
  }
  return title.getBoundingClientRect().left
}

/** 实测顶带装饰线的几何：tab 带的轮廓（.eye-tab 的 viewBox 是 928×89：斜切腰 0→64、底边、拱脚 376/552）、
 *  对话头头像右缘、窗口按钮、窗口尺寸、粒子球。间距全部走 rem token，随根字号等比 */
function measureTopContour(): TopContourGeo | null {
  const bar = document.querySelector('.top-bar')
  const tab = document.querySelector('.eye-tab')
  if (!bar || !tab) return null
  const barRect = bar.getBoundingClientRect()
  const band = tab.getBoundingClientRect()
  if (band.width < 40 || band.height < 8) return null
  const cs = getComputedStyle(document.documentElement)
  const rem = parseFloat(cs.fontSize) || 16
  /** 长度 token → px（rem 按根字号换算；s 之类的时间取数值）；缺失或非法回退（fallback 按 rem 计） */
  const px = (name: string, fallbackRem: number): number => {
    const raw = cs.getPropertyValue(name).trim()
    const value = parseFloat(raw)
    if (!Number.isFinite(value)) return fallbackRem * rem
    return raw.endsWith('rem') ? value * rem : value
  }
  const gap = px('--orbit-top-contour-gap', 0.8)
  const fade = px('--orbit-top-contour-fade', 2.4)
  const controlsGap = px('--orbit-top-contour-controls-gap', 1.6)
  // 窗口边框离四边的距离（顶点要用它算腰的竖向落差，所以先于顶点声明）
  const inset = px('--orbit-top-contour-top', 1.25)
  const x = (viewBoxX: number): number => band.left - barRect.left + (viewBoxX * band.width) / 928
  // 腰的横向斜率（与带自身一致：viewBox 里 (0,0) → (64,89)），装饰线的腰与它平行；折角也用这个角度
  const slopeX = (64 * band.width) / 928 / band.height
  // 等距（2026-11-30 用户「装饰线离 tab 边和腰的垂直距离得是完全一致的，都按照目前的腰间距来」）：
  // 顶点落在文字列左缘上（量不到才退回：按名义间距从带的左下角反推）；腰过顶点、与带的腰平行；
  // 底边离带底边的距离 d 由这两条反解——带的腰延长到 y = 带底 + d 处，横坐标比顶点靠右 d·√(1+k²)（k = 腰的横向斜率），
  // 带的左下角又比它靠左 k·d，所以 带左下角 x − 顶点 x = d·(√(1+k²) − k)。两边就都是垂直距离 d
  const reach = Math.sqrt(1 + slopeX * slopeX) - slopeX
  const textX = measureChatTextX()
  const vertexL = textX !== null ? textX - barRect.left : x(64) - reach * gap
  const lidY = band.bottom - barRect.top + (x(64) - vertexL) / reach
  const vertexR = 2 * x(464) - vertexL
  const controls = document.querySelector('.window-controls')
  const controlsRect = controls ? controls.getBoundingClientRect() : null
  // 右上那段的终点：窗口按钮左侧留间隙；窗口边框离四边同一个距离（顶边段离顶 = 边框离边，拐角才是正的）
  const rightEnd = controlsRect ? controlsRect.bottom - barRect.top + controlsGap : inset * 2.6
  const chamferV = px('--orbit-top-contour-chamfer', 1.5)
  const bottomY = window.innerHeight - barRect.top - inset
  // 底边的开口（2026-11-29 用户「粒子球下方不要有线，不然影响视觉重点」；「对话框下面部分的装饰线可以接上，
  // 留粒子球那边的开口就行」）：只剩左下粒子球正下方（球的横向范围各外扩 gap）。区间是「实空」；
  // 两头各带一段淡出，所以看着比区间略宽
  const planetRect = document.querySelector('.identity-dock__planet')?.getBoundingClientRect() ?? null
  const cuts: [number, number][] = []
  // 球不在底边附近（布局变了 / 窗口太矮）就不开口
  if (planetRect && planetRect.width > 8 && planetRect.bottom - barRect.top >= bottomY - inset * 4) {
    cuts.push([planetRect.left - barRect.left - gap, planetRect.right - barRect.left + gap])
  }
  return {
    width: barRect.width,
    height: barRect.height,
    top: inset,
    lidY,
    fade,
    period: px('--orbit-top-contour-period', 9),
    frame: {
      inset,
      chamferV,
      chamferH: chamferV * slopeX,
      rightX: barRect.width - inset,
      bottomY,
      rightEnd
    },
    left: { waistTop: vertexL - slopeX * (lidY - inset), vertex: vertexL, foot: x(376) },
    right: {
      foot: x(552),
      vertex: vertexR,
      waistTop: vertexR + slopeX * (lidY - inset),
      end: (controlsRect ? controlsRect.left - barRect.left : barRect.width) - controlsGap
    },
    cuts
  }
}

/** 铬色亮带的色标：亮 → 中 → 暗 → 中 → 亮，一个 period 一组（装饰线与瞳孔环共用） */
const CONTOUR_FLOW_STOPS = (
  <>
    <stop offset="0" stopColor="rgb(var(--orbit-chrome-hi))" />
    <stop offset="0.24" stopColor="rgb(var(--orbit-chrome-mid))" />
    <stop offset="0.5" stopColor="rgb(var(--orbit-chrome-lo))" />
    <stop offset="0.76" stopColor="rgb(var(--orbit-chrome-mid))" />
    <stop offset="1" stopColor="rgb(var(--orbit-chrome-hi))" />
  </>
)

/**
 * 顶带装饰线（2026-11-29 用户红笔示意）：一条极纤细的线，紧沿 tab 带的腰与底边平行走向——
 * 「衔接腰与底边的顶点落在头像对齐线上」（对话头头像的右切线），右半边走向对称、到窗口按钮前截断留间隙。
 * 再接出一段窗口边框（「半全包裹」）：右侧竖线（窗口按钮下方起）→ 右下折角 → 底边 → 左下折角 →
 * 左侧竖线 → 左上折角 → 顶边 → 左腰。折角是斜切角，角度与梯形的腰一致（不走圆角）。
 * 材质是液态金属的静帧（2026-11-30 用户「装饰线可以不用流光，用静帧低调一些」：铬色亮带不再沿线流动，
 * 固定成一组亮 → 中 → 暗的铬面；底下一根银色细线托底，亮带之间的暗段靠它连成一条线；亮带层整体压到
 * --orbit-top-contour-sheen 的不透明度）：
 * 横向的线沿 x 铺色带，纵向的线沿 y（竖线若也按 x 取色，整条会一个色）。
 * 不绕瞳孔：两段各自的终点 / 起点落在拱脚（用户示意里底线就是在这儿收住的）。
 * 两个头（右侧竖线起点、左底边终点）各自淡出；底边线在粒子球下方留一个开口，开口两头也淡出。
 * 几何按 DOM 实测，measureKey 变了或窗口缩放时重量。
 */
function TopContourLine({ measureKey }: { measureKey: string }): React.JSX.Element | null {
  // 几何 state 连同量它的那份代码的构建标记一起存：热更新后的第一帧 state 还是上一版代码量的（形状可能已经变了），
  // 拿它渲染会在渲染期抛异常（二十四轮实锤：cut → cuts 之后热更新，真窗回放里一条「geo.cuts is not iterable」）。
  // 标记对不上就先不画，effect 紧接着按新代码重量（HOT_BUILD 在依赖里）
  const [state, setState] = useState<{ build: string; geo: TopContourGeo } | null>(null)
  useLayoutEffect(() => {
    const measure = (): void => {
      const geo = measureTopContour()
      if (geo) setState({ build: HOT_BUILD, geo })
    }
    measure()
    // 重量时机：窗口缩放之外，缩放倍率（--orbit-ui-scale）/ 字体就位 / 响应式断点都会挪这些元素却不触发 resize，
    // 而且 resize 那一瞬间布局往往还没落定（2026-11-30 用户「窗口更换尺寸比例就不对了」：80% 缩放下顶点停在旧位置）。
    // 盯着 tab 带、对话头头像、文字块、窗口按钮各自的尺寸——变了就重量
    const observer = new ResizeObserver(measure)
    for (const selector of ['.eye-tab', '.chat-identity > :first-child', '.chat-header__text', '.window-controls', '.identity-dock__planet']) {
      const el = document.querySelector(selector)
      if (el) observer.observe(el)
    }
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measureKey, HOT_BUILD])
  if (!state || state.build !== HOT_BUILD) return null
  const geo = state.geo
  const { left, right, frame } = geo
  const { inset, chamferV, chamferH, rightX, bottomY, rightEnd } = frame
  const fade = geo.fade
  // 顶边段放不下（窗口太窄）就直接从顶点起笔
  const hasLeftTop = left.waistTop > inset + chamferH + fade * 2
  // 横向族（tab 带）：左上顶边 → 左腰 → 左底边（终点前留 fade 给尾段）
  const bandH =
    (hasLeftTop ? `M${inset + chamferH},${geo.top} H${left.waistTop} L` : 'M') +
    `${left.vertex},${geo.lidY} H${left.foot - fade}`
  // 窗口底边：开口以外的部分各成一段。贴折角的那头直接起笔，贴开口的那头带一段淡出的尾段
  //（开口不用大，淡出也只用一半 fade，免得留白看着比开口本身还宽）
  const bottomFrom = inset + chamferH
  const bottomTo = rightX - chamferH
  const hatchFade = fade / 2
  const keeps: { from: number; to: number; fadeIn: boolean; fadeOut: boolean }[] = []
  let cursor = bottomFrom
  for (const [cutFrom, cutTo] of geo.cuts) {
    const from = Math.max(cutFrom, bottomFrom)
    const to = Math.min(cutTo, bottomTo)
    if (to <= from) continue
    // 两口之间短得放不下淡出的，就并成一口
    if (from - cursor > hatchFade * 2 + 1) keeps.push({ from: cursor, to: from, fadeIn: cursor > bottomFrom, fadeOut: true })
    cursor = Math.max(cursor, to)
  }
  if (bottomTo - cursor > 0) keeps.push({ from: cursor, to: bottomTo, fadeIn: cursor > bottomFrom, fadeOut: false })
  const bottomD = keeps
    .map((k) => `M${k.from + (k.fadeIn ? hatchFade : 0)},${bottomY} H${k.to - (k.fadeOut ? hatchFade : 0)}`)
    .join('')
  const bottomTails = keeps.flatMap((k, i) => [
    ...(k.fadeIn ? [{ d: `M${k.from},${bottomY} H${k.from + hatchFade}`, mask: `url(#orbit-top-contour-mask-in-${i})` }] : []),
    ...(k.fadeOut ? [{ d: `M${k.to - hatchFade},${bottomY} H${k.to}`, mask: `url(#orbit-top-contour-mask-out-${i})` }] : [])
  ])
  // 纵向族：右侧竖线（起点之后 fade 才算主体）→ 右下折角；左下折角 → 左侧竖线 → 左上折角
  const frameV =
    `M${rightX},${rightEnd + fade} V${bottomY - chamferV} L${rightX - chamferH},${bottomY}` +
    `M${inset + chamferH},${bottomY} L${inset},${bottomY - chamferV} V${geo.top + chamferV} L${inset + chamferH},${geo.top}`
  // 两条淡出的尾段
  const tailR = `M${rightX},${rightEnd} V${rightEnd + fade}`
  const tailL = `M${left.foot - fade},${geo.lidY} H${left.foot}`
  // 右半边 tab 轮廓（拱脚 → 底边 → 顶点 → 右腰 → 顶边 → 窗口按钮前）
  const hasRightTop = right.end > right.waistTop + fade * 2
  const rightD = `M${right.foot},${geo.lidY} H${right.vertex}` + (hasRightTop ? ` L${right.waistTop},${geo.top} H${right.end}` : '')
  const rightTo = hasRightTop ? right.end : right.vertex
  /** 沿 x 的四档透明度（起点淡入、终点淡出）；每段里 x 沿路径单调变化 */
  const fadeStops = (a: number): React.JSX.Element[] => [
    <stop key="a" offset="0" stopColor="#fff" stopOpacity="0" />,
    <stop key="b" offset={a.toFixed(4)} stopColor="#fff" />,
    <stop key="c" offset={(1 - a).toFixed(4)} stopColor="#fff" />,
    <stop key="d" offset="1" stopColor="#fff" stopOpacity="0" />
  ]
  const aR = Math.min(0.45, fade / Math.max(1, rightTo - right.foot))
  const pad = 48
  // 蒙版区域：整窗再外扩一圈（底边、右侧竖线都落在顶栏盒子之外）
  const maskBox = { maskUnits: 'userSpaceOnUse' as const, x: -pad, y: -pad, width: geo.width + pad * 2, height: frame.bottomY + pad * 2 }
  const box = { x: -pad, y: -pad, width: geo.width + pad * 2, height: frame.bottomY + pad * 2 }
  return (
    <svg
      className="top-contour"
      width={geo.width}
      height={geo.height}
      viewBox={`0 0 ${geo.width} ${geo.height}`}
      aria-hidden="true"
    >
      <defs>
        {/* 铬色亮带（静帧）：横向族沿 x 重复铺色，纵向族沿 y */}
        <linearGradient id="orbit-top-contour-flow-x" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={geo.period} y2="0" spreadMethod="repeat">
          {CONTOUR_FLOW_STOPS}
        </linearGradient>
        <linearGradient id="orbit-top-contour-flow-y" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={geo.period} spreadMethod="repeat">
          {CONTOUR_FLOW_STOPS}
        </linearGradient>
        {/* 尾段与右半边的淡出蒙版 */}
        <linearGradient id="orbit-top-contour-fade-tail-r" gradientUnits="userSpaceOnUse" x1="0" y1={rightEnd} x2="0" y2={rightEnd + fade}>
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id="orbit-top-contour-fade-tail-l" gradientUnits="userSpaceOnUse" x1={left.foot - fade} y1="0" x2={left.foot} y2="0">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="orbit-top-contour-fade-r" gradientUnits="userSpaceOnUse" x1={right.foot} y1="0" x2={rightTo} y2="0">
          {fadeStops(aR)}
        </linearGradient>
        {/* 底边各段贴开口那头的淡出蒙版 */}
        {keeps.map((k, i) => (
          <Fragment key={i}>
            {k.fadeIn ? (
              <>
                <linearGradient id={`orbit-top-contour-fade-in-${i}`} gradientUnits="userSpaceOnUse" x1={k.from} y1="0" x2={k.from + hatchFade} y2="0">
                  <stop offset="0" stopColor="#fff" stopOpacity="0" />
                  <stop offset="1" stopColor="#fff" />
                </linearGradient>
                <mask id={`orbit-top-contour-mask-in-${i}`} {...maskBox}><rect {...box} fill={`url(#orbit-top-contour-fade-in-${i})`} /></mask>
              </>
            ) : null}
            {k.fadeOut ? (
              <>
                <linearGradient id={`orbit-top-contour-fade-out-${i}`} gradientUnits="userSpaceOnUse" x1={k.to - hatchFade} y1="0" x2={k.to} y2="0">
                  <stop offset="0" stopColor="#fff" />
                  <stop offset="1" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
                <mask id={`orbit-top-contour-mask-out-${i}`} {...maskBox}><rect {...box} fill={`url(#orbit-top-contour-fade-out-${i})`} /></mask>
              </>
            ) : null}
          </Fragment>
        ))}
        <mask id="orbit-top-contour-mask-tail-r" {...maskBox}><rect {...box} fill="url(#orbit-top-contour-fade-tail-r)" /></mask>
        <mask id="orbit-top-contour-mask-tail-l" {...maskBox}><rect {...box} fill="url(#orbit-top-contour-fade-tail-l)" /></mask>
        <mask id="orbit-top-contour-mask-r" {...maskBox}><rect {...box} fill="url(#orbit-top-contour-fade-r)" /></mask>
      </defs>
      <path className="top-contour__base" d={bandH} />
      <path className="top-contour__base" d={frameV} />
      {bottomD ? <path className="top-contour__base" d={bottomD} /> : null}
      <path className="top-contour__base" d={tailR} mask="url(#orbit-top-contour-mask-tail-r)" />
      <path className="top-contour__base" d={tailL} mask="url(#orbit-top-contour-mask-tail-l)" />
      {bottomTails.map((t, i) => <path key={`b${i}`} className="top-contour__base" d={t.d} mask={t.mask} />)}
      <path className="top-contour__base" d={rightD} mask="url(#orbit-top-contour-mask-r)" />
      <path className="top-contour__flow" d={bandH} stroke="url(#orbit-top-contour-flow-x)" />
      <path className="top-contour__flow" d={frameV} stroke="url(#orbit-top-contour-flow-y)" />
      {bottomD ? <path className="top-contour__flow" d={bottomD} stroke="url(#orbit-top-contour-flow-x)" /> : null}
      <path className="top-contour__flow" d={tailR} stroke="url(#orbit-top-contour-flow-y)" mask="url(#orbit-top-contour-mask-tail-r)" />
      <path className="top-contour__flow" d={tailL} stroke="url(#orbit-top-contour-flow-x)" mask="url(#orbit-top-contour-mask-tail-l)" />
      {bottomTails.map((t, i) => <path key={`f${i}`} className="top-contour__flow" d={t.d} stroke="url(#orbit-top-contour-flow-x)" mask={t.mask} />)}
      <path className="top-contour__flow" d={rightD} stroke="url(#orbit-top-contour-flow-x)" mask="url(#orbit-top-contour-mask-r)" />
    </svg>
  )
}

/**
 * 瞳孔的边线（2026-11-29 用户「tab 中心放头像的那个位置边框线用这个装饰线的效果」）：
 * 装饰线同款静帧——托底银线 + 一圈固定的铬面（直径上一个亮 → 中 → 暗周期；原先是绕环流转的亮带，
 * 随装饰线一起去掉流光，2026-11-30 用户「用静帧低调一些」）。
 * SVG 铺满瞳孔的边框盒（inset 负一个边框宽），半径按瞳孔实测尺寸算，线宽与装饰线一致（屏幕像素）。
 */
function PupilRing(): React.JSX.Element {
  const [size, setSize] = useState(0)
  const ref = useRef<SVGSVGElement>(null)
  // SVG 要先渲染出来 ref 才挂得上、才量得到父级——所以 SVG 常驻，量到尺寸后再画圆（首帧只有一个空盒）
  useLayoutEffect(() => {
    const measure = (): void => {
      const pupil = ref.current?.parentElement
      if (pupil) setSize(pupil.getBoundingClientRect().width)
    }
    measure()
    // 同 TopContourLine：瞳孔随 rem 变尺寸（缩放倍率）不触发 resize，用 ResizeObserver 盯着
    const observer = new ResizeObserver(measure)
    if (ref.current?.parentElement) observer.observe(ref.current.parentElement)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [HOT_BUILD])
  const ready = size >= 8
  const c = size / 2
  return (
    <svg ref={ref} className="eye-pupil__ring" viewBox={ready ? `0 0 ${size} ${size}` : '0 0 1 1'} aria-hidden="true">
      {ready ? (
        <>
          <defs>
            <linearGradient id="orbit-pupil-ring-flow" gradientUnits="userSpaceOnUse" x1="0" y1={c} x2={size} y2={c} spreadMethod="repeat">
              {CONTOUR_FLOW_STOPS}
            </linearGradient>
          </defs>
          <circle className="top-contour__base" cx={c} cy={c} r={c - 0.5} />
          <circle className="top-contour__flow" cx={c} cy={c} r={c - 0.6} stroke="url(#orbit-pupil-ring-flow)" />
        </>
      ) : null}
    </svg>
  )
}

function TopRibbon({ measureKey }: { measureKey: string }): React.JSX.Element {
  return (
    <>
      {/* 装饰线垫在最底下：它在玻璃带之外，不与带重叠（见 TopContourLine） */}
      <TopContourLine measureKey={measureKey} />
      {/* 真实玻璃层：折射画布换装（2026-11-22 全局换装）——蒙版裁形，frost ::before 下线 */}
      <div className="eye-tab-glass is-refraction" aria-hidden="true">
        <RefractionCanvas radius={24} />
      </div>
      {/* 两腰光场：条带簇+楔形+角部柔光池，蒙版内填角部面积（区域外零溢出） */}
      <div className="eye-tab-glow" aria-hidden="true" />
      <svg
        className="eye-tab"
        viewBox="0 0 928 89"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {/* 边线：斜切端 → 底边 → 抛物线拱(Q464,-15 → 顶点y=37, 无尖头) → 底边 → 斜切端
            （只描边不填墨——旧 ink 填充=玻璃上多压一层暗纱，三栏边线均为 fill:none） */}
        <path
          d="M0,0 H928 L864,89 H552 Q464,-15 376,89 H64 Z"
          fill="none"
          stroke="rgb(var(--orbit-silver) / var(--orbit-border-alpha))"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </>
  )
}

/** 自绘窗控：异形窗口没有原生 titleBarOverlay，斜切角右上角三枚 */
function WindowControls(): React.JSX.Element | null {
  const desktop = window.portalkDesktop
  // Electron rect 回退模式交还原生窗控；浏览器预览与异形窗口均显示自绘窗控
  if (desktop && !desktop.shapedWindow) return null

  const controls = [
    { action: 'minimize' as const, label: '最小化', icon: <Minus size={14} /> },
    { action: 'toggle-maximize' as const, label: '最大化/还原', icon: <Square size={11} /> },
    { action: 'close' as const, label: '关闭', icon: <X size={15} /> }
  ]

  return (
    <div className="window-controls">
      {controls.map((item) => (
        <button
          key={item.action}
          className="window-controls__btn"
          type="button"
          aria-label={item.label}
          onClick={() => void desktop?.windowControl(item.action)}
        >
          {item.icon}
        </button>
      ))}
    </div>
  )
}

/**
 * 对话面板轮廓：圆角矩形 + 右下角同心圆弧缺口（骨架5）。
 * 切割圆圆心 = 球心（与星球轮廓圆严格同心；球心在角点沿对角线内移 d 处，
 * 与 .identity-dock__planet 定位共用同一常量）；R = 球半径 55s + 缝 8s →
 * 与球体恒隔 8s 缝、永不相交；凹弧方向；B 自然落位 ≈ 底边 2/3；
 * A/B 交点用相切小圆角(f)柔和过渡。
 */
function conversationPanelPath(w: number, h: number): string {
  // 随根字号等比缩放（与全局等比缩放同一系数），保证任何窗口下缺口:球的比例不变
  const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1
  const r = 18 * s // 四角圆角
  const d = 1.9375 * 16 * s // 球心距角点轴向距离(px) = 1.9375rem（CSS -1.5rem + 元素半宽 3.4375s rem），rem→px 必须 ×16
  const cx = w - d // 切割圆圆心 = 球心
  const cy = h - d
  const R = 63 * s // 切割圆半径 = 球半径 55s + 缝 8s
  // A/B 交点柔角半径拆分：上端点(A，弧与右缘)收小——4s 时缺口上肩太醒目；下端点(B，弧与底缘)保持 4s
  const fA = 1.5 * s
  const fB = 4 * s
  // 切割圆与右边/底边的开口（圆过边线的交点）
  const mouth = Math.sqrt(R * R - d * d)
  const mouthA = { x: w, y: cy - mouth }
  const mouthB = { x: cx - mouth, y: h }
  // A/B 柔角圆心（内切于边线，外切于切割圆）；(d - f) 为柔角圆心相对球心的轴向分量
  const qA = Math.sqrt((R + fA) * (R + fA) - (d - fA) * (d - fA))
  const fAc = { x: w - fA, y: cy - qA }
  const qB = Math.sqrt((R + fB) * (R + fB) - (d - fB) * (d - fB))
  const fBc = { x: cx - qB, y: h - fB }
  // 柔角与切割圆的切点（沿球心→柔角圆心方向）
  const kA = R / (R + fA)
  const kB = R / (R + fB)
  const tA = { x: cx + kA * (fAc.x - cx), y: cy + kA * (fAc.y - cy) }
  const tB = { x: cx + kB * (fBc.x - cx), y: cy + kB * (fBc.y - cy) }
  return [
    `M ${r},0`,
    `H ${w - r}`,
    `A ${r},${r} 0 0 1 ${w},${r}`,
    `V ${mouthA.y.toFixed(2)}`,
    `A ${fA},${fA} 0 0 1 ${tA.x.toFixed(2)},${tA.y.toFixed(2)}`,
    `A ${R.toFixed(2)},${R.toFixed(2)} 0 0 0 ${tB.x.toFixed(2)},${tB.y.toFixed(2)}`,
    `A ${fB},${fB} 0 0 1 ${fBc.x.toFixed(2)},${h}`,
    `H ${r}`,
    `A ${r},${r} 0 0 1 0,${h - r}`,
    `V ${r}`,
    `A ${r},${r} 0 0 1 ${r},0`,
    'Z'
  ].join(' ')
}

function dataUriMask(path: string, w: number, h: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'><path d='${path}'/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

function readRemVar(name: string, fallback: number): number {
  const parsed = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name))
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * 拱角面板轮廓：单角大圆弧（左上）+ 左缘绕章缺口（参考图同款：玻璃给章让位留缝）。
 * 缺口圆与章严格同心、恒隔缝宽 0.75rem（基准缝 0.5rem 的 1.5×，甜心定值）；章心高度 25%，
 * 最左端=右栏/中栏栏距中线（cx = 章半径 - 栏距/2）。
 * 1.5× 章径下缺口上端与弧尾相交 → 边界从弧上让位：弧-缝圆公切柔角 → 绕章
 * （底→右→顶 270° 大弧）→ 缘点柔角回左缘；几何退化时兜底为无缺口圆角矩形。
 * 常量全走 tokens：--orbit-radius-arc / --orbit-radius-sm / --orbit-seal-size / --orbit-space-3
 */
function arcPanelPath(w: number, h: number): string {
  const fs = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const a = readRemVar('--orbit-radius-arc', 6) * fs
  const r = readRemVar('--orbit-radius-sm', 0.55) * fs
  const sealR = (readRemVar('--orbit-seal-size', 4.303125) * fs) / 2
  const gap = readRemVar('--orbit-space-3', 0.875) * fs
  const seam = 0.75 * fs
  const f = (1.5 / 16) * fs
  const cx = sealR - gap / 2
  const cy = h * 0.25
  const Rn = sealR + seam
  const fix = (p: { x: number; y: number }) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`
  const plainRect = (): string =>
    [
      `M ${a},0`,
      `H ${w - r}`,
      `A ${r},${r} 0 0 1 ${w},${r}`,
      `V ${h - r}`,
      `A ${r},${r} 0 0 1 ${w - r},${h}`,
      `H ${r}`,
      `A ${r},${r} 0 0 1 0,${h - r}`,
      `V ${a.toFixed(2)}`,
      `A ${a.toFixed(2)},${a.toFixed(2)} 0 0 1 ${a},0`,
      'Z'
    ].join(' ')
  // 下缘点柔角：圆心内切左缘、外切缝圆，切点沿缝圆方向收 k
  const q = Math.sqrt((Rn + f) * (Rn + f) - (cx - f) * (cx - f))
  const k = Rn / (Rn + f)
  const tB = { x: cx + k * (f - cx), y: cy + k * q }
  const d = Math.hypot(cx - a, cy - a)
  const merge = d < a + Rn && d > Math.abs(a - Rn)
  if (!merge) {
    // 缺口独立开在左缘直段（弧尾不相交的宽裕场景）
    const tA = { x: cx + k * (f - cx), y: cy - k * q }
    return [
      `M ${a},0`,
      `H ${w - r}`,
      `A ${r},${r} 0 0 1 ${w},${r}`,
      `V ${h - r}`,
      `A ${r},${r} 0 0 1 ${w - r},${h}`,
      `H ${r}`,
      `A ${r},${r} 0 0 1 0,${h - r}`,
      `V ${(cy + q).toFixed(2)}`,
      `A ${f},${f} 0 0 1 ${fix(tB)}`,
      `A ${Rn.toFixed(2)},${Rn.toFixed(2)} 0 1 0 ${fix(tA)}`,
      `A ${f},${f} 0 0 1 0,${(cy - q).toFixed(2)}`,
      `V ${a.toFixed(2)}`,
      `A ${a.toFixed(2)},${a.toFixed(2)} 0 0 1 ${a},0`,
      'Z'
    ].join(' ')
  }
  // 弧-缝圆公切柔角圆（内切大弧、外切缝圆），双解取靠上（弧尾交点侧）
  const ux = (cx - a) / d
  const uy = (cy - a) / d
  const t = (d * d + (a - f) * (a - f) - (Rn + f) * (Rn + f)) / (2 * d)
  const n2 = (a - f) * (a - f) - t * t
  if (n2 <= 0) return plainRect()
  const n = Math.sqrt(n2)
  const fUp = { x: a + t * ux - n * uy, y: a + t * uy + n * ux }
  const fDn = { x: a + t * ux + n * uy, y: a + t * uy - n * ux }
  const fc = fUp.y < fDn.y ? fUp : fDn
  const p1 = { x: a + (fc.x - a) * (a / (a - f)), y: a + (fc.y - a) * (a / (a - f)) }
  const p2 = { x: cx + (fc.x - cx) * k, y: cy + (fc.y - cy) * k }
  return [
    `M ${a},0`,
    `H ${w - r}`,
    `A ${r},${r} 0 0 1 ${w},${r}`,
    `V ${h - r}`,
    `A ${r},${r} 0 0 1 ${w - r},${h}`,
    `H ${r}`,
    `A ${r},${r} 0 0 1 0,${h - r}`,
    `V ${(cy + q).toFixed(2)}`,
    `A ${f},${f} 0 0 1 ${fix(tB)}`,
    `A ${Rn.toFixed(2)},${Rn.toFixed(2)} 0 1 0 ${fix(p2)}`,
    `A ${f},${f} 0 0 1 ${fix(p1)}`,
    `A ${a.toFixed(2)},${a.toFixed(2)} 0 0 1 ${a},0`,
    'Z'
  ].join(' ')
}

function formatClockTime(date = new Date()): string {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date)
}

function truncateText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** 额度数字直显：210400 → 210k，1.5M 级别保留一位小数 */
function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

/** AI 消息按 \n\n\n 拆泡后，渲染 id 带 __pN 后缀；菜单/多选/引用都落回源消息 id */
function sourceMessageId(id: string): string {
  return id.includes('__p') ? id.split('__p')[0] : id
}

function fileToAttachment(file: File): NonNullable<Message['attachment']> {
  const isImage = file.type.startsWith('image/')
  return {
    title: file.name,
    meta: isImage ? '图片' : `${Math.max(1, Math.round(file.size / 1024))} KB`,
    src: isImage ? URL.createObjectURL(file) : undefined
  }
}

function ConversationPanelChrome({ w, h, path }: { w: number; h: number; path: string }): React.JSX.Element {
  const mask = dataUriMask(path, w, h)
  return (
    <>
      <div
        className="conversation-panel__glass is-refraction"
        style={{
          WebkitMaskImage: mask,
          maskImage: mask
        }}
        aria-hidden="true"
      >
        {/* 折射画布换装（2026-11-22）：蒙版裁形；::before frost 经 is-refraction 下线 */}
        <RefractionCanvas radius={26} />
      </div>
      <svg
        className="conversation-panel__edge"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={path} fill="none" stroke="rgb(var(--orbit-silver) / 0.34)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </>
  )
}

function ArcPanelChrome({
  w,
  h,
  path,
  runtimeShells,
  activeRuntimeShellId,
  onSwitchRuntime
}: {
  w: number
  h: number
  path: string
  runtimeShells: RuntimeShell[]
  activeRuntimeShellId: string
  onSwitchRuntime: (shellId: string) => void
}): React.JSX.Element {
  const mask = dataUriMask(path, w, h)
  const [menuOpen, setMenuOpen] = useState(false)
  const [ringHover, setRingHover] = useState(false)
  const active = runtimeShells.find((shell) => shell.id === activeRuntimeShellId) ?? runtimeShells[0]
  // 额度环：viewBox 100，环半径 45.5（章缘外 ~0.17rem）；托管实弧自 12 点起顺时针（LiquidRing 渲染）
  const quota = active?.managed ? active.quota : undefined
  const pct = quota ? Math.min(100, Math.max(0, quota.usedPercent)) : 0

  return (
    <>
      <div
        className="arc-panel__glass is-refraction"
        style={{ WebkitMaskImage: mask, maskImage: mask }}
        aria-hidden="true"
      >
        {/* 折射画布换装（2026-11-22）：蒙版裁形；::before frost 经 is-refraction 下线 */}
        <RefractionCanvas radius={26} />
      </div>
      <svg
        className="arc-panel__edge"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={path} fill="none" stroke="rgb(var(--orbit-silver) / 0.34)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {active ? (
        <span className="arc-panel__seal">
          <SealGlass />
          <svg className="arc-panel__seal-ring" viewBox="0 0 100 100" aria-hidden="true">
            <defs>{/* 额度环金属填充改由 LiquidRing（WebGL 着色器）渲染，此 svg 只留轨道环 */}</defs>
            {/* 环带 hover 热区：透明宽描边，仅描边可命中 */}
            <circle
              className="arc-panel__seal-ring-hit"
              cx="50"
              cy="50"
              r="43.5"
              onMouseEnter={() => setRingHover(true)}
              onMouseLeave={() => setRingHover(false)}
            />
          </svg>
          {/* 液态金属额度弧（WebGL 着色器，CodePen rNvWGxZ 域扭曲算法移植）；
              盖在 svg 轨道环之上，WebGL 不可用时本组件不渲染、轨道环兜底 */}
          {quota ? <LiquidRing className="arc-panel__seal-ring-canvas" fraction={pct / 100} /> : null}
          <button
            type="button"
            className="arc-panel__seal-btn"
            aria-label={`切换 runtime shell，当前 ${active.label}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="arc-panel__seal-btn-label">{active.label}</span>
            <ChevronDown size={11} aria-hidden="true" />
          </button>
          {ringHover ? (
            <div className="arc-panel__seal-tip" role="status">
              {quota ? (
                <>
                  <strong>5小时额度 {Math.round(quota.usedPercent)}%</strong>
                  <span>
                    {fmtTokens(quota.tokensUsed)} / {fmtTokens(quota.tokensLimit)} tokens
                  </span>
                  {quota.resetsAt ? <span>{quota.resetsAt} 重置</span> : null}
                </>
              ) : (
                <span>开源 runtime · 不追踪额度</span>
              )}
            </div>
          ) : null}
          {menuOpen ? (
            <>
              <div className="arc-panel__seal-overlay" onClick={() => setMenuOpen(false)} />
              <div className="arc-panel__seal-menu" role="menu" aria-label="切换 runtime shell">
                {runtimeShells.map((shell) => (
                  <button
                    key={shell.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={shell.id === active.id}
                    className={`arc-panel__seal-menu-item${shell.id === active.id ? ' is-active' : ''}`}
                    onClick={() => {
                      onSwitchRuntime(shell.id)
                      setMenuOpen(false)
                    }}
                  >
                    <span className="arc-panel__seal-menu-label">{shell.label}</span>
                    <span className="arc-panel__seal-menu-meta">
                      {shell.managed && shell.quota ? `${Math.round(shell.quota.usedPercent)}%` : '开源'}
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </span>
      ) : null}
    </>
  )
}

function AvatarDisc({
  name,
  tone = 'silver',
  size = 'sm'
}: {
  name: string
  tone?: 'silver' | 'ceramic'
  /** sm=列表/气泡档（34 design-px）；lg=聊天头部档（46 design-px，与 AgentAvatar 46 同档；尺寸本身在 tokens 的 --orbit-avatar-lg） */
  size?: 'sm' | 'lg'
}): React.JSX.Element {
  return (
    <span
      className={`avatar-disc avatar-disc--${tone}${size === 'lg' ? ' avatar-disc--lg' : ''}`}
      aria-hidden="true"
    >
      {name.slice(0, 1)}
    </span>
  )
}

function AgentAvatar({
  name,
  presence,
  size,
  avatarSrc
}: {
  name: string
  presence: keyof typeof presenceLabel
  size: number
  /** 上传头像；空则回退默认液态金属头像（资产可整体替换） */
  avatarSrc?: string
}): React.JSX.Element {
  const src = avatarSrc || agentDefaultAvatar
  return (
    <span className="agent-avatar" data-presence={presence}>
      <img
        className="agent-avatar__img"
        src={src}
        alt={name}
        style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }}
      />
    </span>
  )
}

/** 骑缝章玻璃的雾化强度（px）：token 缺失 / 非法回 2.5 */
    function readSealGlassDisplace(): number {
      const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--orbit-seal-glass-displace'))
      return Number.isFinite(value) && value >= 0 ? value : 2.5
    }

    /** 骑缝章玻璃盘（2026-11-26 用户「这个玻璃能不能和左右栏主样式做成一样，带液化和色散」）：
     *  与三大件同一个 RefractionCanvas、同一套色调 / 散光 token——亮背景自动带钴蓝色调与散光，
     *  暗背景与面板一致。圆形由容器裁出，radius 给超大值让位移图的内外轮廓都收成圆。
     *  雾化强度按尺寸缩小（--orbit-seal-glass-displace，随 TOKENS_REV 重读）：面板 260+px 宽用
     *  面板档的 8px 只糊一层，章只有 57px，同档把底图的细环线糊成一片纯色，液化和色散全没了
     *  ——「同一套参数」反而出不来同一种观感（用户「好像没有液化色散效果」实锤）。
     *  实拍定档 2.5px：8 / 4 几乎一片纯色，2.5 浪线在边缘弯折、带出紫青色散边，再小（1.5）底图细环线
     *  跟着变清晰、画面变碎 */
    /** 玻璃盘的场深（px）：面板档 110 比整个章还大，盘里没有一处是平的——整颗读作边带。收到 18：中心如实透出背景，只有外缘
     *  一圈在折射，和面板 / tab 玻璃「平心 + 弯边」的观感一致（2026-12-04 用户「骑缝章内圆用和其他玻璃组件，tab什么的这些
     *  一致的玻璃材质来处理」） */
    const SEAL_GLASS_BAND = 18

    function SealGlass(): React.JSX.Element {
      const [displace, setDisplace] = useState(readSealGlassDisplace)
      useEffect(() => {
        const onTokensRev = () => setDisplace(readSealGlassDisplace())
        window.addEventListener(TOKENS_REV_EVENT, onTokensRev)
        return () => window.removeEventListener(TOKENS_REV_EVENT, onTokensRev)
      }, [])
      return (
        <span className="arc-panel__seal-glass" aria-hidden="true">
          <RefractionCanvas radius={999} displace={displace} meniscus={SEAL_GLASS_BAND} />
        </span>
      )
    }

    /* 活动动效 demo（#demo-activity）：输入中 ↔ 工具调用 循环播放，验收用 */
    function ActivityDemo(): React.JSX.Element {
  const [phase, setPhase] = useState<'typing' | 'speaking' | 'tool'>('typing')
  useEffect(() => {
    const timer = window.setInterval(() => {
      setPhase((p) => (p === 'typing' ? 'speaking' : p === 'speaking' ? 'tool' : 'typing'))
    }, 1600)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <div className="activity-demo" title="点击返回主界面" onClick={() => { window.location.hash = '' }}>
      <div className="app-backdrop" aria-hidden="true" />
      <div className="activity-demo__stage" onClick={(event) => event.stopPropagation()}>
        <ParticleOrb size={135} seed={41} ring active halo />
        <div className="agent-activity__body">
          {phase === 'typing' ? (
            <span className="agent-activity__line">
              <Keyboard size={13} className="kb-typing" aria-hidden="true" />
              输入中
            </span>
          ) : phase === 'speaking' ? (
            <span className="agent-activity__line">
              <Mic size={13} className="mic-speaking" aria-hidden="true" />
              正在说话
            </span>
          ) : (
            <span className="agent-activity__line">
              <Cog size={13} className="tool-spin" aria-hidden="true" />
              调用工具 · 检索资料
              <span className="type-caret" aria-hidden="true" />
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/* 折射玻璃 demo（#demo-glass）：react-bits WebGL 路径移植试验件，质感 A/B 验收用 */
function RefractionDemo(): React.JSX.Element {
  // demo 自带试验背景（冰河+钉暗档）：token 是会话内联样式，刷新即清——
  // demo 挂载时自己铺回来，刷新/重开窗口都能重现同一场景
  useEffect(() => {
    const de = document.documentElement
    de.style.setProperty('--orbit-background-image', 'url(/src/assets/backgrounds/portalk-bg-starfall-glacier.png)')
    de.style.setProperty('--orbit-background-dim', '0')
    de.style.setProperty('--orbit-background-alpha', '0.92')
    de.style.setProperty('--orbit-backdrop-scheme', 'dark')
  }, [])
  return (
    <div className="activity-demo" title="点击返回主界面" onClick={() => { window.location.hash = '' }}>
      <div className="app-backdrop" aria-hidden="true" />
      <div className="activity-demo__stage" onClick={(event) => event.stopPropagation()}>
        <RefractionGlass className="refraction-demo__panel" radius={26} displace={3} distortionScale={-10}>
          <div className="refraction-demo__content">
            <strong>折射玻璃 v0</strong>
            <p>边缘透镜折射 + RGB 色散，中心平坦——亮背景穿过的是弯折的光，不是雾</p>
            <code>displace 3 · distortion -10 · 色散 0/3/6 · sat 1.15</code>
          </div>
        </RefractionGlass>
        <p className="refraction-demo__hint">点击任意处返回主界面</p>
      </div>
    </div>
  )
}

function ConversationItem({
  conversation,
  selected,
  isAgent,
  avatarSrc,
  onSelect,
  onContextMenu
}: {
  conversation: ConversationSummary
  selected: boolean
  isAgent: boolean
  avatarSrc?: string
  onSelect: () => void
  onContextMenu?: (event: React.MouseEvent) => void
}): React.JSX.Element {
  return (
    <button
      className="conversation-item"
      data-selected={selected}
      type="button"
      onClick={onSelect}
      onContextMenu={(event) => {
        event.preventDefault()
        onContextMenu?.(event)
      }}
    >
      {/* 主题对话优先于 Agent 判定：topic 有自己的轨道徽记（与 Agent 默认头像区分），
          即使绑定了 Agent 也如此；Agent 直聊保持粒子球 + AI 标 */}
      {conversation.type === 'topic' ? (
        <img className="topic-avatar" src={topicDefaultAvatar} alt="" aria-hidden="true" />
      ) : isAgent ? (
        <span className="avatar-wrap">
          <AgentAvatar
            name={conversation.title}
            presence={selected ? 'working' : 'online'}
            size={40.8}
            avatarSrc={avatarSrc}
          />
          <span className="ai-tag">AI</span>
        </span>
      ) : (
        <AvatarDisc name={conversation.title} tone="ceramic" />
      )}
      <span className="conversation-item__content">
        <span className="conversation-item__headline">
          <strong>
            {conversation.pinned ? <Pin size={10} className="conversation-item__pin" aria-label="已置顶" /> : null}
            {conversation.title}
          </strong>
          <time>{conversation.timestamp}</time>
        </span>
        <span className="conversation-item__preview">{conversation.preview}</span>
      </span>
      {conversation.unread > 0 ? (
        <span
          className="conversation-item__unread"
          aria-label={`${Math.min(conversation.unread, 99)} 条未读`}
        >
          {conversation.unread > 99 ? '99+' : conversation.unread}
        </span>
      ) : null}
    </button>
  )
}

/** Guardian 审批选项卡(V1 OptionBubble 语义)：点击决策→锁定为 ✓ 已选择；银灰单色系 */
function ApprovalBubble({
  approval,
  onDecide
}: {
  approval: MessageApproval
  onDecide: (decision: ToolApprovalDecision) => void
}): React.JSX.Element {
  const decisionLabel: Record<ToolApprovalDecision, string> = {
    'allow-once': '已允许一次',
    'allow-always': '已永久允许',
    'deny': '已拒绝'
  }
  const resolved = approval.decision

  return (
    <div className="approval-bubble">
      <div className="approval-bubble__title">{approval.title}</div>
      {approval.command ? <code className="approval-bubble__cmd">{approval.command}</code> : null}
      {approval.scope ? (
        <div className="approval-bubble__scope">
          <Folder size={11} aria-hidden="true" />
          {approval.scope}
        </div>
      ) : null}
      {resolved ? (
        <div className="approval-bubble__resolved">✓ {decisionLabel[resolved]}</div>
      ) : (
        <div className="approval-bubble__options">
          <button type="button" onClick={() => onDecide('allow-once')}>
            允许一次
          </button>
          <button type="button" onClick={() => onDecide('allow-always')}>
            永久允许
          </button>
          <button type="button" className="is-deny" onClick={() => onDecide('deny')}>
            拒绝
          </button>
        </div>
      )}
    </div>
  )
}

/** 气泡玻璃的库参数（消息泡 / 合并转发泡共用同一颗）：位移量按气泡尺度、无回弹；圆角 11px 与 app.css 的铬流边线同值 */
const BUBBLE_GLASS = {
  displacementScale: 40,
  blurAmount: 0.05,
  saturation: 122,
  aberrationIntensity: 2.4,
  elasticity: 0,
  cornerRadius: 11,
  padding: 'var(--orbit-space-3) var(--orbit-space-4)'
} satisfies Partial<React.ComponentProps<typeof LiquidGlass>>

function MessageBubble({
  message,
  currentUserId,
  senderName,
  isAgent,
  agentRuntime,
  agentAvatarSrc,
  multiSelectMode = false,
  selected = false,
  onToggleSelect,
  onContextMenu,
  onRetry,
  onResolveApproval,
  planKit
}: {
  message: Message
  currentUserId: string
  senderName: string
  isAgent: boolean
  agentRuntime?: string
  agentAvatarSrc?: string
  multiSelectMode?: boolean
  selected?: boolean
  onToggleSelect?: (sourceId: string) => void
  onContextMenu?: (event: React.MouseEvent) => void
  onRetry?: (message: Message) => void
  onResolveApproval?: (approvalId: string, decision: ToolApprovalDecision) => void
  /** 编排方案确认卡要的外援（三个下拉的册 + 回应怎么交出去）；没带 = 卡不画 */
  planKit?: PlanKit
}): React.JSX.Element {
  const [cotOpen, setCotOpen] = useState(false)
  const isMine = message.senderId === currentUserId
  const isFailed = message.deliveryStatus === 'failed'
  const isSending = message.deliveryStatus === 'sending'

  const attachmentCard = message.attachment ? (
    <button className="attachment-card" type="button">
      {message.attachment.src ? (
        <span className="attachment-card__preview">
          <img src={message.attachment.src} alt={message.attachment.title} />
        </span>
      ) : (
        <span className="attachment-card__icon"><FileText size={18} /></span>
      )}
      <span>
        <strong>{message.attachment.title}</strong>
        <small>{message.attachment.meta}</small>
      </span>
      <span className="attachment-card__action" aria-hidden="true">›</span>
    </button>
  ) : null

  const quoteStrip = message.replyTo ? (
    <div className={`msg-quote${isMine ? ' msg-quote--mine' : ''}`}>
      <span className="msg-quote__role">{message.replyTo.senderType === 'agent' ? 'AI' : '我'}</span>
      <span className="msg-quote__text">{truncateText(message.replyTo.content, 40)}</span>
    </div>
  ) : null

  const cotBlock = message.cot ? (
    <div className="msg-cot">
      <button
        type="button"
        className="msg-cot__toggle"
        aria-expanded={cotOpen}
        onClick={() => setCotOpen((open) => !open)}
      >
        {/* 思考动画 = 粒子动效本身（迷你粒子球，工作态） */}
        <ParticleOrb size={20} seed={13} active />
        <span>思考{message.cot.seconds ? ` · 持续了 ${message.cot.seconds} 秒` : ''}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {cotOpen ? (
        <ol className="msg-cot__steps">
          {message.cot.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      ) : null}
    </div>
  ) : null

  const voiceBlock = message.voice ? (
    <VoiceBar duration={message.voice.duration} durationText={message.voice.durationText} />
  ) : null

  return (
    <article
      className={`message-row${isSending ? ' is-sending' : ''}${isFailed ? ' is-failed' : ''}${
        multiSelectMode ? ' in-multiselect' : ''
      }`}
      data-mine={isMine}
      onContextMenu={onContextMenu}
    >
      {multiSelectMode ? (
        <button
          type="button"
          className={`select-bead${selected ? ' is-selected' : ''}`}
          aria-label={selected ? '取消选择' : '选择这条消息'}
          onClick={(event) => {
            event.stopPropagation()
            onToggleSelect?.(message.id)
          }}
        >
          {selected ? <Check size={8} aria-hidden="true" /> : null}
        </button>
      ) : null}
      {!isMine ? (
        isAgent ? (
          <AgentAvatar
            name={senderName}
            presence="working"
            size={32}
            avatarSrc={agentAvatarSrc}
          />
        ) : (
          <AvatarDisc name={senderName} tone="ceramic" />
        )
      ) : null}
      <div className="message-stack">
        {quoteStrip}
        {cotBlock}
        {/* 双方泡共用 LiquidGlass 实时背板折射：人类=透明银玻璃，Agent=墨罩冷蓝玻璃（见 app.css）。
            语音泡宽度=内容自适应（波形条+时长位），效果层由库的 ResizeObserver 跟随 */}
        {message.forward ? (
          /* 合并转发消息泡（2026-12-05 用户「合并转发块走agent气泡的玻璃样式」）：就是一颗 Agent 泡——同一颗 LiquidGlass、
             同一个 .message-bubble-lg--agent，折射画布 / 蓝玻璃透色 / 纸白字 / 泡内卡片全走那一套，全局怎么调它怎么跟。
             原先自带一套「左栏规格」的面纱 + 9 色边缘光场，亮底下是块灰烟玻璃配灰字，从没跟着全局走过 */
          <LiquidGlass
            className="message-bubble-lg message-bubble-lg--agent forward-bubble"
            style={{ position: 'relative' }}
            {...BUBBLE_GLASS}
          >
            <ForwardCard card={message.forward} />
          </LiquidGlass>
        ) : (
          <LiquidGlass
            className={`message-bubble-lg${isMine ? '' : ' message-bubble-lg--agent'}`}
            style={{ position: 'relative' }}
            {...BUBBLE_GLASS}
          >
            {voiceBlock}
            {/* Guardian 审批选项卡：决策后锁定为 ✓ 已选择 */}
            {message.approval && onResolveApproval ? (
              <ApprovalBubble
                approval={message.approval}
                onDecide={(decision) => onResolveApproval(message.approval!.id, decision)}
              />
            ) : null}
            {message.content && !message.approval ? <p>{message.content}</p> : null}
            {attachmentCard}
            {/* 编排方案确认卡：content 那句话是卡前的引语，所以排在它后面；过完卡收成一行 */}
            {message.plan && planKit ? <PlanBubble plan={message.plan} kit={planKit} /> : null}
          </LiquidGlass>
        )}
        {isFailed ? <SendFailure onRetry={() => onRetry?.(message)} /> : null}
        <span className="message-meta">
          {message.timestamp}
          {isAgent && agentRuntime ? (
            <span className="message-meta__origin">· {senderName} 运行在 {agentRuntime}</span>
          ) : null}
          {isMine && message.deliveryStatus === 'sent' ? <Check size={12} /> : null}
        </span>
      </div>
    </article>
  )
}

function TaskFloatWindow({ snapshot }: { snapshot: ChatWorkspaceSnapshot }): React.JSX.Element | null {
  const [collapsed, setCollapsed] = useState(false)
  if (collapsed) return null

  return (
    <GlassSurface className="task-float" cut="none">
      {/* 冰霜独占一层 */}
      <div className="task-float__frost" aria-hidden="true" />
      <header className="task-float__header">
        <Waves size={15} aria-hidden="true" />
        <h2>子智能体 · 并行工作中</h2>
        <button
          className="task-float__collapse"
          type="button"
          aria-label="收起并行状态"
          onClick={() => setCollapsed(true)}
        >
          <ChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} />
        </button>
      </header>
      <ul className="task-float__list">
        {snapshot.tasks.map((task) => {
          const StatusIcon = taskStatusIcon[task.status]
          return (
            <li className="task-row" key={task.id} data-status={task.status}>
              <span className="task-row__icon"><StatusIcon size={16} /></span>
              <span className="task-row__body">
                <span className="task-row__title">{task.title}</span>
                <span className="task-row__track">
                  {task.progress !== null ? (
                    <span className="task-row__bar">
                      <span className="task-row__fill" style={{ width: `${Math.round(task.progress * 100)}%` }} />
                    </span>
                  ) : (
                    <span className="task-row__bar task-row__bar--idle" />
                  )}
                </span>
              </span>
              <span className="task-row__side">
                <em data-status={task.status}>{taskStatusLabel[task.status]}</em>
                {task.progress !== null ? (
                  <strong>{Math.round(task.progress * 100)}%</strong>
                ) : (
                  <strong aria-hidden="true">···</strong>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </GlassSurface>
  )
}

function DevViewportTools(): React.JSX.Element | null {
  const params = new URLSearchParams(window.location.search)
  if (params.has('embed')) return null
  if (!import.meta.env.DEV) return null

  const setPreset = (preset: WindowPreset) => {
    void window.portalkDesktop?.setWindowPreset(preset)
  }

  const setScale = (scale: number) => {
    document.documentElement.style.setProperty('--orbit-ui-scale', String(scale))
  }

  const tuneToken = (token: string, value: string) => {
    document.documentElement.style.setProperty(token, value)
  }

  return (
    <aside className="dev-tools" aria-label="开发预览工具">
      <a className="dev-tools__gallery-link" href="#gallery">多尺寸对照</a>
      <span>窗口</span>
      <button type="button" onClick={() => setPreset('compact')}>1280</button>
      <button type="button" onClick={() => setPreset('standard')}>1440</button>
      <button type="button" onClick={() => setPreset('reference')}>1600</button>
      <span>缩放</span>
      <button type="button" onClick={() => setScale(0.8)}>80%</button>
      <button type="button" onClick={() => setScale(0.9)}>90%</button>
      <button type="button" onClick={() => setScale(1)}>100%</button>
      <button type="button" onClick={() => setScale(1.1)}>110%</button>
      <details className="dev-tuning">
        <summary>透明度</summary>
        <div className="dev-tuning__panel">
          <label>
            <span>弥散总闸</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              defaultValue="1"
              onChange={(event) => tuneToken('--orbit-disperse-master', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>玻璃总闸</span>
            <input
              type="range"
              min="0.3"
              max="1"
              step="0.01"
              defaultValue="0.65"
              onChange={(event) => tuneToken('--orbit-glass-master', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>背景亮度</span>
            <input
              type="range"
              min="0.2"
              max="1"
              step="0.01"
              defaultValue="1"
              onChange={(event) => tuneToken('--orbit-background-alpha', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>压暗层</span>
            <input
              type="range"
              min="0"
              max="0.6"
              step="0.01"
              defaultValue="0.24"
              onChange={(event) => tuneToken('--orbit-background-dim', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>普通玻璃</span>
            <input
              type="range"
              min="0.18"
              max="0.9"
              step="0.01"
              defaultValue="0.6"
              onChange={(event) => tuneToken('--orbit-glass-alpha', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>强调面板</span>
            <input
              type="range"
              min="0.18"
              max="0.95"
              step="0.01"
              defaultValue="0.72"
              onChange={(event) => tuneToken('--orbit-panel-alpha', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>消息气泡</span>
            <input
              type="range"
              min="0.3"
              max="0.95"
              step="0.01"
              defaultValue="0.78"
              onChange={(event) => tuneToken('--orbit-bubble-alpha', event.currentTarget.value)}
            />
          </label>
          <label>
            <span>浮层</span>
            <input
              type="range"
              min="0.45"
              max="0.98"
              step="0.01"
              defaultValue="0.86"
              onChange={(event) => tuneToken('--orbit-float-alpha', event.currentTarget.value)}
            />
          </label>
        </div>
      </details>
    </aside>
  )
}

function PreviewGallery(): React.JSX.Element {
  const base = `${window.location.pathname}?embed=1`
  const sizes: { label: string; w: number; h: number; scale: number }[] = [
    { label: '1280×800', w: 1280, h: 800, scale: 0.52 },
    { label: '1440×900', w: 1440, h: 900, scale: 0.52 },
    { label: '1600×1000', w: 1600, h: 1000, scale: 0.52 }
  ]

  return (
    <main className="preview-gallery">
      <header className="preview-gallery__head">
        <h1>桌面尺寸对照</h1>
        <p>同一渲染在三档桌面窗口下的真实比例 · <a href="#">返回应用</a></p>
      </header>
      <div className="preview-gallery__row">
        {sizes.map((item) => (
          <figure key={item.w} className="preview-gallery__frame" style={{ width: item.w * item.scale }}>
            <figcaption>{item.label} @ {Math.round(item.scale * 100)}%</figcaption>
            <div className="preview-gallery__viewport" style={{ width: item.w * item.scale, height: item.h * item.scale }}>
              <iframe
                src={`${base}#/`}
                title={`Portalk ${item.label}`}
                style={{ width: item.w, height: item.h, transform: `scale(${item.scale})` }}
              />
            </div>
          </figure>
        ))}
      </div>
    </main>
  )
}

export function App(): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<ChatWorkspaceSnapshot | null>(null)
  const [activeConversationId, setActiveConversationId] = useState<string>('')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [localMessages, setLocalMessages] = useState<Message[]>([])
  // hash 路由（#gallery / #demo-activity）：响应式监听，运行期切换立即生效
  const [route, setRoute] = useState(() => window.location.hash)
  useEffect(() => {
    const onHashChange = () => setRoute(window.location.hash)
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  const clock = useClock()
  useBackdropLumBootstrap()
  useFrostBackdropKick()
  const panelRef = useRef<HTMLDivElement>(null)
  // 对话列表的滚动条由 LiquidBar 接管（液态水银柱）：它要拿到滚动区本身去量位置 / 长度
  const conversationListRef = useRef<HTMLDivElement>(null)
  const [panelSize, setPanelSize] = useState({ w: 0, h: 0 })
  const arcPanelRef = useRef<HTMLDivElement>(null)
  const [arcPanelSize, setArcPanelSize] = useState({ w: 0, h: 0 })
  // 语音输入钮：idle → recording（已开麦）→ idle；denied=麦克风拒绝/不可用（短暂提示后回 idle）
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'denied'>('idle')
  const voiceStreamRef = useRef<MediaStream | null>(null)
  // 消息流滚动容器（自动滚底）
  const streamRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // composer 待发送附件（粘贴/拖拽/附件按钮统一入口）
  const [pendingAttachments, setPendingAttachments] = useState<
    NonNullable<Message['attachment']>[]
  >([])
  // 引用回复 / 多选模式 / 右键菜单 / 转发弹窗
  const [quotingMsg, setQuotingMsg] = useState<Message | null>(null)
  const [multiSelectMode, setMultiSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [msgMenu, setMsgMenu] = useState<{ x: number; y: number; message: Message } | null>(null)
  const [convMenu, setConvMenu] = useState<{ x: number; y: number; conversationId: string } | null>(null)
  // 头部标题/描述点击编辑（仅主题对话；direct 名随对象不可改）
  const [headerEdit, setHeaderEdit] = useState<'title' | 'description' | null>(null)
  const [headerDraft, setHeaderDraft] = useState('')
  // Agent 活动演示动效（无流式输出）：发送后 输入中 → 正在说话 → 工具调用 → 结束
  const [agentActivity, setAgentActivity] = useState<'typing' | 'speaking' | 'tool' | null>(null)
  const activityTimersRef = useRef<number[]>([])
  const [forwardRequest, setForwardRequest] = useState<{ messageIds: string[]; asMerge: boolean } | null>(null)
  // 列表侧：加号菜单 / 筛选 / 行内改名
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterMenuPos, setFilterMenuPos] = useState({ x: 0, y: 0 })
  const [filterId, setFilterId] = useState('all')
  const [renamingConvId, setRenamingConvId] = useState('')
  const [renameValue, setRenameValue] = useState('')
  const [plusMenuPos, setPlusMenuPos] = useState({ x: 0, y: 0 })
  const [agentMenuOpen, setAgentMenuOpen] = useState(false)
  const [favoritesOpen, setFavoritesOpen] = useState(false)
  // 右栏编队面板：实时 subagent 态势（壳 / 分身 / 临时工 / To Do），订阅式推送
  const runtime = useAgentRuntime()
  // 心跳树（P2 呈现件）：agent 活动语义账，吃 reader 触感事件的演示替身，订阅式推送
  const heartbeat = useHeartbeat()
  /** 心跳树 worker 名册：成员位 id → 展示名（分身给结构，树节点缩进配名） */
  const workerNames = useMemo(
    () => Object.fromEntries((runtime?.workers ?? []).map((worker) => [worker.id, worker.name])),
    [runtime]
  )
  const heartbeatVisible =
    heartbeat !== null && (heartbeat.state === 'working' || heartbeat.nodes.length > 0)
  // 设置弹窗（identity-dock 齿轮入口）
  const [settingsOpen, setSettingsOpen] = useState(false)
  // 环境动画总闸（design-system/ambient）：遮罩浮窗开 = 冻结粒子球 rAF/时钟走秒/液环；
  // 关 = 解冻（demo 路由在 settingsOpen 之外，不受此闸影响）
  useEffect(() => {
    setAmbientFrozen(settingsOpen)
  }, [settingsOpen])

  /** 加号菜单项目：数组驱动，后续追加（如添加好友）不动结构 */
  const plusMenuItems: Array<{ id: string; label: string; onSelect: () => void }> = [
    {
      id: 'topic',
      label: '新建主题对话',
      onSelect: () => {
        void handleCreateTopic()
      }
    },
    {
      id: 'group',
      label: '新建群聊',
      onSelect: () => {
        void handleCreateGroup()
      }
    }
  ]

  useEffect(() => () => {
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop())
  }, [])

  useEffect(() => {
    const el = panelRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect()
      setPanelSize({ w: Math.round(rect.width), h: Math.round(rect.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
    // snapshot 到位后对话面板才挂载，此时才存在可观测的元素
  }, [snapshot])

  const panelPath =
    panelSize.w > 0 && panelSize.h > 0 ? conversationPanelPath(panelSize.w, panelSize.h) : ''

  useEffect(() => {
    const el = arcPanelRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect()
      setArcPanelSize({ w: Math.round(rect.width), h: Math.round(rect.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
    // snapshot 到位后整壳才挂载，此时才存在可观测的元素
  }, [snapshot])

  const arcPath =
    arcPanelSize.w > 0 && arcPanelSize.h > 0 ? arcPanelPath(arcPanelSize.w, arcPanelSize.h) : ''

  useEffect(() => {
    let active = true
    void chatDataSource.getSnapshot().then((nextSnapshot) => {
      if (!active) return
      setSnapshot(nextSnapshot)
      setActiveConversationId(nextSnapshot.conversations[0]?.id ?? '')
    })
    return () => {
      active = false
    }
  }, [])

  // 默认主题（沉星水域）的粒子饱和出厂档拉满（2026-11-15 用户定案：沉星/坠月默认 1.5；
  // 冰河切预设时由 applyBackground 带各自的档）。放在快照 effect 旁：启动即生效
  useEffect(() => {
    setParticleGrade(0, 1.5)
  }, [])

  const conversationTags = useMemo(() => {
    const tags = new Set<string>()
    for (const conversation of snapshot?.conversations ?? []) {
      for (const tag of conversation.tags ?? []) tags.add(tag)
    }
    return Array.from(tags)
  }, [snapshot])

  const filterChips = [
    { id: 'all', label: '全部' },
    { id: 'carbon', label: '碳基' },
    { id: 'silicon', label: '硅基' },
    { id: 'group', label: '群聊' },
    { id: 'topic', label: '主题' },
    { id: 'archive', label: '归档' },
    ...conversationTags.map((tag) => ({ id: `tag:${tag}`, label: `# ${tag}` }))
  ]

  /* 筛选表单面板的分组结构（plus-menu 同款玻璃展开） */
  const filterMenuGroups = [
    { label: '全部', options: [{ id: 'all', label: '全部对话' }] },
    { label: '身份', options: [{ id: 'carbon', label: '碳基' }, { id: 'silicon', label: '硅基' }] },
    {
      label: '对话类型',
      options: [
        { id: 'group', label: '群聊' },
        { id: 'topic', label: '主题' },
        { id: 'archive', label: '归档对话' }
      ]
    },
    ...(conversationTags.length
      ? [{ label: '分组标签', options: conversationTags.map((tag) => ({ id: `tag:${tag}`, label: `# ${tag}` })) }]
      : [])
  ]

  const matchesFilter = (conversation: ConversationSummary): boolean => {
    // 归档对话只在「归档」栏出现——常规筛选（含「全部」）一律排除
    if (filterId === 'archive') return conversation.archived === true
    if (conversation.archived) return false
    if (filterId === 'all') return true
    if (filterId === 'carbon') return conversation.identity === 'carbon'
    if (filterId === 'silicon') return conversation.identity === 'silicon'
    if (filterId === 'group') return conversation.type === 'group'
    if (filterId === 'topic') return conversation.type === 'topic'
    if (filterId.startsWith('tag:')) return (conversation.tags ?? []).includes(filterId.slice(4))
    return true
  }

  const visibleConversations = useMemo(() => {
    if (!snapshot) return []
    const normalized = query.trim().toLocaleLowerCase()
    const filtered = snapshot.conversations.filter((conversation) => {
      if (!matchesFilter(conversation)) return false
      if (!normalized) return true
      return `${conversation.title} ${conversation.preview}`.toLocaleLowerCase().includes(normalized)
    })
    // 置顶行排最前（会话操作菜单「置顶」；同组内保持原有顺序）
    return [
      ...filtered.filter((conversation) => conversation.pinned),
      ...filtered.filter((conversation) => !conversation.pinned)
    ]
    // matchesFilter 只依赖 filterId 与快照字段
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, snapshot, filterId])

  const activeConversation = snapshot?.conversations.find(
    (conversation) => conversation.id === activeConversationId
  )

  // 当前对话下的 session（上栏切换器 / 上下文容量条 / 缓存命中率的数据面）：激活项不在本对话里时回落到主 session
  // （每段对话排第一的那段；没带 sessionId 的消息也归它）
  const conversationSessions = (snapshot?.sessions ?? []).filter(
    (session) => session.conversationId === activeConversationId
  )
  const activeSession =
    conversationSessions.find((session) => session.id === snapshot?.activeSessionId) ??
    conversationSessions[0] ??
    null

  const activeMessages = [...(snapshot?.messages ?? []), ...localMessages].filter(
    (message) =>
      message.conversationId === activeConversationId &&
      (message.sessionId ?? conversationSessions[0]?.id) === activeSession?.id
  )

  const lastActivityKey = activeMessages.length
    ? `${activeMessages.length}:${activeMessages[activeMessages.length - 1].id}:${
        activeMessages[activeMessages.length - 1].deliveryStatus
      }:${activeMessages[activeMessages.length - 1].content.length}`
    : ''

  // 换 session = 换一批消息，同样滚到底
  useEffect(() => {
    const el = streamRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [lastActivityKey, activeConversationId, activeSession?.id])

  /** AI 消息按 \n\n\n 拆多气泡（拆分 id 带 __pN 后缀，交互落回源消息） */
  const displayMessages = useMemo(() => {
    return activeMessages.flatMap((message) => {
      if (
        message.senderType !== 'agent' ||
        message.deliveryStatus === 'sending' ||
        !message.content.includes('\n\n\n')
      ) {
        return [message]
      }
      const parts = message.content
        .split(/\n\n\n+/)
        .map((part) => part.trim())
        .filter(Boolean)
      if (parts.length <= 1) return [message]
      return parts.map((text, index) => ({
        ...message,
        id: index === 0 ? message.id : `${message.id}__p${index}`,
        content: text
      }))
    })
  }, [activeMessages])

  const refreshSnapshot = async () => {
    setSnapshot(await chatDataSource.getSnapshot())
  }

  // 编排方案确认卡的外援：三个下拉的册 + 回应怎么交回数据源（组件不碰数据源，和审批卡同一条路）
  const planKit: PlanKit = {
    shells: snapshot?.runtimeShells ?? [],
    plannerModels: snapshot?.planModels.planner ?? [],
    executorModels: snapshot?.planModels.executor ?? [],
    onPick: async (planId, patch) => {
      const next = await chatDataSource.updatePlan(planId, patch)
      setSnapshot(next.snapshot)
    },
    onRespond: async (planId, decision, comment) => {
      const next = await chatDataSource.resolvePlan(planId, decision, comment)
      setSnapshot(next.snapshot)
      if (!next.followUpMs) return
      // 提了意见 = 它要改案重推：先亮「输入中」，到点再读一次快照（重推的那张卡这时才在）
      activityTimersRef.current.forEach((t) => window.clearTimeout(t))
      activityTimersRef.current = [
        window.setTimeout(() => setAgentActivity('typing'), 200),
        window.setTimeout(() => setAgentActivity('speaking'), next.followUpMs - 600),
        window.setTimeout(() => {
          void refreshSnapshot()
        }, next.followUpMs),
        window.setTimeout(() => setAgentActivity(null), next.followUpMs + 900)
      ]
    }
  }

  const sendText = async (rawContent: string, attachment?: Message['attachment']) => {
    const content = rawContent.trim()
    if (!snapshot || !activeConversation || (!content && !attachment)) return
    const tempId = `tmp-${crypto.randomUUID().slice(0, 8)}`
    setLocalMessages((messages) => [
      ...messages,
      {
        id: tempId,
        conversationId: activeConversation.id,
        sessionId: activeSession?.id,
        senderId: snapshot.currentUserId,
        senderType: 'human',
        content,
        timestamp: formatClockTime(),
        deliveryStatus: 'sending',
        replyTo: quotingMsg
          ? { id: quotingMsg.id, content: quotingMsg.content, senderType: quotingMsg.senderType }
          : undefined
      }
    ])
    try {
      await chatDataSource.sendMessage({
        conversationId: activeConversation.id,
        content: content || attachment?.title || '',
        replyToId: quotingMsg?.id,
        attachment
      })
    } finally {
      setQuotingMsg(null)
      await refreshSnapshot()
      setLocalMessages((messages) => messages.filter((message) => message.id !== tempId))
      // 心跳树：发言 → 开一轮工作（工具 burst → 在想 → heartbeat，节拍由心跳源驱动）
      heartbeatDataSource.beginTurn()
      // 活动演示动效：发送成功 → 输入中 → 正在说话；工具相改吃心跳树（P2 呈现件）
      activityTimersRef.current.forEach((t) => window.clearTimeout(t))
      activityTimersRef.current = [
        window.setTimeout(() => setAgentActivity('typing'), 200),
        window.setTimeout(() => setAgentActivity('speaking'), 1500),
        window.setTimeout(() => setAgentActivity(null), 2800)
      ]
    }
  }

  const sendDraft = () => {
    if (!snapshot || !activeConversation) return
    if (!draft.trim() && pendingAttachments.length === 0) return
    const [firstAttachment, ...restAttachments] = pendingAttachments
    void sendText(draft, firstAttachment)
    for (const attachment of restAttachments) void sendText('', attachment)
    setDraft('')
    setPendingAttachments([])
  }

  const retryFailed = async (message: Message) => {
    const isLocal = localMessages.some((m) => m.id === message.id)
    await chatDataSource.retryMessage({
      conversationId: message.conversationId,
      messageId: isLocal ? '' : message.id,
      content: message.content
    })
    if (isLocal) setLocalMessages((messages) => messages.filter((m) => m.id !== message.id))
    await refreshSnapshot()
  }

  const revokeMessageNow = async (message: Message) => {
    await chatDataSource.revokeMessage(message.conversationId, message.id)
    await refreshSnapshot()
  }

  const favoriteMessageNow = async (message: Message) => {
    await chatDataSource.favoriteMessages({ conversationId: message.conversationId, messageIds: [message.id] })
    await refreshSnapshot()
  }

  const canRevokeMessage = (message: Message): boolean => message.senderType === 'human'

  const enterMultiSelect = () => {
    setMultiSelectMode(true)
    setMsgMenu(null)
  }

  const exitMultiSelect = () => {
    setMultiSelectMode(false)
    setSelectedIds([])
  }

  const toggleMessageSelect = (sourceId: string) => {
    setSelectedIds((ids) =>
      ids.includes(sourceId) ? ids.filter((id) => id !== sourceId) : [...ids, sourceId]
    )
  }

  const selectedSourceIds = Array.from(new Set(selectedIds.map(sourceMessageId)))

  const openForwardDialog = (asMerge: boolean) => {
    setForwardRequest({ messageIds: selectedSourceIds, asMerge })
  }

  const confirmForward = async (targetConversationId: string) => {
    if (!forwardRequest) return
    await chatDataSource.forwardMessages({
      sourceConversationId: activeConversationId,
      messageIds: forwardRequest.messageIds,
      targetConversationId,
      asMerge: forwardRequest.asMerge
    })
    setForwardRequest(null)
    exitMultiSelect()
    await refreshSnapshot()
    setActiveConversationId(targetConversationId)
  }

  const saveSelectedAsFile = () => {
    if (!snapshot) return
    const picked = activeMessages.filter((m) => selectedSourceIds.includes(m.id))
    const lines = picked.map((m) => {
      const who =
        m.senderType === 'agent'
          ? snapshot.agents.find((a) => a.id === m.senderId)?.name ?? 'AI'
          : '我'
      return `[${m.timestamp}] ${who}：${m.content}`
    })
    const blob = new Blob([lines.join('\n\n')], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'Portalk 对话记录.txt'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const deleteSelected = async () => {
    await chatDataSource.deleteMessages(activeConversationId, selectedSourceIds)
    setSelectedIds([])
    await refreshSnapshot()
  }

  const favoriteSelected = async () => {
    await chatDataSource.favoriteMessages({ conversationId: activeConversationId, messageIds: selectedSourceIds })
    setSelectedIds([])
    await refreshSnapshot()
  }

  const handleCreateTopic = async () => {
    const { conversation } = await chatDataSource.createTopic({})
    await refreshSnapshot()
    setActiveConversationId(conversation.id)
  }

  const handleCreateGroup = async () => {
    const { conversation } = await chatDataSource.createGroup({})
    await refreshSnapshot()
    setActiveConversationId(conversation.id)
  }

  const handleRenameConversation = async (conversationId: string, title: string) => {
    await chatDataSource.renameConversation(conversationId, title)
    await refreshSnapshot()
    setRenamingConvId('')
  }

  const handleDeleteConversation = async (conversationId: string) => {
    await chatDataSource.deleteConversation(conversationId)
    const next = await chatDataSource.getSnapshot()
    setSnapshot(next)
    if (conversationId === activeConversationId) {
      setActiveConversationId(next.conversations[0]?.id ?? '')
    }
  }

  // 归档：打 archived 标记（常规列表隐藏、「归档」栏可见）；仅主题对话（对话动力学）
  const handleArchiveConversation = async (conversationId: string, archived = true) => {
    await chatDataSource.archiveConversation(conversationId, archived)
    const next = await chatDataSource.getSnapshot()
    setSnapshot(next)
    if (archived && conversationId === activeConversationId) {
      setActiveConversationId(next.conversations.find((c) => !c.archived)?.id ?? '')
    }
  }

  // 清空消息记录：会话保留，消息移除；仅主题对话
  const handleClearConversationMessages = async (conversationId: string) => {
    await chatDataSource.clearConversationMessages(conversationId)
    await refreshSnapshot()
  }

  const handlePinConversation = async (conversationId: string, pinned: boolean) => {
    await chatDataSource.pinConversation(conversationId, pinned)
    await refreshSnapshot()
  }

  // 头部点击编辑（仅主题对话）：标题走 rename 通道，描述走新 description 字段
  const startHeaderEdit = (field: 'title' | 'description') => {
    if (!activeConversation) return
    setHeaderDraft(
      field === 'title'
        ? activeConversation.title
        : (activeConversation.description ?? activeAgent?.activity ?? '')
    )
    setHeaderEdit(field)
  }

  const commitHeaderEdit = async () => {
    if (!headerEdit || !activeConversation) return
    const field = headerEdit
    const value = headerDraft.trim()
    setHeaderEdit(null)
    if (field === 'title' && value && value !== activeConversation.title) {
      await handleRenameConversation(activeConversationId, value)
    }
    if (field === 'description' && value !== (activeConversation.description ?? '')) {
      await handleSetConversationDescription(activeConversationId, value)
    }
  }

  const handleSetConversationDescription = async (conversationId: string, description: string) => {
    await chatDataSource.setConversationDescription(conversationId, description)
    await refreshSnapshot()
  }

  const handleSetTopicAgent = async (agentId: string) => {
    await chatDataSource.setConversationAgent(activeConversationId, agentId)
    await refreshSnapshot()
  }

  // 上栏 session 切换器：换一段 / 新开一段（快照回来，头栏仪表与消息流一起换）
  const handleSwitchSession = (sessionId: string) => {
    void chatDataSource.switchSession(sessionId).then((next) => setSnapshot(next.snapshot))
  }

  const handleCreateSession = () => {
    if (!activeConversation) return
    void chatDataSource.createSession({ conversationId: activeConversation.id }).then((next) =>
      setSnapshot(next.snapshot)
    )
  }

  const handleAddConversationTag = async (conversationId: string, tag: string) => {
    await chatDataSource.addConversationTag(conversationId, tag)
    await refreshSnapshot()
  }

  const quoteMessage = (message: Message) => {
    setQuotingMsg(message)
  }

  const resolveApprovalNow = (approvalId: string, decision: ToolApprovalDecision) => {
    void chatDataSource.resolveApproval(approvalId, decision).then((next) => setSnapshot(next.snapshot))
  }

  const messageMenuItems = (message: Message): ContextMenuItem[] => {
    const sourceId = sourceMessageId(message.id)
    return [
      {
        id: 'copy',
        label: '复制',
        onSelect: () => {
          void navigator.clipboard.writeText(message.content).catch(() => {})
        }
      },
      ...(message.voice
        ? [
            {
              id: 'stt',
              label: '语音转文字',
              disabled: true,
              disabledReason: '即将上线'
            }
          ]
        : []),
      {
        id: 'forward',
        label: '转发',
        onSelect: () => {
          setMsgMenu(null)
          setForwardRequest({ messageIds: [sourceId], asMerge: false })
        }
      },
      {
        id: 'favorite',
        label: '收藏',
        onSelect: () => {
          void favoriteMessageNow(message)
        }
      },
      {
        id: 'multi',
        label: '多选',
        onSelect: () => {
          enterMultiSelect()
        }
      },
      { id: 'translate', label: '翻译', disabled: true, disabledReason: '即将上线' },
      { id: 'remind', label: '提醒', disabled: true, disabledReason: '即将上线' },
      {
        id: 'quote',
        label: '引用',
        onSelect: () => {
          quoteMessage(message)
        }
      },
      {
        id: 'revoke',
        label: '撤回',
        danger: true,
        disabled: !canRevokeMessage(message),
        onSelect: () => {
          void revokeMessageNow(message)
        }
      }
    ]
  }

  const conversationMenuItems = (conversationId: string): ContextMenuItem[] => {
    const conversation = snapshot?.conversations.find((c) => c.id === conversationId)
    if (!conversation) return []
    // direct 会话名跟随对象（如 Agent 名），禁改；群聊/主题可改名
    const renameDisabled = conversation.type === 'direct'
    // 对话动力学（2026-11-15 甜心定案）：归档/清空消息仅主题对话——
    // 私聊是身份的专属通道（唯一、不可删），群聊走解散流程（未实现）
    const isTopic = conversation.type === 'topic'
    const archived = conversation.archived === true
    const items: ContextMenuItem[] = archived
      ? [
          {
            id: 'unarchive',
            label: '取消归档',
            onSelect: () => {
              void handleArchiveConversation(conversationId, false)
            }
          },
          {
            id: 'clear-messages',
            label: '删除（清空消息记录）',
            danger: true,
            onSelect: () => {
              void handleClearConversationMessages(conversationId)
            }
          }
        ]
      : [
          {
            id: 'pin',
            label: conversation.pinned ? '取消置顶' : '置顶',
            onSelect: () => {
              void handlePinConversation(conversationId, !conversation.pinned)
            }
          }
        ]
    if (isTopic && !archived) {
      items.push(
        {
          id: 'archive',
          label: '归档',
          onSelect: () => {
            void handleArchiveConversation(conversationId, true)
          }
        },
        {
          id: 'clear-messages',
          label: '删除（清空消息记录）',
          danger: true,
          onSelect: () => {
            void handleClearConversationMessages(conversationId)
          }
        }
      )
    }
    items.push(
      {
        id: 'rename',
        label: '改名',
        disabled: renameDisabled,
        disabledReason: renameDisabled ? '私聊会话名跟随对象' : undefined,
        prompt: {
          placeholder: '新的会话名',
          confirmLabel: '改名',
          initialValue: conversation.title,
          onSubmit: (value: string) => {
            void handleRenameConversation(conversationId, value)
          }
        }
      },
      {
        id: 'tag',
        label: '添加标签',
        prompt: {
          placeholder: '标签名',
          confirmLabel: '添加',
          onSubmit: (value: string) => {
            void handleAddConversationTag(conversationId, value)
          }
        }
      }
    )
    return items
  }

  const toggleVoiceCapture = async () => {
    if (voiceState === 'recording') {
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop())
      voiceStreamRef.current = null
      setVoiceState('idle')
      return
    }
    setVoiceState('recording') // 先亮起再要权限：失败即刻回退，无闪空
    try {
      voiceStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      voiceStreamRef.current = null
      setVoiceState('denied')
      window.setTimeout(() => setVoiceState('idle'), 1800)
    }
  }

  if (route === '#gallery') {
    return <PreviewGallery />
  }
  if (route === '#demo-activity') {
    return <ActivityDemo />
  }
  if (route === '#demo-glass') {
    return <RefractionDemo />
  }

  const composerPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(event.clipboardData.files)
    if (files.length === 0) return
    event.preventDefault()
    setPendingAttachments((prev) => [...prev, ...files.map(fileToAttachment)])
  }

  const composerDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
  }

  const composerDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0) {
      setPendingAttachments((prev) => [...prev, ...files.map(fileToAttachment)])
    }
  }

  const captureScreen = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true })
      const [track] = stream.getVideoTracks()
      const ImageCaptureCtor = (
        window as unknown as {
          ImageCapture?: new (track: MediaStreamTrack) => { grabFrame(): Promise<ImageBitmap> }
        }
      ).ImageCapture
      if (!ImageCaptureCtor) throw new Error('unsupported')
      const grabber = new ImageCaptureCtor(track)
      const frame = await grabber.grabFrame()
      stream.getTracks().forEach((t) => t.stop())
      const canvas = document.createElement('canvas')
      canvas.width = frame.width
      canvas.height = frame.height
      canvas.getContext('2d')?.drawImage(frame, 0, 0)
      setPendingAttachments((prev) => [
        ...prev,
        { title: `截图 ${formatClockTime()}`, meta: `${frame.width}×${frame.height}`, src: canvas.toDataURL('image/png') }
      ])
    } catch {
      // 用户取消或环境不支持：静默
    }
  }

  const sendFavorite = (favorite: FavoriteItem) => {
    setFavoritesOpen(false)
    void sendText(favorite.content)
  }

  if (!snapshot || !activeConversation) {
    return (
      <main className="app-loading">
        <AppBackdropMount />
        <span className="loading-mark"><OrbitIcon /></span>
        <p>正在进入 Portalk…</p>
      </main>
    )
  }

  const activeAgent = snapshot.agents.find((agent) =>
    activeConversation.participantIds.includes(agent.id)
  )
  const currentUser = snapshot.currentUserId

  return (
    <div className="app-root" data-settings-open={settingsOpen || undefined} data-development={import.meta.env.DEV || undefined}>
      <GlassFilterDefs />
      <AppBackdropMount />

      <header className="top-bar">
        <TopRibbon measureKey={`${activeConversation?.id ?? ''}|${activeAgent?.id ?? ''}`} />

        {/* 品牌字标：顶栏左段（拖拽区内，pointer-events 穿透保拖拽）。
            三条对齐契约见 .brand-logo 注释。
            液态金属字标（2026-12-02 用户「用金属条的方法重新绘制填充，做成会流动色彩、能适应背景的标，
            完全保留原有样式，最多加个描边」）：原图只当字形 + 反射场，颜色换成 LiquidBar 同一套铬色映射
            （随背景换色、会流动），描边随背景明暗起落（见 LiquidLogo）；钴蓝形态另压一汪羽化玻璃洼把网点
            糊开（.brand-logo::before） */}
        <span className="brand-logo">
          <LiquidLogo className="brand-logo__img" src={portalkLogo} alt="Portalk" />
        </span>

        <nav className="eye-navigation" aria-label="主要工作空间">
          <div className="eye-navigation__wing eye-navigation__wing--left">
            <IconButton label="对话" active><MessageCircle size={19} /></IconButton>
            <IconButton label="我的 Agent"><OrbitIcon size={19} /></IconButton>
            <IconButton label="能力书"><BookOpen size={19} /></IconButton>
            <IconButton label="通讯录"><UserRound size={19} /></IconButton>
          </div>
          <div
            className="eye-pupil"
            role="img"
            aria-label={`当前账号：${snapshot.currentUserName}`}
          >
            {/* 边线：装饰线同款的液态金属环（PupilRing） */}
            <PupilRing />
            {snapshot.currentUserAvatar ? (
              <img
                className="eye-pupil__avatar"
                src={snapshot.currentUserAvatar}
                alt=""
              />
            ) : (
              <span className="eye-pupil__glyph">{snapshot.currentUserName.slice(0, 1)}</span>
            )}
          </div>
          <div className="eye-navigation__wing eye-navigation__wing--right">
            <IconButton label="项目库"><Copy size={19} /></IconButton>
            <IconButton label="圈子"><CircleDashed size={19} /></IconButton>
            <IconButton label="收藏"><Sparkles size={19} /></IconButton>
            <IconButton label="共创社区"><Network size={19} /></IconButton>
          </div>
        </nav>

        <div className="top-bar__spacer" aria-hidden="true" />
        <WindowControls />
      </header>

      <main className="workspace">
        <div className="conversation-column">
          <div ref={panelRef} className="conversation-panel">
            {panelPath ? (
              <ConversationPanelChrome w={panelSize.w} h={panelSize.h} path={panelPath} />
            ) : null}
          <div className="search-row">
            <label className="search-field">
              <Search size={16} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索对话..."
            />
          </label>
          <IconButton
            label="新建主题对话"
            aria-haspopup="menu"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setPlusMenuPos({ x: rect.x, y: rect.y + rect.height + 6 })
              setPlusMenuOpen((open) => !open)
              setFilterOpen(false)
            }}
          >
            <Plus size={16} />
          </IconButton>
          <IconButton
            label="筛选对话"
            aria-haspopup="menu"
            active={filterOpen || filterId !== 'all'}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setFilterMenuPos({ x: rect.x, y: rect.y + rect.height + 6 })
              setFilterOpen((open) => !open)
              setPlusMenuOpen(false)
            }}
          >
            <SlidersHorizontal size={16} />
          </IconButton>
        </div>
        {plusMenuOpen ? (
          <>
            <div className="menu-overlay" onClick={() => setPlusMenuOpen(false)} />
            <div
              className="plus-menu"
              style={{
                left: Math.min(plusMenuPos.x, window.innerWidth - 180),
                top: Math.min(plusMenuPos.y, window.innerHeight - 110)
              }}
            >
              {plusMenuItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.onSelect()
                    setPlusMenuOpen(false)
                  }}
                >
                  <Plus size={14} aria-hidden="true" />
                  {item.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {filterOpen ? (
          <>
            <div className="menu-overlay" onClick={() => setFilterOpen(false)} />
            <div
              className="plus-menu filter-menu"
              style={{
                left: Math.min(filterMenuPos.x, window.innerWidth - 200),
                top: Math.min(filterMenuPos.y, window.innerHeight - 420)
              }}
            >
              {filterMenuGroups.map((group) => (
                <div className="filter-menu__group" key={group.label}>
                  <span className="filter-menu__group-label">{group.label}</span>
                  {group.options.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`filter-menu__option${filterId === option.id ? ' is-active' : ''}`}
                      onClick={() => setFilterId(option.id)}
                    >
                      <span>{option.label}</span>
                      {filterId === option.id ? <MenuCheck aria-hidden="true" /> : null}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : null}

          {/* 2026-11-30 用户「左栏还是用透明吧」：对话列表撤掉液态水银柱，回全局默认的透明细条 */}
          <div ref={conversationListRef} className="conversation-list">
            {visibleConversations.length === 0 ? (
              <div className="conversation-empty">该筛选下暂无对话</div>
            ) : null}
            {visibleConversations.map((conversation) => {
              const itemAgent = conversation.agentId
                ? snapshot.agents.find((agent) => agent.id === conversation.agentId)
                : undefined
              const isAgentItem =
                conversation.type !== 'group' &&
                conversation.participantIds.some((id) =>
                  snapshot.agents.some((agent) => agent.id === id && id !== currentUser)
                )
              return renamingConvId === conversation.id ? (
                <div key={conversation.id} className="conversation-rename">
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && renameValue.trim()) {
                        void handleRenameConversation(conversation.id, renameValue.trim())
                      }
                      if (event.key === 'Escape') setRenamingConvId('')
                    }}
                    onBlur={() => {
                      if (renameValue.trim()) void handleRenameConversation(conversation.id, renameValue.trim())
                      else setRenamingConvId('')
                    }}
                    aria-label="新的会话名"
                  />
                </div>
              ) : (
                <ConversationItem
                  key={conversation.id}
                  conversation={conversation}
                  selected={conversation.id === activeConversationId}
                  isAgent={isAgentItem}
                  avatarSrc={itemAgent?.avatarSrc}
                  onSelect={() => {
                    setActiveConversationId(conversation.id)
                    setRenamingConvId('')
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setMsgMenu(null)
                    setConvMenu({ x: event.clientX, y: event.clientY, conversationId: conversation.id })
                  }}
                />
              )
            })
          }
          </div>

          <div className="identity-dock">
            <div className="identity-dock__clock">
              <span>{clock.date}</span>
              <strong className="identity-dock__time">
                <DotMatrixTime value={clock.time} />
              </strong>
              <div className="identity-dock__weekday-row">
                <small>{clock.weekday}</small>
                <IconButton
                  className="identity-dock__settings"
                  label="设置"
                  onClick={() => setSettingsOpen(true)}
                >
                  <SettingsGear size={13} />
                </IconButton>
              </div>
              {/* 服务异常才呈现：正常态静默（异常通知走对应位置推送） */}
              {snapshot.systemStatus.tone !== 'ok' ? (
                <p className="identity-dock__status" data-tone={snapshot.systemStatus.tone}>
                  <CircleCheck size={13} />
                  {snapshot.systemStatus.label}
                </p>
              ) : null}
            </div>
          </div>
          </div>
          <div className="identity-dock__planet">
            <ParticleOrb size={135} seed={41} active={false} ring />
          </div>
        </div>

        <section className="chat-stage">
          <header className="chat-header">
            <div className="chat-identity">
              {/* 主题对话优先：topic 用自己的轨道徽记，Agent 身份走标题行的在线态 */}
              {activeConversation.type === 'topic' ? (
                <img
                  className="topic-avatar topic-avatar--lg"
                  src={topicDefaultAvatar}
                  alt=""
                  aria-hidden="true"
                />
              ) : activeAgent ? (
                <span className="avatar-wrap">
                  <AgentAvatar
                    name={activeAgent.name}
                    presence={activeAgent.presence}
                    size={46}
                    avatarSrc={activeAgent.avatarSrc}
                  />
                  <span className="ai-tag">AI</span>
                </span>
              ) : (
                <AvatarDisc name={activeConversation.title} tone="ceramic" size="lg" />
              )}
              <div className="chat-header__text">
                {headerEdit === 'title' ? (
                  <input
                    className="chat-header__edit chat-header__edit--title"
                    value={headerDraft}
                    autoFocus
                    onChange={(event) => setHeaderDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void commitHeaderEdit()
                      if (event.key === 'Escape') setHeaderEdit(null)
                    }}
                    onBlur={() => void commitHeaderEdit()}
                    aria-label="对话标题"
                  />
                ) : (
                  <h2>
                    {activeConversation.type === 'topic' ? (
                      <span
                        className="chat-header__editable"
                        data-editable
                        role="button"
                        tabIndex={0}
                        title="点击编辑标题"
                        onClick={() => startHeaderEdit('title')}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') startHeaderEdit('title')
                        }}
                      >
                        {activeConversation.title}
                      </span>
                    ) : (
                      activeConversation.title
                    )}
                    {activeAgent ? (
                      <>
                        <i data-presence={activeAgent.presence} />
                        <small>{presenceLabel[activeAgent.presence]}</small>
                      </>
                    ) : null}
                  </h2>
                )}
                {headerEdit === 'description' ? (
                  <input
                    className="chat-header__edit"
                    value={headerDraft}
                    autoFocus
                    onChange={(event) => setHeaderDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void commitHeaderEdit()
                      if (event.key === 'Escape') setHeaderEdit(null)
                    }}
                    onBlur={() => void commitHeaderEdit()}
                    aria-label="对话描述"
                  />
                ) : (
                  <p
                    className="chat-header__status"
                    {...(activeConversation.type === 'topic'
                      ? {
                          'data-editable': true,
                          role: 'button',
                          tabIndex: 0,
                          title: '点击编辑描述',
                          onClick: () => startHeaderEdit('description'),
                          onKeyDown: (event: React.KeyboardEvent) => {
                            if (event.key === 'Enter') startHeaderEdit('description')
                          }
                        }
                      : {})}
                  >
                    {activeConversation.description ??
                      activeAgent?.activity ??
                      (activeConversation.type === 'topic' ? '添加对话描述…' : '群聊中的协作空间')}
                  </p>
                )}
                {activeConversation.type === 'topic' ? (
                  <div className="agent-selector">
                    <button
                      type="button"
                      className="agent-selector__trigger"
                      onClick={() => setAgentMenuOpen((open) => !open)}
                      aria-haspopup="listbox"
                      aria-expanded={agentMenuOpen}
                    >
                      <span>
                        {activeConversation.agentId
                          ? `Agent · ${
                              snapshot.agents.find((agent) => agent.id === activeConversation.agentId)?.name ??
                              '未绑定'
                            }`
                          : '选择 Agent'}
                      </span>
                      <ChevronDown size={12} aria-hidden="true" />
                    </button>
                    {agentMenuOpen ? (
                      <>
                        <div className="menu-overlay" onClick={() => setAgentMenuOpen(false)} />
                        <ul className="agent-selector__menu" role="listbox" aria-label="选择 Agent">
                          {snapshot.agents.map((agent) => (
                            <li key={agent.id}>
                              <button
                                type="button"
                                role="option"
                                aria-selected={agent.id === activeConversation.agentId}
                                onClick={() => {
                                  void handleSetTopicAgent(agent.id)
                                  setAgentMenuOpen(false)
                                }}
                              >
                                <span>{agent.name}</span>
                                {agent.id === activeConversation.agentId ? (
                                  <Check size={12} aria-hidden="true" />
                                ) : null}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {/* 第三行（2026-12-06 用户「对话交互主体上栏，加…」）：session 切换器 + 上下文容量条 + 缓存命中率度数；
                    对话下没有 session（群聊）就不占这一行 */}
                {activeSession ? (
                  <div className="chat-meters-row">
                    <SessionSwitch
                      sessions={conversationSessions}
                      activeId={activeSession.id}
                      onSelect={handleSwitchSession}
                      onCreate={handleCreateSession}
                    />
                    <ContextMeters session={activeSession} />
                  </div>
                ) : null}
              </div>
            </div>
            <div className="chat-header__actions">
              <IconButton label="搜索当前对话"><Search size={18} /></IconButton>
              <IconButton label="更多操作"><MoreHorizontal size={19} /></IconButton>
            </div>
          </header>

          {/* 液态水银柱滚动条（2026-11-30 用户「对话主体界面用有水银金属注入感的滚动条，要比现在的左栏更亮」）：
              铺在消息流的原生滚动条 gutter 上（原生条只留全透明的槽），亮档。内容放得下时整根管不画 */}
          <LiquidBar trackRef={streamRef} tone="bright" />
          {/* 气泡的玻璃（2026-12-02 用户「人类和 Agent 的气泡也要这种边缘液化＋色散的效果」）：一个离屏 WebGL 逐块画、
              零拷贝搬进各气泡自己 .glass 里的画布（RefractionOverlay）；本组件不往这里放任何 DOM */}
          <RefractionOverlay trackRef={streamRef} selector=".message-bubble-lg" />
          <div className="message-stream" ref={streamRef}>
            <div className="conversation-day"><span>今天</span></div>
            {displayMessages.map((message) => {
              if (message.senderType === 'system') {
                return (
                  <div key={message.id} className="msg-system">
                    {message.content}
                  </div>
                )
              }
              const sender = snapshot.agents.find((agent) => agent.id === message.senderId)
              return (
                <MessageBubble
                  key={message.id}
                  message={message}
                  currentUserId={currentUser}
                  senderName={sender?.name ?? '你'}
                  isAgent={Boolean(sender)}
                  onResolveApproval={(approvalId, decision) => {
                    void chatDataSource.resolveApproval(approvalId, decision).then((next) => setSnapshot(next.snapshot))
                  }}
                  planKit={planKit}
                  agentRuntime={sender?.runtime}
                  agentAvatarSrc={sender?.avatarSrc}
                  multiSelectMode={multiSelectMode}
                  selected={selectedIds.includes(message.id)}
                  onToggleSelect={toggleMessageSelect}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setConvMenu(null)
                    setMsgMenu({ x: event.clientX, y: event.clientY, message })
                  }}
                  onRetry={(failedMessage) => void retryFailed(failedMessage)}
                />
              )
            })}
            {agentActivity === 'typing' || agentActivity === 'speaking' ? (
              <article className="message-row agent-activity" data-mine={false}>
                <ParticleOrb size={40.8} seed={13} active />
                <div className="agent-activity__body">
                  {agentActivity === 'typing' ? (
                    <span className="agent-activity__line">
                      <Keyboard size={13} className="kb-typing" aria-hidden="true" />
                      输入中
                    </span>
                  ) : (
                    <span className="agent-activity__line">
                      <Mic size={13} className="mic-speaking" aria-hidden="true" />
                      正在说话
                    </span>
                  )}
                </div>
              </article>
            ) : heartbeatVisible && heartbeat ? (
              /* 心跳树接管工具相：实时触感事件语义账（P2 呈现件；11-18 定案——
                  在干什么/长静默=在想/收束 heartbeat；machineLine 留节点给排障） */
              <HeartbeatTree snapshot={heartbeat} workerNames={workerNames} />
            ) : null}
          </div>

          <footer className="composer-shell">
            {/* 编排条（《编排面》§7 任务书小窗；2026-12-06 用户「输入栏上方一个可展开的编排可视化」）：
                和输入坞同宽同材质，有工作流才弹、默认收起；展开是贴在条上方的浮层（按壳分节、横向阶段管线、
                每个 subagent 可换底模 / 掐断）；数据面 = 右栏编队面板同一个实时源。壳的停止 / 唤醒只在右栏，这里不重复 */}
            {runtime ? (
              <OrchestrationStrip
                snapshot={runtime}
                onKillWorker={(workerId) => void agentRuntimeDataSource.killWorker(workerId)}
                onSetWorkerModel={(workerId, modelId) => void agentRuntimeDataSource.setWorkerModel(workerId, modelId)}
                onSetShellWorkerModel={(shellId, modelId) => void agentRuntimeDataSource.setShellWorkerModel(shellId, modelId)}
              />
            ) : null}
            {multiSelectMode ? (
            <MultiSelectBar
              count={selectedIds.length}
              onExit={exitMultiSelect}
              onForwardEach={() =>
                setForwardRequest({ messageIds: selectedSourceIds, asMerge: false })
              }
              onForwardMerge={() =>
                setForwardRequest({ messageIds: selectedSourceIds, asMerge: true })
              }
              onFavorite={() => void favoriteSelected()}
              onSave={saveSelectedAsFile}
              onDelete={() => void deleteSelected()}
            />
          ) : (
          <RefractionGlass
            className="composer"
            radius={26}
            displace={0}
            saturation={1.22}
            // 折射 / 色散档与面板同档（2026-12-02）；雾 0（雾宽走全局 --orbit-glass-blur）
            distortionScale={-90}
            greenOffset={10}
            blueOffset={20}
            borderWidth={0.28}
            onPaste={composerPaste}
            onDrop={composerDrop}
            onDragOver={composerDragOver}
          >
            {quotingMsg ? (
              <div className="composer__quote">
                <Reply size={12} aria-hidden="true" />
                <span className="composer__quote-text">
                  {quotingMsg.senderType === 'agent' ? 'AI' : '我'}：
                  {truncateText(quotingMsg.content, 30)}
                </span>
                <button
                  type="button"
                  className="composer__quote-cancel"
                  aria-label="取消引用"
                  onClick={() => setQuotingMsg(null)}
                >
                  <X size={12} />
                </button>
              </div>
            ) : null}
            {pendingAttachments.length > 0 ? (
              <div className="composer__attachments">
                {pendingAttachments.map((attachment, index) => (
                  <span key={`${attachment.title}-${index}`} className="attachment-chip">
                    {attachment.src ? (
                      <img src={attachment.src} alt={attachment.title} />
                    ) : null}
                    <span className="attachment-chip__title">{attachment.title}</span>
                    <button
                      type="button"
                      aria-label="移除附件"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((_, i) => i !== index))
                      }
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <button
              className={`composer__voice${voiceState === 'recording' ? ' is-recording' : ''}${voiceState === 'denied' ? ' is-denied' : ''}`}
              type="button"
              data-state={voiceState}
              aria-label={voiceState === 'recording' ? '停止语音输入' : '开始语音输入'}
              aria-pressed={voiceState === 'recording'}
              title={voiceState === 'denied' ? '麦克风不可用' : undefined}
              onClick={() => void toggleVoiceCapture()}
            >
              <Mic size={18} />
            </button>
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    sendDraft()
                  }
                }}
                rows={1}
                placeholder="发送消息..."
              />
              <div className="composer__tools">
                <IconButton label="添加附件" onClick={() => fileInputRef.current?.click()}>
                  <Paperclip size={16} />
                </IconButton>
                <IconButton label="发送收藏" aria-haspopup="menu" onClick={() => setFavoritesOpen((open) => !open)}>
                  <Star size={15} />
                </IconButton>
                <IconButton label="截图" onClick={() => void captureScreen()}>
                  <Camera size={16} />
                </IconButton>
              </div>
              {favoritesOpen ? (
                <div className="favorites-pop">
                  {snapshot.favorites.length === 0 ? (
                    <p className="favorites-pop__empty">还没有收藏</p>
                  ) : (
                    snapshot.favorites.map((favorite) => (
                      <button
                        key={favorite.id}
                        type="button"
                        className="favorites-pop__item"
                        onClick={() => sendFavorite(favorite)}
                      >
                        <strong>{favorite.title}</strong>
                        <small>{favorite.content}</small>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
              <button
                className="send-button"
                type="button"
                aria-label="发送"
                onClick={sendDraft}
                disabled={!draft.trim() && pendingAttachments.length === 0}
              >
                <Send size={20} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="composer__file-input"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? [])
                  if (files.length > 0) {
                    setPendingAttachments((prev) => [...prev, ...files.map(fileToAttachment)])
                  }
                  event.target.value = ''
                }}
              />
            </RefractionGlass>
          )}
          </footer>
        </section>
      </main>

      {/* 右侧拱角玻璃面板：单角大圆弧异形壳+左缘绕章缺口（SVG 蒙版/描边，左栏同工艺），
          材质与左栏对话面板同配方（面纱+折射声明+9 色外沿光场+银缘线）；
          骑缝章=runtime shell 切换器（send-button 同配方钮 + 五小时额度环）；
          内容层=编队面板（实时 subagent 态势，壳不吃事件、内容层与章各自开放交互，
          内容 hit-area 用同一轮廓 path 裁切）；详见 app.css .arc-panel 段注释 */}
      <div ref={arcPanelRef} className="arc-panel">
        {arcPath && snapshot ? (
          <ArcPanelChrome
            w={arcPanelSize.w}
            h={arcPanelSize.h}
            path={arcPath}
            runtimeShells={snapshot.runtimeShells}
            activeRuntimeShellId={snapshot.activeRuntimeShellId}
            onSwitchRuntime={(shellId) => {
              void chatDataSource.setActiveRuntimeShell(shellId).then((next) => setSnapshot(next.snapshot))
            }}
          />
        ) : null}
        {arcPath && runtime ? (
          <AgentRuntimePanel
            snapshot={runtime}
            clipPath={`path('${arcPath}')`}
            onKillShell={(shellId) => void agentRuntimeDataSource.killShell(shellId)}
            onWakeShell={(shellId) => void agentRuntimeDataSource.wakeShell(shellId)}
          />
        ) : null}
      </div>

      {/* 全局右键菜单（消息 / 会话共用渲染器） */}
      {settingsOpen ? (
        <SettingsModal
          avatarSrc={snapshot.currentUserAvatar}
          onCancel={() => setSettingsOpen(false)}
          onAvatarChange={(dataUrl) => {
            void chatDataSource.setAvatar(dataUrl).then((next) => setSnapshot(next.snapshot))
          }}
        />
      ) : null}

      <ContextMenuOverlay
        menu={
          msgMenu
            ? {
                x: msgMenu.x,
                y: msgMenu.y,
                items: messageMenuItems(msgMenu.message)
              }
            : convMenu
              ? {
                  x: convMenu.x,
                  y: convMenu.y,
                  title: '会话操作',
                  items: conversationMenuItems(convMenu.conversationId)
                }
              : null
        }
        onClose={() => {
          setMsgMenu(null)
          setConvMenu(null)
        }}
      />
      {/* 转发目标选择（逐条 / 合并共用） */}
      {forwardRequest ? (
        <ForwardDialog
          conversations={snapshot.conversations}
          sourceConversationId={activeConversationId}
          onCancel={() => setForwardRequest(null)}
          onConfirm={(targetId) => void confirmForward(targetId)}
        />
      ) : null}

      <DevViewportTools />
    </div>
  )
}

{/* 全局玻璃位移滤镜：所有 .glass-surface 的冰霜层 filter:url() 引用——
    边缘折射（ReactBits GlassSurface 同款机制，贴图=径向渐变灰→白）。
    必须以组件形式挂进 React 树：模块顶层的孤立 JSX 语句会被直接丢弃，滤镜不生效 */}
function GlassFilterDefs(): React.JSX.Element {
  return (
    <svg className="orbit-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter id="orbit-glass-displace" x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
          <feImage href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%0A%3Cdefs%3E%3CradialGradient id='g' cx='0.5' cy='0.5' r='0.72'%3E%0A%3Cstop offset='0.55' stop-color='rgb(128,128)'/%3E%3Cstop offset='1' stop-color='rgb(255,244)'/%3E%3C/radialGradient%3E%3C/defs%3E%0A%3Crect width='400' height='300' fill='rgb(128,128)'/%3E%3Crect width='400' height='300' fill='url(#g)'/%3E%3C/svg%3E" x="0" y="0" width="100%" height="100%" result="map" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="30" result="dispR" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="55" result="dispG" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="80" result="dispB" xChannelSelector="R" yChannelSelector="G" />
          {/* 面板/顶带偏色：亮度掩模 × 光谱 flood（物理棱镜序：红端位移最小→紫端位移最大，
              通道 screen 回加=原始亮度不过曝；刻意避开绿谱段）
              禁用通道缩放式 tint——screen 叠加会 G 通道碾压出绿洗 */}
          <feColorMatrix in="dispR" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskR" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-r))', floodOpacity: 'calc(var(--orbit-flood-r-op) * var(--orbit-flood-scale))' }} result="colR" />
          <feComposite in="colR" in2="maskR" operator="in" result="chR" />
          <feColorMatrix in="dispG" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskG" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-g))', floodOpacity: 'calc(var(--orbit-flood-g-op) * var(--orbit-flood-scale))' }} result="colG" />
          <feComposite in="colG" in2="maskG" operator="in" result="chG" />
          <feColorMatrix in="dispB" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskB" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-b))', floodOpacity: 'calc(var(--orbit-flood-b-op) * var(--orbit-flood-scale))' }} result="colB" />
          <feComposite in="colB" in2="maskB" operator="in" result="chB" />
          <feBlend in="chR" in2="chG" mode="screen" result="rg" />
          <feBlend in="rg" in2="chB" mode="screen" result="rgb" />
        </filter>
        {/* 体散层专用（#orbit-body-disperse）：纯三通道位移拆色，无冰霜链的 flood 偏色——
            洗层自带光谱色，再叠柠檬 flood 会被屏幕混合染成橄榄色 */}
        <filter id="orbit-body-disperse" x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
          <feImage href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%0A%3Cdefs%3E%3CradialGradient id='g' cx='0.5' cy='0.5' r='0.72'%3E%0A%3Cstop offset='0.55' stop-color='rgb(128,128)'/%3E%3Cstop offset='1' stop-color='rgb(255,244)'/%3E%3C/radialGradient%3E%0A%3C/defs%3E%0A%3Crect width='400' height='300' fill='rgb(128,128)'/%3E%3Crect width='400' height='300' fill='url(#g)'/%3E%3C/svg%3E" x="0" y="0" width="100%" height="100%" result="map" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="30" result="dR" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="55" result="dG" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="80" result="dB" xChannelSelector="R" yChannelSelector="G" />
          <feBlend in="dR" in2="dG" mode="screen" result="rg2" />
          <feBlend in="rg2" in2="dB" mode="screen" result="rgb2" />
        </filter>
        {/* 气泡档小位移（亮度保持版）：与 #orbit-glass-displace 同构（通道分离掩模 + flood 染色 + screen 回加），
            亮度 = 原始背板——纯 screen 叠加版会把细光带叠亮三倍（线条感根因）；
            flood 用面板同款光谱配比（蓝主导/金/玫瑰低语），小元素位移量同步收小 */}
        <filter id="orbit-bubble-displace" x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
          <feImage href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='300'%3E%0A%3Cdefs%3E%3CradialGradient id='g' cx='0.5' cy='0.5' r='0.72'%3E%0A%3Cstop offset='0.55' stop-color='rgb(128,128)'/%3E%3Cstop offset='1' stop-color='rgb(255,244)'/%3E%3C/radialGradient%3E%0A%3C/defs%3E%0A%3Crect width='400' height='300' fill='rgb(128,128)'/%3E%3Crect width='400' height='300' fill='url(#g)'/%3E%3C/svg%3E" x="0" y="0" width="100%" height="100%" result="map" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="18" result="dispR" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="30" result="dispG" xChannelSelector="R" yChannelSelector="G" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="46" result="dispB" xChannelSelector="R" yChannelSelector="G" />
          <feColorMatrix in="dispR" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskR" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-r))', floodOpacity: 'calc(var(--orbit-flood-r-op) * var(--orbit-flood-scale))' }} result="colR" />
          <feComposite in="colR" in2="maskR" operator="in" result="chR" />
          <feColorMatrix in="dispG" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskG" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-g))', floodOpacity: 'calc(var(--orbit-flood-g-op) * var(--orbit-flood-scale))' }} result="colG" />
          <feComposite in="colG" in2="maskG" operator="in" result="chG" />
          <feColorMatrix in="dispB" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.45 0.65 0.2 0 0" result="maskB" />
          <feFlood style={{ floodColor: 'rgb(var(--orbit-disperse-flood-b))', floodOpacity: 'calc(var(--orbit-flood-b-op) * var(--orbit-flood-scale))' }} result="colB" />
          <feComposite in="colB" in2="maskB" operator="in" result="chB" />
          <feBlend in="chR" in2="chG" mode="screen" result="rg" />
          <feBlend in="rg" in2="chB" mode="screen" result="rgb" />
        </filter>
      </defs>
    </svg>
  )
}

/** 背景挂载点：图片主题 = 铺壁纸的 .app-backdrop；场景主题 = 活画布（夜幕流星 MeteorBackdrop / 晨光水纹 RippleBackdrop）。
 *  当前是哪种读 --orbit-background-image 的场景键（design-system/backdropScene）；换主题等 BACKDROP_SOLVED_EVENT
 *  （解算落定才广播，token 已写完）再重读一次 */
function AppBackdropMount(): React.JSX.Element {
  const [scene, setScene] = useState<SceneId | null>(() => activeScene())
  useEffect(() => {
    const onSolved = () => setScene(activeScene())
    window.addEventListener(BACKDROP_SOLVED_EVENT, onSolved)
    return () => window.removeEventListener(BACKDROP_SOLVED_EVENT, onSolved)
  }, [])
  if (scene === 'meteors') return <MeteorBackdrop />
  if (scene === 'ripples') return <RippleBackdrop />
  return <div className="app-backdrop" aria-hidden="true" />
}
