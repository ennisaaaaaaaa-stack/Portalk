import { useEffect, useRef, useState, type CSSProperties } from 'react'

/** 头像出图边长（正方形，px）。聊天里最大的一处是顶栏瞳孔（2 倍屏下约 128 设备像素），256 留一倍余量；
 *  确认后统一按它出 PNG，数据源存的就是这一张定尺寸图（2026-12-05 之前是选中的原图 dataURL 原样落账，
 *  用户「点更换头像要能缩放裁剪适应预设尺寸」） */
export const AVATAR_SIZE = 256

const MIN_ZOOM = 1
const MAX_ZOOM = 4

/** 缩放档：zoom = 1 刚好盖满裁剪窗；x / y = 图心相对窗心的位移（CSS px） */
interface View {
  zoom: number
  x: number
  y: number
}

const INIT_VIEW: View = { zoom: 1, x: 0, y: 0 }

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value))

/** 原图里 (sx, sy) 起的一块正方形缩成 out 见方的画布。原图和目标差好几倍时一次 drawImage 会丢细节出锯齿，
 *  按每次不超过一半逐级缩 */
function shrinkSquare(img: HTMLImageElement, sx: number, sy: number, side: number, out: number): HTMLCanvasElement | null {
  let source: CanvasImageSource = img
  let box = [sx, sy, side, side]
  let w = side
  while (w / 2 > out) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w / 2))
    canvas.height = canvas.width
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, box[0], box[1], box[2], box[3], 0, 0, canvas.width, canvas.height)
    source = canvas
    box = [0, 0, canvas.width, canvas.height]
    w = canvas.width
  }
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, box[0], box[1], box[2], box[3], 0, 0, out, out)
  return canvas
}

interface AvatarCropperProps {
  /** 待裁的原图（dataURL） */
  src: string
  /** 放弃：回到个人资料行，不动当前头像 */
  onCancel: () => void
  /** 确认：AVATAR_SIZE 见方的方形头像（PNG dataURL） */
  onConfirm: (dataUrl: string) => void
}

