import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

export interface AnchoredMenuProps {
  /** 锚点（触发钮）：菜单贴在它下方；下方放不下翻到上方 */
  anchorRef: RefObject<HTMLElement | null>
  /** 无障碍名称（说明这份菜单是干什么的） */
  label: string
  onClose: () => void
  /** 列表项：<li><button role="menuitemradio" …>…</button></li> */
  children: ReactNode
}

interface MenuBox {
  left: number
  top: number
  minWidth: number
}

/** 钮还看得见吗：中心 + 四角各点一下，有一处命中它就算看得见（露出一角也算；被祖先的 overflow 裁掉 / 滚出视口就不算）。
 *  elementsFromPoint 会把压在它上面的东西一并列出来，所以菜单自己的遮罩盖着不影响 */
function isSeen(element: HTMLElement): boolean {
  const r = element.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return false
  const x1 = r.left + 0.5
  const x2 = r.right - 0.5
  const y1 = r.top + 0.5
  const y2 = r.bottom - 0.5
  const points: [number, number][] = [
    [r.left + r.width / 2, r.top + r.height / 2],
    [x1, y1],
    [x2, y1],
    [x1, y2],
    [x2, y2]
  ]
  return points.some(([x, y]) => document.elementsFromPoint(x, y).includes(element))
}

/**
 * 贴锚点的下拉（2026-12-06 九十三轮）：挂在 body 上——编排浮层和折射玻璃容器都是 overflow 裁切的，
 * 菜单留在里头会被切掉。全屏透明遮罩接「点外面 = 关」；菜单本体固定定位在锚点下方（放不下翻到上方）、不出视口。
 * 打开期间每帧盯着锚点：锚点挪了（外层滚动 / 上一行换行变了高度——浮层里的内容每拍都在重排，没滚动的重排不发事件）
 * 菜单贴着挪；钮被滚出 / 裁出可视区、一点都看不见了才关。（之前是「外层一动就关」，菜单开着开着自己没了——同轮 QA 看到）
 * 键盘：打开时焦点落在勾选项（没有勾选 = 第一项），↑ ↓ Home End 在项间走，Esc 关并把焦点还给锚点。
 */
export function AnchoredMenu({ anchorRef, label, onClose, children }: AnchoredMenuProps): React.JSX.Element {
  const listRef = useRef<HTMLUListElement>(null)
  const [box, setBox] = useState<MenuBox | null>(null)
  // onClose 走 ref：调用方多半传内联箭头函数，放进依赖会让 effect 每次重渲染都重跑（焦点在锚点和菜单项之间来回跳）
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    const list = listRef.current
    if (!anchor || !list) return undefined
    const close = (): void => onCloseRef.current()
    // 钮所在的对话框（编排浮层的面板）：钮没了的时候（在干活的 subagent 交付完，底模钮变回标签——菜单跟着关）
    // 焦点有地方落，不至于掉到 body 上
    const dialog = anchor.closest<HTMLElement>('[role="dialog"]')
    // 上一次贴的时候锚点在哪（每帧比一下，变了才重贴）
    let last = ''
    let frame = 0
    const place = (): void => {
      const a = anchor.getBoundingClientRect()
      last = `${a.left},${a.top},${a.width},${a.bottom}`
      const m = 8
      const height = list.offsetHeight
      const width = list.offsetWidth
      const below = a.bottom + m
      const top = below + height > window.innerHeight - m && a.top - m - height >= m ? a.top - m - height : below
      setBox({ left: Math.min(Math.max(m, a.left), window.innerWidth - m - width), top, minWidth: Math.min(a.width, window.innerWidth - 2 * m) })
    }
    place()
    const track = (): void => {
      const a = anchor.getBoundingClientRect()
      // 钮完全看不见了（滚出 / 被裁掉）= 用户已经够不着它，菜单关；露着一角就还贴着它
      if (!isSeen(anchor)) {
        close()
        return
      }
      if (`${a.left},${a.top},${a.width},${a.bottom}` !== last) place()
      frame = requestAnimationFrame(track)
    }
    // 第一帧先排着：在别人家的 layout effect 里同步关菜单不干净
    frame = requestAnimationFrame(track)
    window.addEventListener('resize', track)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', track)
      // 焦点还给锚点：菜单正握着焦点的时候。锚点还在版面上、还看得见就还给它（用户把锚点滚出去了就别把版面又拽回来）；
      // 钮已经没了就落到它所在的对话框上
      if (list.contains(document.activeElement)) {
        if (anchor.isConnected && isSeen(anchor)) anchor.focus()
        else if (dialog?.isConnected) dialog.focus()
      }
    }
  }, [anchorRef])

  // 焦点落到勾选项（没有勾选 = 第一项）：要等定位那一帧过完——菜单还 visibility:hidden 的时候聚不了焦
  // （之前焦点一直留在锚点上，↑ ↓ / Esc 都没人接：同轮 QA 看到）
  const placed = box !== null
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || !placed) return
    const items = list.querySelectorAll<HTMLElement>('button[role^="menuitem"]')
    const active = [...items].find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0]
    active?.focus()
  }, [placed])

  const onKeyDown = (event: React.KeyboardEvent<HTMLUListElement>): void => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button[role^="menuitem"]'))
    if (items.length === 0) return
    const index = items.findIndex((item) => item === document.activeElement)
    let next = -1
    if (event.key === 'ArrowDown') next = (index + 1) % items.length
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else if (event.key === 'Escape' || event.key === 'Tab') {
      // 只关菜单，别把外层浮层一起关了
      event.stopPropagation()
      onClose()
      return
    }
    if (next < 0) return
    event.preventDefault()
    items[next]?.focus()
  }

  // 真的挂到 body 上：留在原处（玻璃条 / 浮层里）会被祖先的 overflow 裁切，z-index 也被它们的层叠上下文关住——
  // 壳钮的菜单留在条里时整份压在浮层的遮罩底下，点菜单项点到的是遮罩（九十三轮 QA 的命中测试抓到）
  return createPortal(
    <>
      <div className="anchored-menu__veil" onClick={onClose} />
      <ul
        ref={listRef}
        className="anchored-menu"
        role="menu"
        aria-label={label}
        style={box ? { left: box.left, top: box.top, minWidth: box.minWidth } : { visibility: 'hidden' }}
        onKeyDown={onKeyDown}
      >
        {children}
      </ul>
    </>,
    document.body
  )
}
