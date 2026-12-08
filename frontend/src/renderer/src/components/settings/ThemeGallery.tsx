import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Plus, X } from 'lucide-react'

/** 激活面板占可用宽度的比例（扣掉间隙和右侧自定义窄块），其余面板平分剩下的。
 *  grow 是激活面板的 flex-grow：grow / (grow + 其余块数) 正好等于这个占比（同 ReactBits 的算法） */
const EXPAND_RATIO = 0.52
/** 面板间隙 / 「预设 | 自定义」两部分之间多留的那一截 / 自定义空块的宽度 / 画廊高度（px） */
const GAP = 6
const PART_GAP = 10
const ADD_WIDTH = 64
const HEIGHT = 144
/** 非激活面板的视差幅度（翻折角是 CSS 里 theme-fold 的 rotateY，不在这里） */
const PARALLAX = 0.5
/** 自定义背景在画廊里的键（SettingsModal 的 bgSelected 也用 'custom'） */
const CUSTOM_ID = 'custom'

/** 一块面板 */
export interface ThemeGalleryPanel {
  id: string
  /** 无障碍名称——面板上不显示文字（2026-12-04 用户「不给每个交互命名了吧」） */
  label: string
  /** 缩略图；没有 = 纯色面板（color）：夜幕流星纯黑「就用纯黑来表达」、晨光水纹近白 */
  image?: string
  /** 没有缩略图时的纯色底 */
  color?: string
}

interface ThemeGalleryProps {
  /** 左边这一部分：预设 */
  panels: ThemeGalleryPanel[]
  /** 当前生效的主题键（预设 id 或 'custom'） */
  selected: string
  onSelect: (id: string) => void
  /** 自定义背景（dataURL）；null = 还没有 → 右边是窄的半透明块 + 加号 */
  custom: string | null
  onImport: () => void
  onRemoveCustom: () => void
}

/**
 * 主题的手风琴画廊（2026-12-04 用户「设置里的主题可以做成这种交互吗」→ ReactBits AccordionGallery）：
 * hover / 聚焦的那一块按 flex-grow 展开，两侧的面板向外翻折（3D）、图做一点视差并压暗；鼠标移开回到当前生效的那一块。
 * 原版用 GSAP 驱动布局，这里全走 CSS 过渡（项目里没有 GSAP）：JS 只算三个数——激活面板的 grow、图窗宽度、每块图的视差偏移。
 * 左边是预设，隔一截是自定义：没图 = 不参与手风琴的窄块；有图 = 加盟最右一块，角上一枚移除钮。
 * 语义按单选组（radiogroup）：方向键在块之间走，回车 / 空格 = 点击应用。
 */
export function ThemeGallery({ panels, selected, onSelect, custom, onImport, onRemoveCustom }: ThemeGalleryProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLElement | null)[]>([])
  /** 参与手风琴的面板：预设 +（有图时的）自定义 */
  const items = custom ? [...panels, { id: CUSTOM_ID, label: '自定义背景', image: custom }] : panels
  const count = items.length
  const selectedIndex = Math.max(0, items.findIndex((item) => item.id === selected))
  const [active, setActive] = useState(selectedIndex)
  /** 图窗宽度：激活面板展开后的宽度再放一点——没完全展开时露出的是图的中间一段 */
  const [mediaSize, setMediaSize] = useState(220)

  // 没人在画廊上时，展开的永远是当前生效的那一块（外面换了主题也跟着走）
  useEffect(() => {
    setActive(selectedIndex)
  }, [selectedIndex])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const measure = (): void => {
      const reserved = GAP * (count - 1) + (custom ? 0 : GAP + PART_GAP + ADD_WIDTH)
      const usable = Math.max(120, el.clientWidth - reserved)
      setMediaSize(Math.max(140, usable * EXPAND_RATIO * 1.22))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [count, custom])

  const current = Math.min(active, count - 1)
  const grow = count > 1 ? (EXPAND_RATIO * (count - 1)) / (1 - EXPAND_RATIO) : 1
  const sideOf = (index: number): 'left' | 'active' | 'right' => (index === current ? 'active' : index < current ? 'left' : 'right')
  /** 视差：离激活块越远偏得越多（夹在 ±1.5 块），左边的往右挪、右边的往左挪 */
  const shiftOf = (index: number): number => Math.max(-1.5, Math.min(1.5, current - index)) * PARALLAX * mediaSize * 0.06

  const rest = (): void => setActive(selectedIndex)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const from = itemRefs.current.indexOf(event.target as HTMLElement)
    if (from < 0) return
    let next = from
    if (event.key === 'ArrowLeft') next = (from - 1 + count) % count
    else if (event.key === 'ArrowRight') next = (from + 1) % count
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = count - 1
    else return
    event.preventDefault()
    setActive(next)
    itemRefs.current[next]?.focus()
  }

  const face = (item: ThemeGalleryPanel, index: number) => (
    <>
      <span
        className="theme-panel__media"
        style={{ '--shift': `${shiftOf(index)}px`, ...(item.image ? { backgroundImage: `url(${item.image})` } : null) } as CSSProperties}
      />
      <span className="theme-panel__veil" aria-hidden="true" />
    </>
  )

  return (
    <div
      ref={rootRef}
      className="theme-gallery"
      style={{ '--grow': grow, '--media-w': `${mediaSize}px`, height: HEIGHT } as CSSProperties}
      role="radiogroup"
      aria-label="主题"
      onMouseLeave={rest}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) rest()
      }}
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => {
        const radioProps = {
          style: item.image ? undefined : { background: item.color ?? '#000' },
          'data-side': sideOf(index),
          role: 'radio',
          'aria-checked': item.id === selected,
          'aria-label': `主题：${item.label}`,
          tabIndex: index === current ? 0 : -1,
          onMouseEnter: () => setActive(index),
          onFocus: () => setActive(index),
          onClick: () => onSelect(item.id)
        }
        if (item.id !== CUSTOM_ID) {
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[index] = el
              }}
              type="button"
              className="theme-fold theme-panel"
              {...radioProps}
            >
              {face(item, index)}
            </button>
          )
        }
        // 自定义：外面垫一层当 flex 项，里面才是单选钮——移除钮不能嵌在按钮里
        return (
          <div key={item.id} className="theme-fold theme-panel-wrap" data-side={sideOf(index)}>
            <button
              ref={(el) => {
                itemRefs.current[index] = el
              }}
              type="button"
              className="theme-panel"
              {...radioProps}
            >
              {face(item, index)}
            </button>
            <button type="button" className="theme-panel__remove" aria-label="移除自定义背景" onClick={onRemoveCustom}>
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        )
      })}
      {custom ? null : (
        <button type="button" className="theme-gallery__add" onClick={onImport} aria-label="导入自定义背景">
          <Plus className="theme-gallery__plus" size={18} strokeWidth={1.6} aria-hidden="true" />
          <span className="theme-gallery__add-label">导入文件</span>
        </button>
      )}
    </div>
  )
}
