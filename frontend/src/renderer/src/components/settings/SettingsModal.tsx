import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bell,
  Database,
  FileUp,
  Info,
  Keyboard,
  Palette,
  Settings as SettingsGear,
  SlidersHorizontal,
  UserRound,
  X
} from 'lucide-react'
import bgSunkenStar from '../../assets/backgrounds/portalk-bg-sunken-star-waters.png'
import bgMoonTide from '../../assets/backgrounds/portalk-bg-falling-moon-tide.png'
import bgStarfallCloudRipples from '../../assets/backgrounds/portalk-bg-starfall-cloud-ripples.png'
import {
  setGlassGrade,
  getGlassGrade,
  resetGlassGrade,
  baselineAccentHue,
  setParticleGrade,
  getParticleGrade,
  resetParticleGrade
} from '../../design-system/accentHue'
import { backdropChanged, resolveBackdrop, resolveCopyForLum } from '../../design-system/backdropLum'
import { sceneOf } from '../../design-system/backdropScene'
import { SheetRefraction } from '../primitives/RefractionGlass'
import { ThemeGallery } from './ThemeGallery'
import { AvatarCropper } from './AvatarCropper'

/** 背景 token 的值是不是导入的自定义图（blob URL；旧版是 dataURL，一并认）；是就把 url() 里的地址取出来 */
const customBackgroundUrl = (token: string): string => (/^url\((?:data|blob):/.test(token) ? token.slice(4, -1) : '')

/** 本会话导入过的自定义底图（blob URL）。放组件外：设置浮窗一关就卸载——换过预设再进来时生效的不是自定义图，
 *  回读 token 救不回它，画廊右边那块就空了（2026-12-04 八十二轮来回切实测）。移除时清空 */
let importedBackground = ''

interface SettingsModalProps {
  /** 当前用户头像（个人资料页预览与换头像） */
  avatarSrc: string
  onCancel: () => void
  /** 头像确认（dataURL）→ 数据源落账 → 快照回填 */
  onAvatarChange: (dataUrl: string) => void
}

type SectionId =
  | 'general'
  | 'notifications'
  | 'appearance'
  | 'shortcuts'
  | 'profile'
  | 'storage'
  | 'config'
  | 'about'

const SECTIONS: { id: SectionId; label: string; icon: typeof Bell }[] = [
  { id: 'general', label: '通用', icon: SlidersHorizontal },
  { id: 'notifications', label: '通知', icon: Bell },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard },
  { id: 'profile', label: '个人资料', icon: UserRound },
  { id: 'storage', label: '存储与数据管理', icon: Database },
  { id: 'config', label: '配置与导入', icon: FileUp },
  { id: 'about', label: '关于 Portalk', icon: Info }
]

/** 预设主题 = 外观页「主题」手风琴画廊（ThemeGallery）左边这一部分，数组顺序 = 画廊从左到右；第一格 = 出厂默认
 *  （2026-12-04 用户「这个模式放到预设模式的第一位，默认就是它」）。label 只给读屏（aria-label），面板上不显示文字 */
