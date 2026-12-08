import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  children: ReactNode
  active?: boolean
}

export function IconButton({
  label,
  children,
  active = false,
  className = '',
  ...props
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      className={`icon-button ${active ? 'is-active' : ''} ${className}`}
      type="button"
      aria-label={label}
      aria-pressed={active}
      {...props}
    >
      {children}
      {/* hover 文字签（原先是 ::before + content: attr(aria-label)）：换成真实元素，浮层玻璃（RefractionOverlay）才能往里塞
          折射画布（2026-12-03 用户「hover 类的表单做成和人类气泡完全统一的玻璃效果」）；定位 / 显隐的 CSS 原样迁到 .icon-button__tip */}
      {label ? (
        <span className="icon-button__tip" aria-hidden="true">
          {label}
        </span>
      ) : null}
    </button>
  )
}

