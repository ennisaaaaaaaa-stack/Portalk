import type { CSSProperties, ReactNode } from 'react'

export type GlassCut = 'none' | 'tl' | 'tr' | 'bl' | 'br'

interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  className?: string
  /** 异形切角：浮窗/对话框参考图都带一个斜切角 */
  cut?: GlassCut
  /** 切角尺寸，走 token 或任意 CSS 长度 */
  cutSize?: string
  /** 切角处的液态金属碎片（参考图浮窗左上角那一点铬） */
  metalFleck?: boolean
  style?: CSSProperties
}

/**
 * 透明立体玻璃面：backdrop 折射 + 顶缘高光 + 银边 + 可选异形切角。
 * 透明度全部走 --orbit-*-alpha token，全局一处调。
 */
export function GlassSurface({
  children,
  className = '',
  cut = 'none',
  cutSize = 'var(--orbit-glass-cut, 1.4rem)',
  metalFleck = false,
  style,
  ...restProps
}: GlassSurfaceProps): React.JSX.Element {
  const cutVar = { '--glass-cut-size': cutSize } as CSSProperties
  const classes = [
    'glass-surface',
    cut !== 'none' ? `glass-surface--cut-${cut}` : '',
    metalFleck ? 'glass-surface--fleck' : '',
    className
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes} style={{ ...cutVar, ...style }} {...restProps}>
      {children}
    </div>
  )
}