const THEME_PRESETS: { id: string; label: string; src?: string; /** 场景主题的纯色色板（画廊里没有缩略图时的底色） */ swatch?: string; dim?: number; alpha?: number; particleSat?: number; /** 配色方案钉档：'dark' = 无视背景实测亮度，全局样式保持暗色形态（字色/玻璃/暗井全链路） */ scheme?: 'dark'; /** 玻璃色调饱和度上限（解算器读 --orbit-glass-tint-sat-cap）：粉底的钴蓝玻璃会变深洋红，限一下 */ tintSatCap?: number; /** 透镜强度系数出厂档（--orbit-glass-lens，0.5 ~ 1）：越小玻璃越浅 */ lens?: number; /** 玻璃色调覆盖 [色相°, 饱和度]：不指定按背景主色 */ tint?: [number, number]; /** 染色玻璃（--orbit-glass-stain-a/b/k，RefractionGlass shader 内 source-over）：嫩色底图 × 白字的面板取色——乘法加深改不了色相 */ stain?: { a: string; b: string; k: number } }[] = [
  /* 夜幕流星（2026-12-04 用户「要不试试做一个完全黑底 然后玻璃底下有流星一样粒子效果的动态背景？就是简单干净的那种，
     来替代这个灰云的默认」）：动态场景，不带图——src 是场景键（design-system/backdropScene），背景由 MeteorBackdrop 逐帧画、
     折射玻璃拿它的画布当纹理。顶替了这一格原先的灰天底图（用户：「我担心可能是背景本身就显脏 也不适合做比较磨人简单的现代化预设」）；
     出厂默认也是它（tokens.css），所以排在第一格；画廊里它没有缩略图 = 纯黑面板（用户「这个很好看的黑底动态主题就用纯黑
     来表达吧」） */
  { id: 'meteor-night', label: '夜幕流星', src: 'scene:meteors', swatch: '#000', dim: 0, alpha: 1, particleSat: 1 },
  /* 晨光水纹（2026-12-04 用户「还想做一个偏白底极简风格的动态默认预设放在预设的第二个，我觉得也是你可以自己发挥，可以用水波纹
     和弥散光这种元素；然后要体现玻璃组件的质感就行。整体视觉友好，看着舒适就ok」）：第二格。动态场景，背景由 RippleBackdrop
     用 WebGL 逐帧画（偏白的底 + 弥散色光 + 细水纹线 + 偶尔一圈涟漪）；画廊里是近白的纯色面板 */
  // lens 0.8（「较深」）= 蓝玻璃体色的出厂档：玻璃深浅往上调到实心、往下调到下限（口径见 backdropLum.blueGlassKnobs）
  { id: 'daylight-ripples', label: '晨光水纹', src: 'scene:ripples', swatch: '#f1f3f6', dim: 0, alpha: 1, particleSat: 1, lens: 0.8 },
  { id: 'sunken-star', label: '沉星水域', src: bgSunkenStar, dim: 0, alpha: 1, particleSat: 1.5 },
  { id: 'moon-tide', label: '坠月潮线', src: bgMoonTide, dim: 0, alpha: 0.96, particleSat: 1.5 },
  /* 星坠云漪：2026-11-30 用户用 gpt-image 生成的「天空即海面」（银灰弥散 + 细碎波光 + 带环星球），
     选中 A-2 裁成 1586×992。实测亮度 0.497（卡在亮/暗分界 0.5 下面一点）：不钉暗时按暗色形态走、白字落在中灰底上
     发虚（对话头名字 / To Do / 编队名单都看不清）→ 钉暗 + alpha 0.8 整幅压暗（同星落冰河的做法，0.85 / 0.72 两档实拍差别不大） */
  { id: 'starfall-cloud-ripples', label: '星坠云漪', src: bgStarfallCloudRipples, dim: 0, alpha: 0.8, particleSat: 1, scheme: 'dark' },
  /* 星染粉汐（2026-11-30 gpt-image 生成，粉墨 × 长春花蓝半色调）已于 2026-12-02 撤掉：亮底 × 白字在这张图上
     怎么调都不成立（乘暗 = 灰紫、墨字泛白、染色 = 芭比粉），用户改走商务风干净底。底图文件仍在 assets 里没删；
     为它做的染色玻璃机制（stain → shader）保留，别的主题不用就不生效 */
]

/** 玻璃深浅四档预设（--orbit-glass-lens 透镜系数，只重解算不重采样）。在钉暗 × 亮背景的钴蓝玻璃形态、晨光水纹的蓝玻璃下有视觉差别 */
const LENS_PRESETS = [
  { label: '深', value: 1 },
  { label: '较深', value: 0.8 },
  { label: '浅', value: 0.65 },
  { label: '更浅', value: 0.5 },
  { label: '最浅', value: 0.4 }
]

/** 组件透明度五档预设（--orbit-glass-master 主闸） */
const GLASS_PRESETS = [
  { label: '100', value: 1 },
  { label: '90', value: 0.9 },
  { label: '80', value: 0.8 },
  { label: '70', value: 0.7 },
  { label: '60', value: 0.6 }
]

function readTokenNumber(name: string, fallback: number): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const parsed = Number.parseFloat(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

/** 读 "r g b" 三元组 token（失败返回 null） */
function readTriplet(name: string): [number, number, number] | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const parts = raw.split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null
  return [parts[0], parts[1], parts[2]]
}

/** 字色明度档位还原：copy = white × (1-p) → 反解 p（0..100，白=0 黑=100） */
function readCopyLevel(): number {
  const copy = readTriplet('--orbit-copy-base')
  const white = readTriplet('--orbit-white')
  if (!copy || !white) return 0
  const sum = (t: [number, number, number]) => t[0] + t[1] + t[2]
  const ratio = sum(copy) / (sum(white) || 1)
  return Math.round(Math.min(1, Math.max(0, 1 - ratio)) * 100)
}

