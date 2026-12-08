import {
  Forward,
  Merge,
  Save,
  Star,
  Trash2,
  X,
  ArrowLeft
} from 'lucide-react'
import { GlassSurface } from '../primitives/GlassSurface'

interface MultiSelectBarProps {
  count: number
  onExit: () => void
  onForwardEach: () => void
  onForwardMerge: () => void
  onFavorite: () => void
  onSave: () => void
  onDelete: () => void
}

/** 多选模式：整体替换输入区。五操作 N=0 全灰；删除为危险色 */
export function MultiSelectBar({
  count,
  onExit,
  onForwardEach,
  onForwardMerge,
  onFavorite,
  onSave,
  onDelete
}: MultiSelectBarProps): React.JSX.Element {
  return (
    /* 玻璃坞原语（glass-surface--open）：材质/银缘与输入框一致，边缘光场见 app.css */
    <GlassSurface className="multiselect-bar glass-surface--open">
      <button
        type="button"
        className="multiselect-bar__back"
        aria-label="退出多选"
        onClick={onExit}
      >
        <ArrowLeft size={16} />
      </button>
      <span className="multiselect-bar__count">已选 {count} 条</span>
      <div className="multiselect-bar__actions">
        <button type="button" disabled={count === 0} onClick={onForwardEach}>
          <Forward size={14} aria-hidden="true" />
          逐条转发
        </button>
        <button type="button" disabled={count === 0} onClick={onForwardMerge}>
          <Merge size={14} aria-hidden="true" />
          合并转发
        </button>
        <button type="button" disabled={count === 0} onClick={onFavorite}>
          <Star size={14} aria-hidden="true" />
          收藏
        </button>
        <button type="button" disabled={count === 0} onClick={onSave}>
          <Save size={14} aria-hidden="true" />
          保存
        </button>
        <button
          type="button"
          className="is-danger"
          disabled={count === 0}
          onClick={onDelete}
        >
          <Trash2 size={14} aria-hidden="true" />
          删除
        </button>
      </div>
      <button
        type="button"
        className="multiselect-bar__cancel"
        aria-label="取消"
        onClick={onExit}
      >
        <X size={15} />
      </button>
    </GlassSurface>
  )
}