export function AvatarCropper({ src, onCancel, onConfirm }: AvatarCropperProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState(0)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<View>(INIT_VIEW)
  // 交互监听里读写的都是这一份（state 只管画）：滚轮一帧能来好几个事件，挨个走闭包里的旧视图会丢步
  const viewRef = useRef(INIT_VIEW)
  // 滑杆缩放 / 重置的入口（定义在交互 effect 里，那里才有当次的几何量）
  const zoomAtRef = useRef<(zoom: number, px: number, py: number) => void>(() => {})
  const resetRef = useRef<() => void>(() => {})

  const iw = img?.naturalWidth ?? 0
  const ih = img?.naturalHeight ?? 0
  // 刚好盖满裁剪窗的缩放（CSS px / 原图 px）：zoom = 1 时图不留白边
  const cover = stage > 0 && iw > 0 && ih > 0 ? Math.max(stage / iw, stage / ih) : 0

  /** 出图：裁剪窗在原图里对应的那块正方形 → AVATAR_SIZE 见方的 PNG */
  const confirm = (): void => {
    if (!img || !cover) return
    const v = viewRef.current
    const k = cover * v.zoom
    const side = stage / k
    const canvas = shrinkSquare(img, iw / 2 - side / 2 - v.x / k, ih / 2 - side / 2 - v.y / k, side, AVATAR_SIZE)
    onConfirm(canvas ? canvas.toDataURL('image/png') : src)
  }
  // 下面的 effect 只认几何量（几何变了才重挂监听——拖动途中重挂会丢掉按下的状态），回调一律从这里取最新的
  const handlers = useRef({ onCancel, onConfirm, confirm })
  useEffect(() => {
    handlers.current = { onCancel, onConfirm, confirm }
  })

  useEffect(() => {
    setFailed(false)
    if (!src) return
    const el = new Image()
    el.onload = () => {
      // 没有固有尺寸的图（少数 SVG）裁不了，原样用
      if (el.naturalWidth && el.naturalHeight) setImg(el)
      else handlers.current.onConfirm(src)
    }
    el.onerror = () => setFailed(true)
    el.src = src
  }, [src])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    setStage(el.offsetWidth)
    const observer = new ResizeObserver(() => setStage(el.offsetWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!cover) return
    const el = stageRef.current
    if (!el) return
    /** 新视图先夹回「图盖满裁剪窗」（位移最多到图的边贴上窗的边），再落账 */
    const apply = (zoom: number, x: number, y: number): void => {
      const k = cover * zoom
      viewRef.current = {
        zoom,
        x: clamp(x, (stage - iw * k) / 2, (iw * k - stage) / 2),
        y: clamp(y, (stage - ih * k) / 2, (ih * k - stage) / 2)
      }
      setView(viewRef.current)
    }
    /** 缩放到 zoom；窗内 (px, py)（相对窗心）底下那个点缩放前后不动 */
    const zoomAt = (zoom: number, px: number, py: number): void => {
      const v = viewRef.current
      const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
      const ratio = next / v.zoom
      apply(next, px - (px - v.x) * ratio, py - (py - v.y) * ratio)
    }
    zoomAtRef.current = zoomAt
    // 重置 = 缩放和位置一起回到刚选完图的那一档（只把缩放归 1 的话位置还停在拖到头的地方）
    resetRef.current = () => apply(MIN_ZOOM, 0, 0)

    let drag: { px: number; py: number; x: number; y: number } | null = null
    const onDown = (event: PointerEvent): void => {
      event.preventDefault()
      const v = viewRef.current
      drag = { px: event.clientX, py: event.clientY, x: v.x, y: v.y }
      el.setPointerCapture(event.pointerId)
    }
    const onMove = (event: PointerEvent): void => {
      if (!drag) return
      apply(viewRef.current.zoom, drag.x + event.clientX - drag.px, drag.y + event.clientY - drag.py)
    }
    const onUp = (event: PointerEvent): void => {
      drag = null
      if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
    }
    // 滚轮缩放。React 的 onWheel 是被动监听、拦不住默认滚动（浮窗内容区会跟着滚）→ 原生非被动。
    // 每个滚轮事件按比例缩（触控板的小步进也顺）：一档（deltaY = 100）约 ×1.2 / ÷1.2
    const onWheel = (event: WheelEvent): void => {
      if (!event.deltaY) return
      event.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(
        viewRef.current.zoom * Math.exp(-event.deltaY * 0.0018),
        event.clientX - (r.left + r.width / 2),
        event.clientY - (r.top + r.height / 2)
      )
    }
    // Esc = 放弃裁剪，不关设置浮窗（捕获阶段截住，浮窗自己的 Esc 监听收不到）；Enter = 确认（焦点在按钮上时让按钮自己响应）
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        handlers.current.onCancel()
      } else if (event.key === 'Enter' && !(event.target as Element | null)?.closest('button')) {
        event.preventDefault()
        handlers.current.confirm()
      }
    }

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey, true)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [cover, iw, ih, stage])

  const k = cover * view.zoom
  const imgStyle: CSSProperties = {
    width: iw * k,
    height: ih * k,
    transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px))`
  }

  return (
    <div className="settings-crop">
      <div className="settings-crop__stage" ref={stageRef} aria-label="裁剪框：拖动调整头像位置">
        {img && cover ? (
          <>
            {/* 两份同一变换的原图：底下一份压暗露在圆窗外（会被裁掉的部分），上面一份裁进圆窗 = 最终头像 */}
            <img className="settings-crop__img is-under" src={src} style={imgStyle} alt="" draggable={false} />
            <span className="settings-crop__window">
              <img className="settings-crop__img" src={src} style={imgStyle} alt="头像裁剪预览" draggable={false} />
            </span>
          </>
        ) : (
          <span className="settings-crop__loading">{failed ? '这张图读不出来，换一张试试' : '正在读取图片…'}</span>
        )}
        <span className="settings-crop__ring" aria-hidden="true" />
      </div>
      <div className="settings-crop__side">
        <span className="settings-crop__title">调整头像</span>
        <span className="settings-crop__hint">拖动图片选位置 · 滚轮或滑杆缩放</span>
        <label className="settings-crop__zoom">
          <input
            className="settings-slider"
            type="range"
            min={MIN_ZOOM * 100}
            max={MAX_ZOOM * 100}
            step={1}
            value={Math.round(view.zoom * 100)}
            onChange={(event) => zoomAtRef.current(Number(event.target.value) / 100, 0, 0)}
            aria-label="缩放"
          />
          <span className="settings-crop__pct">{Math.round(view.zoom * 100)}%</span>
        </label>
        <span className="settings-crop__hint">圆形里就是最终头像 · 按 {AVATAR_SIZE} × {AVATAR_SIZE} 出图</span>
      </div>
      <div className="settings-crop__actions">
        <button type="button" className="settings-restore-btn" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="settings-restore-btn" onClick={() => resetRef.current()}>
          重置
        </button>
        <button type="button" className="settings-profile__btn" onClick={confirm}>
          确认
        </button>
      </div>
    </div>
  )
}