/** 占位开关：本地状态即可拨动（常规设置占位，接真设置项时换成受控） */
function PlaceholderSwitch({ defaultOn = false }: { defaultOn?: boolean }): React.JSX.Element {
  const [on, setOn] = useState(defaultOn)
  return (
    <button
      type="button"
      className={`settings-switch${on ? ' is-on' : ''}`}
      role="switch"
      aria-checked={on}
      onClick={() => setOn((v) => !v)}
    >
      <span className="settings-switch__thumb" />
    </button>
  )
}

function SectionRow({ label, hint, defaultOn = false }: { label: string; hint?: string; defaultOn?: boolean }): React.JSX.Element {
  return (
    <div className="setting-row">
      <div className="setting-row__text">
        <span className="setting-row__label">{label}</span>
        {hint ? <span className="setting-row__hint">{hint}</span> : null}
      </div>
      <PlaceholderSwitch defaultOn={defaultOn} />
    </div>
  )
}

export function SettingsModal({
  avatarSrc,
  onCancel,
  onAvatarChange
}: SettingsModalProps): React.JSX.Element {
  const [section, setSection] = useState<SectionId>('general')
  const [avatarPreview, setAvatarPreview] = useState(avatarSrc)
  // 待裁的原图（dataURL）：选图后先进裁剪，确认了才落账
  const [cropSrc, setCropSrc] = useState('')
  const [glass, setGlass] = useState(() => readTokenNumber('--orbit-glass-master', 0.65))
  const [lens, setLens] = useState(() => readTokenNumber('--orbit-glass-lens', 1))
  const [bgSelected, setBgSelected] = useState(() => {
    const cur = getComputedStyle(document.documentElement)
      .getPropertyValue('--orbit-background-image')
      .trim()
    const hit = THEME_PRESETS.find((p) => p.src && cur.includes(p.src.split('/').pop() ?? ''))
    return hit?.id ?? '' // '' = 自定义导入图（或异常态），预设格全部不亮
  })
  // 玻璃链三旋钮（色调=绝对色相 / 饱和 / 明暗，均相对出厂基线）+ 字色/字号，会话内运行时 token
  const [hue, setHue] = useState(() => Math.round(getGlassGrade().hue))
  const [sat, setSat] = useState(() => Math.round(getGlassGrade().sat * 100))
  const [light, setLight] = useState(() => Math.round(getGlassGrade().light * 100))
  // 粒子链色相偏移 + 饱和（低饱和 = 金属灰白质感）
  const [particleHue, setParticleHueState] = useState(() => getParticleGrade().hueDelta)
  const [particleSat, setParticleSatState] = useState(() => Math.round(getParticleGrade().sat * 100))
  const [copyLevel, setCopyLevel] = useState(readCopyLevel)
  const [fontScale, setFontScale] = useState(() => readTokenNumber('--orbit-font-scale', 1))
  // 自定义背景（blob URL，会话内有效）：有图 = 「主题」画廊最右的一块。导入后换预设也留着，只能用那块角上的移除钮清。
  // 导入 / 移除 / 换图都要经 bgCustomRef 管 blob URL 的回收
  const [bgPreview, setBgPreview] = useState('')
  const bgCustomRef = useRef('')
  const fileRef = useRef<HTMLInputElement>(null)
  const bgFileRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  // 弹窗位置：null = 居中（CSS 兜底），拖拽后 = px 坐标
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)
  // 本次按压是否真的拖动过 → 松手在弹窗外时压掉遮罩的 click-to-close
  const dragMovedRef = useRef(false)
  const suppressCloseRef = useRef(false)

  // 首帧后把居中兜底换算成 px 坐标（拖拽起点无缝衔接）
  useEffect(() => {
    if (pos) return
    const el = dialogRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({ x: r.x, y: r.y })
  }, [pos])

  // 拖拽：按住 header 拖动（关闭钮不触发）；位置夹在视口内（顶栏可进——遮罩已声明 no-drag）
  const onHeaderMouseDown = (event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest('button')) return
    event.preventDefault() // 不让按住 header 起选区/原生拖拽
    const r = dialogRef.current?.getBoundingClientRect()
    if (!r) return
    dragRef.current = { dx: event.clientX - r.x, dy: event.clientY - r.y }
    dragMovedRef.current = false
    const move = (ev: MouseEvent) => {
      if (!dragRef.current || !dialogRef.current) return
      dragMovedRef.current = true
      const w = dialogRef.current.offsetWidth
      const h = dialogRef.current.offsetHeight
      setPos({
        x: Math.max(0, Math.min(innerWidth - w, ev.clientX - dragRef.current.dx)),
        y: Math.max(0, Math.min(innerHeight - h, ev.clientY - dragRef.current.dy))
      })
    }
    const up = () => {
      dragRef.current = null
      if (dragMovedRef.current) {
        // click 在 mouseup 后同步派发，宏任务延时保证压掉的是这一次遮罩点击
        suppressCloseRef.current = true
        setTimeout(() => { suppressCloseRef.current = false }, 0)
      }
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  // Esc 关闭
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  // 进外观页时回读当前 token 状态（背景选中态 / 玻璃三旋钮 / 字色 / 字号——本会话内可能被调过）
  useEffect(() => {
    if (section !== 'appearance') return
    const cur = getComputedStyle(document.documentElement)
      .getPropertyValue('--orbit-background-image')
      .trim()
    const hit = THEME_PRESETS.find((preset) => preset.src && cur.includes(preset.src.split('/').pop() ?? ''))
    // 生效中的是自定义图：画廊右边那块把它显示出来（关过设置浮窗再进来也不丢）
    const customUrl = customBackgroundUrl(cur)
    setBgSelected(hit?.id ?? (customUrl ? 'custom' : ''))
    if (customUrl) {
      bgCustomRef.current = customUrl
      setBgPreview(customUrl)
    } else if (importedBackground) {
      // 生效的是预设，但本会话导入过：格子里还留着它，点一下切回去
      bgCustomRef.current = importedBackground
      setBgPreview(importedBackground)
    }
    const grade = getGlassGrade()
    setHue(Math.round(grade.hue))
    setSat(Math.round(grade.sat * 100))
    setLight(Math.round(grade.light * 100))
    const pg = getParticleGrade()
    setParticleHueState(pg.hueDelta)
    setParticleSatState(Math.round(pg.sat * 100))
    setCopyLevel(readCopyLevel())
    setFontScale(readTokenNumber('--orbit-font-scale', 1))
  }, [section, bgSelected])

  const applyBackground = (id: string, src: string, dim?: number, alpha?: number, particleSat?: number, scheme?: 'dark', tintSatCap?: number, lensValue?: number, tint?: [number, number], stain?: { a: string; b: string; k: number }) => {
    document.documentElement.style.setProperty('--orbit-background-image', `url(${src})`)
    // 配色方案钉档：先写/摘 pin 再触发采样（采样器按 pin 决定写暗档有效亮度还是实测值）
    if (scheme === 'dark') {
      document.documentElement.style.setProperty('--orbit-backdrop-scheme', 'dark')
    } else {
      document.documentElement.style.removeProperty('--orbit-backdrop-scheme')
    }
    // 亮色主题自带压暗校准：dim = 边缘径向压暗（暗角），alpha = 全幅均匀压暗
    // （径向照顾不到屏幕中央的亮区——白字在亮冰面上会失去对比，双杠杆互补）
    // 玻璃色调饱和度上限：先写 / 摘再触发采样（采样器按它算 glass-tint）
    if (tintSatCap !== undefined) document.documentElement.style.setProperty('--orbit-glass-tint-sat-cap', String(tintSatCap))
    else document.documentElement.style.removeProperty('--orbit-glass-tint-sat-cap')
    // 玻璃色调覆盖：主题给了就写，没给就摘（解算器按背景主色）
    if (tint) document.documentElement.style.setProperty('--orbit-glass-tint-override', `${tint[0]} ${tint[1]}`)
    else document.documentElement.style.removeProperty('--orbit-glass-tint-override')
    // 透镜强度系数同理（主题没给就回 1）
    document.documentElement.style.setProperty('--orbit-glass-lens', String(lensValue ?? 1))
    setLens(lensValue ?? 1)
    // 染色玻璃：主题给了就写 a / b / k，没给就摘（shader 读 token，k 回 tokens.css 的 0 = 关）
    if (stain) {
      document.documentElement.style.setProperty('--orbit-glass-stain-a', stain.a)
      document.documentElement.style.setProperty('--orbit-glass-stain-b', stain.b)
      document.documentElement.style.setProperty('--orbit-glass-stain-k', String(stain.k))
    } else {
      document.documentElement.style.removeProperty('--orbit-glass-stain-a')
      document.documentElement.style.removeProperty('--orbit-glass-stain-b')
      document.documentElement.style.removeProperty('--orbit-glass-stain-k')
    }
    if (dim !== undefined) document.documentElement.style.setProperty('--orbit-background-dim', String(dim))
    if (alpha !== undefined) document.documentElement.style.setProperty('--orbit-background-alpha', String(alpha))
    // 粒子饱和随预设出厂档（2026-11-15 用户定案：沉星/坠月默认拉满 1.5；冰河保持原彩 1）
    setParticleGrade(getParticleGrade().hueDelta, particleSat ?? 1)
    backdropChanged(src)
    setBgSelected(id)
  }

  // 自定义背景导入（画廊右边那块的加号）：文件转 blob URL 直写背景 token（会话内生效），同时留在画廊里——换预设也不丢，
  // 点它再切回来。不能用 FileReader 的 dataURL：Chromium 给 CSS 属性值的字符串封顶约 1MB，推荐尺寸的底图（dataURL 4MB+）
  // 整条声明被悄悄丢掉、背景纹丝不动（2026-12-04 实测——原先的「导入图片…」就是这么失效的）
  const pickBackground = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // 同一个文件连选两次也触发 change
    if (!file) return
    const url = URL.createObjectURL(file)
    document.documentElement.style.setProperty('--orbit-background-image', `url(${url})`)
    backdropChanged(url)
    setBgSelected('custom')
    setBgPreview(url)
    if (bgCustomRef.current) URL.revokeObjectURL(bgCustomRef.current)
    bgCustomRef.current = url
    importedBackground = url
  }

  // 点画廊里的自定义块：切回导入的图（换过预设之后）
  const applyCustomBackground = (): void => {
    if (!bgPreview) return
    document.documentElement.style.setProperty('--orbit-background-image', `url(${bgPreview})`)
    backdropChanged(bgPreview)
    setBgSelected('custom')
  }

  // 移除自定义背景：正用它的话先回到出厂默认那一格，再回收 blob（顺序不能反——背景还指着它）
  const removeCustomBackground = (): void => {
    const url = bgCustomRef.current
    bgCustomRef.current = ''
    importedBackground = ''
    setBgPreview('')
    if (bgSelected === 'custom') {
      const fallback = THEME_PRESETS[0]
      if (fallback.src) {
        applyBackground(fallback.id, fallback.src, fallback.dim, fallback.alpha, fallback.particleSat, fallback.scheme, fallback.tintSatCap, fallback.lens, fallback.tint, fallback.stain)
      }
    }
    if (url) URL.revokeObjectURL(url)
  }

  // 玻璃链三旋钮：任一动 = 三参数组合变换（永远从出厂基线计算，无叠加污染）
  const applyGlassKnob = (next: { hue?: number; sat?: number; light?: number }) => {
    const hueV = next.hue ?? hue
    const satV = next.sat ?? sat / 100
    const lightV = next.light ?? light / 100
    setGlassGrade(hueV, satV, lightV)
    setHue(hueV)
    setSat(Math.round(satV * 100))
    setLight(Math.round(lightV * 100))
  }

  // 玻璃效果恢复出厂：色调/饱和/明暗回基线 + 透明度回 0.65 校准档
  const restoreGlass = () => {
    resetGlassGrade()
    applyGlass(0.65)
    setHue(baselineAccentHue())
    setSat(100)
    setLight(100)
  }

  // 粒子链双旋钮：色相偏移 + 饱和（组合变换，从出厂基线计算）
  const applyParticleKnob = (next: { hueDelta?: number; sat?: number }) => {
    const hueV = next.hueDelta ?? particleHue
    const satV = next.sat ?? particleSat / 100
    setParticleGrade(hueV, satV)
    setParticleHueState(hueV)
    setParticleSatState(Math.round(satV * 100))
  }

  // 字体颜色：白 → 黑，按档位缩放 white 三元组（保留原有色偏），写 --orbit-copy-base；
  // 实际消费 token --orbit-copy 由解算器按背景亮度混合（亮纱自动转墨字）
  const applyCopy = (level: number) => {
    const white = readTriplet('--orbit-white')
    const k = 1 - level / 100
    const triplet = white
      ? white.map((c) => Math.round(c * k)).join(' ')
      : `${Math.round(241 * k)} ${Math.round(247 * k)} ${Math.round(255 * k)}`
    document.documentElement.style.setProperty('--orbit-copy-base', triplet)
    resolveCopyForLum(Number(getComputedStyle(document.documentElement).getPropertyValue('--orbit-backdrop-lum')) || 0.15)
    setCopyLevel(level)
  }

  // 字体大小：全局字号旋钮（五档字号 token 已 calc 化，一处缩放全局随动）
  const applyFontScale = (value: number) => {
    document.documentElement.style.setProperty('--orbit-font-scale', String(value))
    setFontScale(value)
  }

  // 透明度：主闸 token 之外，晨光水纹的蓝玻璃（体色覆盖率 / 透光增强）由解算器按它算——只重解算，采样走缓存
  const applyGlass = (value: number) => {
    document.documentElement.style.setProperty('--orbit-glass-master', String(value))
    setGlass(value)
    resolveBackdrop()
  }

  // 玻璃深浅：改透镜系数后只重解算（采样结果走缓存，不重新取图）
  const applyLens = (value: number) => {
    document.documentElement.style.setProperty('--orbit-glass-lens', String(value))
    setLens(value)
    resolveBackdrop()
  }

  // 选图后不直接落账：交给 AvatarCropper 缩放 / 裁剪，确认时出一张 AVATAR_SIZE 见方的头像再 onAvatarChange
  const pickAvatar = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setCropSrc(String(reader.result))
    reader.readAsDataURL(file)
    event.target.value = ''
  }

  const sectionLabel = SECTIONS.find((item) => item.id === section)?.label ?? ''

  return createPortal(
    <div
      className="settings-overlay"
      onClick={() => { if (!suppressCloseRef.current) onCancel() }}
    >
      <div
        ref={dialogRef}
        className="settings-dialog"
        role="dialog"
        aria-label="设置"
        style={pos ? { left: pos.x, top: pos.y } : undefined}
        onClick={(event) => event.stopPropagation()}
      >
      {/* 玻璃 = Agent 对话气泡同款视觉：墨罩面纱(glass-alpha×0.55) + 纯 blur 背板
          （不带 url() 引用——那会让 backdrop-filter 整条静默失效）+ accent 边缘光场 */}
      <div className="settings-glass">
        {/* 晨光水纹下的一块蓝玻璃折射画布（体色在 shader 里乘出来，和 Agent 泡同一份材质，2026-12-05）；别的主题不挂 */}
        <SheetRefraction className="sheet-refraction" radius={18} />
        <div className="settings-dialog__inner">
        <header className="settings-dialog__header" onMouseDown={onHeaderMouseDown}>
          <span className="settings-dialog__title">
            <SettingsGear size={15} aria-hidden="true" />
            设置
          </span>
          <button type="button" aria-label="关闭" onClick={onCancel}>
            <X size={15} />
          </button>
        </header>

        <div className="settings-dialog__body">
          <nav className="settings-dialog__sidebar" aria-label="设置分区">
            {SECTIONS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav-item${section === item.id ? ' is-active' : ''}`}
                  onClick={() => setSection(item.id)}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>

          <div className="settings-dialog__content">
            <h3 className="settings-section-title">{sectionLabel}</h3>

            {section === 'general' ? (
              <div className="settings-section">
                <SectionRow label="启动时打开上次会话" hint="关闭则总是进入对话列表首屏" />
                <SectionRow label="回车直接发送" hint="关闭后 Enter 换行、Ctrl+Enter 发送" defaultOn />
                <SectionRow label="显示思考过程" hint="折叠态仍保留思维链入口" defaultOn />
                <SectionRow label="桌面通知" hint="Agent 消息在系统通知中心提醒" />
              </div>
            ) : null}

            {section === 'notifications' ? (
              <div className="settings-section">
                <SectionRow label="消息通知" hint="新消息的声音与横幅提醒" defaultOn />
                <SectionRow label="审批提醒" hint="Guardian 工具审批单独提醒" defaultOn />
                <SectionRow label="勿扰模式" hint="静默所有提醒，历史仍会记录" />
              </div>
            ) : null}

            {section === 'appearance' ? (
              <div className="settings-section">
                <h4 className="settings-block-title">主题</h4>
                <ThemeGallery
                  panels={THEME_PRESETS.map((preset) => ({
                    id: preset.id,
                    label: preset.label,
                    // 场景主题没有缩略图 → 纯色面板（swatch）
                    image: sceneOf(preset.src ?? '') ? undefined : preset.src,
                    color: preset.swatch
                  }))}
                  selected={bgSelected}
                  onSelect={(id) => {
                    if (id === 'custom') {
                      applyCustomBackground()
                      return
                    }
                    const preset = THEME_PRESETS.find((item) => item.id === id)
                    if (preset?.src) {
                      applyBackground(preset.id, preset.src, preset.dim, preset.alpha, preset.particleSat, preset.scheme, preset.tintSatCap, preset.lens, preset.tint, preset.stain)
                    }
                  }}
                  custom={bgPreview || null}
                  onImport={() => bgFileRef.current?.click()}
                  onRemoveCustom={removeCustomBackground}
                />
                <input ref={bgFileRef} type="file" accept="image/*" onChange={pickBackground} hidden />
                <p className="settings-note">
                  建议横版 ≥ 2560×1600（与显示分辨率相近），过小会拉伸模糊；支持 PNG / JPG / WebP，以封面方式铺满窗口
                </p>

                <div className="settings-group-head">
                  <h4 className="settings-block-title">玻璃效果</h4>
                  <button type="button" className="settings-restore-btn" onClick={restoreGlass} aria-label="玻璃效果恢复默认">
                    恢复默认
                  </button>
                </div>

                <h4 className="settings-block-title">色调</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--hue"
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    value={hue}
                    aria-label="玻璃色调色相"
                    onChange={(event) => applyGlassKnob({ hue: Number(event.target.value) })}
                  />
                  <span className="settings-band-value">
                    {Math.abs(hue - baselineAccentHue()) <= 2 ? '默认' : `${hue}°`}
                  </span>
                </div>

                <h4 className="settings-block-title">饱和</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--sat"
                    type="range"
                    min={0}
                    max={150}
                    step={5}
                    value={sat}
                    aria-label="玻璃饱和度"
                    onChange={(event) => applyGlassKnob({ sat: Number(event.target.value) / 100 })}
                  />
                  <span className="settings-band-value">{sat === 100 ? '默认' : `${sat}%`}</span>
                </div>

                <h4 className="settings-block-title">明暗</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--light"
                    type="range"
                    min={60}
                    max={140}
                    step={5}
                    value={light}
                    aria-label="玻璃明暗"
                    onChange={(event) => applyGlassKnob({ light: Number(event.target.value) / 100 })}
                  />
                  <span className="settings-band-value">{light === 100 ? '默认' : `${light}%`}</span>
                </div>
                <p className="settings-note">
                  作用于全部玻璃光场、蓝玻璃的体色与边光、选中态与语音光谱——实时预览；饱和 0 = 全灰水墨档。
                  蓝玻璃的体色只往深调（再亮纸白字立不住），边光两头都调
                </p>

                <h4 className="settings-block-title">透明度</h4>
                <div className="settings-glass-row">
                  <input
                    className="settings-slider"
                    type="range"
                    min={0.3}
                    max={1}
                    step={0.05}
                    value={glass}
                    aria-label="组件透明度"
                    onChange={(event) => applyGlass(Number(event.target.value))}
                  />
                  <div className="settings-preset-chips">
                    {GLASS_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className={`settings-chip${Math.abs(glass - preset.value) < 0.001 ? ' is-selected' : ''}`}
                        onClick={() => applyGlass(preset.value)}
                      >
                        {preset.label}%
                      </button>
                    ))}
                  </div>
                </div>
                <p className="settings-note">
                  透明度作用于全部玻璃材质（主闸 token，实时预览）。晨光水纹下越低越通透——水纹线从玻璃里透出来；越高越实心
                </p>

                <h4 className="settings-block-title">玻璃深浅</h4>
                <div className="settings-glass-row">
                  <input
                    className="settings-slider"
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.05}
                    value={lens}
                    aria-label="玻璃深浅"
                    onChange={(event) => applyLens(Number(event.target.value))}
                  />
                  <div className="settings-preset-chips">
                    {LENS_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className={`settings-chip${Math.abs(lens - preset.value) < 0.001 ? ' is-selected' : ''}`}
                        onClick={() => applyLens(preset.value)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="settings-note">玻璃压深的力度：越浅越通透，白字对比随之下降。对钴蓝玻璃形态和晨光水纹的蓝玻璃有差别</p>

                <div className="settings-group-head">
                  <h4 className="settings-block-title">粒子效果</h4>
                  <button
                    type="button"
                    className="settings-restore-btn"
                    onClick={() => {
                      resetParticleGrade()
                      setParticleHueState(0)
                      setParticleSatState(100)
                    }}
                    aria-label="粒子效果恢复默认"
                  >
                    恢复默认
                  </button>
                </div>

                <h4 className="settings-block-title">粒子色相</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--hue"
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={particleHue}
                    aria-label="粒子全局色相偏移"
                    onChange={(event) => applyParticleKnob({ hueDelta: Number(event.target.value) })}
                  />
                  <span className="settings-band-value">
                    {particleHue === 0 ? '原色' : `${particleHue > 0 ? '+' : ''}${particleHue}°`}
                  </span>
                </div>
                <h4 className="settings-block-title">粒子饱和</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--psat"
                    type="range"
                    min={0}
                    max={150}
                    step={5}
                    value={particleSat}
                    aria-label="粒子饱和度"
                    onChange={(event) => applyParticleKnob({ sat: Number(event.target.value) / 100 })}
                  />
                  <span className="settings-band-value">{particleSat === 100 ? '默认' : `${particleSat}%`}</span>
                </div>
                <p className="settings-note">
                  星球沙粒彩点 + 思考动画迷你球——色相与饱和全局生效，玻璃与背景不受影响；饱和拉低 = 金属灰白质感
                </p>

                <h4 className="settings-block-title">字体颜色</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-band settings-band--copy"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={copyLevel}
                    aria-label="字体颜色明度"
                    onChange={(event) => applyCopy(Number(event.target.value))}
                  />
                  <span className="settings-band-value">{copyLevel === 0 ? '默认' : `${copyLevel}%`}</span>
                </div>
                <p className="settings-note">白 → 黑的全局文字明度；玻璃高光与描边不受影响</p>

                <h4 className="settings-block-title">字体大小</h4>
                <div className="settings-band-row">
                  <input
                    className="settings-slider"
                    type="range"
                    min={0.85}
                    max={1.25}
                    step={0.05}
                    value={fontScale}
                    aria-label="全局字体大小"
                    onChange={(event) => applyFontScale(Number(event.target.value))}
                  />
                  <span className="settings-band-value">{Math.round(fontScale * 100)}%</span>
                </div>
              </div>
            ) : null}

            {section === 'shortcuts' ? (
              <div className="settings-section">
                <div className="settings-kv"><span>发送消息</span><kbd>Enter</kbd></div>
                <div className="settings-kv"><span>换行</span><kbd>Shift + Enter</kbd></div>
                <div className="settings-kv"><span>多选消息</span><kbd>Ctrl + 点击</kbd></div>
                <div className="settings-kv"><span>关闭弹层</span><kbd>Esc</kbd></div>
                <p className="settings-note">快捷键自定义占位——接入输入系统后开放编辑</p>
              </div>
            ) : null}

            {section === 'profile' ? (
              <div className="settings-section">
                {cropSrc ? (
                  // 选图后这行换成裁剪面板：缩放 / 选位置，按预设尺寸出图，确认了才落账
                  <AvatarCropper
                    src={cropSrc}
                    onCancel={() => setCropSrc('')}
                    onConfirm={(dataUrl) => {
                      setCropSrc('')
                      setAvatarPreview(dataUrl)
                      onAvatarChange(dataUrl)
                    }}
                  />
                ) : (
                  <div className="settings-profile">
                    <span className="settings-profile__avatar">
                      {avatarPreview ? (
                        <img src={avatarPreview} alt="当前头像" />
                      ) : (
                        <UserRound size={26} aria-hidden="true" />
                      )}
                    </span>
                    <div className="settings-profile__meta">
                      <span className="settings-profile__name">甜心</span>
                      <span className="settings-profile__hint">头像会同步到对话列表与消息气泡</span>
                    </div>
                    <button type="button" className="settings-profile__btn" onClick={() => fileRef.current?.click()}>
                      更换头像
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      onChange={pickAvatar}
                      hidden
                    />
                  </div>
                )}
                <SectionRow label="昵称" hint="占位——接入账号系统后开放编辑" />
              </div>
            ) : null}

            {section === 'storage' ? (
              <div className="settings-section">
                <div className="settings-kv"><span>会话与消息</span><kbd>128 MB</kbd></div>
                <div className="settings-kv"><span>记忆与账本</span><kbd>42 MB</kbd></div>
                <div className="settings-kv"><span>缓存</span><kbd>17 MB</kbd></div>
                <p className="settings-note">存储占用为占位数据——接入本地存储统计后实时化</p>
              </div>
            ) : null}

            {section === 'config' ? (
              <div className="settings-section">
                <div className="settings-actions">
                  <button type="button" className="settings-action-btn">导出配置</button>
                  <button type="button" className="settings-action-btn">导入配置</button>
                  <button type="button" className="settings-action-btn">恢复默认</button>
                </div>
                <p className="settings-note">配置含背景/透明度/快捷键——导入导出占位</p>
              </div>
            ) : null}

            {section === 'about' ? (
              <div className="settings-section">
                <div className="settings-about">
                  <span className="settings-about__logo">Portalk</span>
                  <span className="settings-about__ver">v0.1.0 · 驿说</span>
                </div>
                <p className="settings-note">Agent 社交工作台——玻璃、星野，与一起干活的它们</p>
              </div>
            ) : null}
          </div>
        </div>
        </div>
      </div>
    </div>
  </div>,
    document.body
  )
}
