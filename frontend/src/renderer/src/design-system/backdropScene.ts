/**
 * 动态背景场景（2026-12-04 用户「要不试试做一个完全黑底 然后玻璃底下有流星一样粒子效果的动态背景？就是简单干净的那种，
 * 来替代这个灰云的默认」）。
 * 场景主题不带图：背景是一块逐帧重画的活画布，折射玻璃把它当纹理源——流星从玻璃底下过，边缘照样弯折 / 色散。
 * - 标识：--orbit-background-image 写 url(scene:<id>)。这枚 token 仍是「当前背景是什么」的单一事实源：
 *   主题预设的选中态、启动采样、背景挂载点都读它（readBackdropUrl 对它返回空串——玻璃改走这里的活纹理）
 * - 解算：backdropLum 对场景键取登记的采样值（纯黑底），不去取图
 * - 纹理：场景组件每画完一帧 publishSceneFrame（画布 + 版本键 + 这一版改动过的区域）；折射玻璃按版本键决定要不要重传，
 *   只重画压在改动区域上的那几块——流星不在附近时，玻璃一块都不动
 */

/** 场景一览：夜幕流星（纯黑 + 流星，MeteorBackdrop）、晨光水纹（偏白 + 波纹 + 弥散光，RippleBackdrop） */
export type SceneId = 'meteors' | 'ripples'
const SCENES: readonly SceneId[] = ['meteors', 'ripples']

const SCENE_PREFIX = 'scene:'

/** 背景键（--orbit-background-image 的 url 内容）是不是场景、是哪一个；不是场景 = null */
export function sceneOf(url: string): SceneId | null {
  if (!url.startsWith(SCENE_PREFIX)) return null
  const id = url.slice(SCENE_PREFIX.length)
  return SCENES.find((scene) => scene === id) ?? null
}

/** 当前生效的场景（读 token）；不是场景主题 = null */
export function activeScene(cs: CSSStyleDeclaration = getComputedStyle(document.documentElement)): SceneId | null {
  const raw = (cs.getPropertyValue('--orbit-background-image') || '').trim()
  return sceneOf(raw.replace(/^url\(|\)$/g, '').replace(/['"]/g, ''))
}

/** 改动区域（视口 CSS px） */
export interface SceneRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** 场景发布给玻璃的一帧 */
export interface SceneFrame {
  /** 玻璃纹理源：场景画布的纹理副本（1 纹素 = 1 CSS px：场景下位移 / 色散 token 的数值就是 CSS px） */
  canvas: HTMLCanvasElement
  /** 版本键：场景每次挂载一个前缀，每画一帧 +1——跨挂载也不会撞键 */
  key: string
  /** 这一版改动过的区域；换尺寸 / 刚挂上 = 整屏一块 */
  dirty: SceneRect[]
}

let current: SceneFrame | null = null

export function publishSceneFrame(frame: SceneFrame | null): void {
  current = frame
}

export function readSceneFrame(): SceneFrame | null {
  return current
}

/** 面板的外扩量（CSS px）：面板（外扩这个量）压到这一版改动的区域就重画。要盖住贴边位移从外面吸的那一截（位移 × 0.5，
 *  场景档 36 → 18px；厚板场配大位移时会到 70px 以上）+ 色散 + 雾核；宁大勿小——大了只是多画几帧，小了贴边一帧滞后 */
export const SCENE_PAD_PANEL = 190
/** 气泡的外扩量：气泡位移只有面板的零头 */
export const SCENE_PAD_BUBBLE = 64

/** 一块玻璃（外扩 pad）有没有压到这一版改动的区域 */
export function sceneTouches(frame: SceneFrame, left: number, top: number, right: number, bottom: number, pad: number): boolean {
  for (const rect of frame.dirty) {
    if (rect.right >= left - pad && rect.left <= right + pad && rect.bottom >= top - pad && rect.top <= bottom + pad) return true
  }
  return false
}
