import { useEffect, type RefObject } from 'react'
import { ambientFrozen } from '../../design-system/ambient'
import { readSceneFrame, sceneTouches, SCENE_PAD_BUBBLE, type SceneFrame } from '../../design-system/backdropScene'
import { CHANNELS, FRAG, VERT, readBackdropUrl, readGlassTokens } from './RefractionGlass'

/** 构建标记（同 RefractionGlass 的 HOT_BUILD）：模块每次（热）求值都是一个全新的字符串，放进绘制 effect 的依赖——
 *  Fast Refresh 只重渲染、不重跑依赖没变的 effect，没它热更新后跑着的还是上一版闭包 */
const HOT_BUILD = `RefractionOverlay build ${Math.random().toString(36).slice(2)}`

/** 气泡档：对称弯月面（uSlab = 0）+ 色散档 / 边带 / 雾宽 token 与面板同一套。
 *  位移距离比面板近得多（−50 vs −150）：面板的 −150 是往 22px 的弯月面里压 50 多 px 的背景，小泡上同样的距离等于把
 *  远处的东西硬拽进一条 10 几 px 的边里——2026-12-02 用户「液化效果很生硬」「背景位移的距离是不是有点太遥远」；
 *  弯月面也放宽变缓（短边 × 0.4，夹在 10～20），一行字的泡只有 ~40px 高，吃不下面板那档 22px 的整圈 */
const FOG = 0
const SCALE = -60
/** 场深 = 半短边（夹在 14～60）：剖面横跨整个短边，弯折才柔和 */
const BAND_RATIO = 0.5
const BAND_MIN = 14
const BAND_MAX = 60

const UNIFORMS = [
  'uBackdrop', 'uMap', 'uCanvas', 'uView', 'uSize', 'uBox', 'uOrigin', 'uStep', 'uScale', 'uChannel', 'uSpread', 'uLod',
  'uRadius', 'uBand', 'uSaturation', 'uAlpha', 'uTint', 'uTintK', 'uStainA', 'uStainB', 'uStainK', 'uSparkle', 'uSparkleLod',
  'uFringe', 'uBandClear', 'uBandSat', 'uCut', 'uOpacity', 'uSlab', 'uFringeSoft', 'uLift', 'uSeeK'
] as const

/** OffscreenCanvas 的 webgl2 上下文（TS 的 lib 里就叫 WebGL2RenderingContext） */
type GL2 = WebGL2RenderingContext

/** 一块气泡的玻璃画布：挂在库的 .glass 里最前面（面纱 / 文字之下），圆角由 .glass 的 overflow 自己裁 */
interface Cell {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  /** 画布设备像素尺寸（0 = 滚出可视区，已清空） */
  w: number
  h: number
  /** 上次画时的全部输入：没变就不重画 */
  sig: string
  /** 上次画时取的背景版本键（场景背景：没压到改动区域的气泡留在旧版本，不重画） */
  key: string
  /** 这块气泡自己的透色（--orbit-bubble-tint / -k / --orbit-bubble-band-clear；没写 = 根上面板档的值）+ 取值时的全局 token 串 */
  tint: string
  tintK: number
  bandClear: number
  own: string
  /** 上次取透色时的 tick（定期重取，见下） */
  ownTick: number
  /** 透光增强指数（--orbit-bubble-see-k；没写 = 根上的） */
  seeK: number
}

function compile(glc: GL2): WebGLProgram | null {
  const make = (type: number, source: string) => {
    const shader = glc.createShader(type)
    if (!shader) return null
    glc.shaderSource(shader, source)
    glc.compileShader(shader)
    if (glc.getShaderParameter(shader, glc.COMPILE_STATUS) === true) return shader
    glc.deleteShader(shader)
    return null
  }
  const vertex = make(glc.VERTEX_SHADER, VERT)
  const fragment = make(glc.FRAGMENT_SHADER, FRAG)
  const program = glc.createProgram()
  if (!vertex || !fragment || !program) return null
  glc.attachShader(program, vertex)
  glc.attachShader(program, fragment)
  glc.bindAttribLocation(program, 0, 'aPosition')
  glc.linkProgram(program)
  glc.deleteShader(vertex)
  glc.deleteShader(fragment)
  if (glc.getProgramParameter(program, glc.LINK_STATUS) === true) return program
  glc.deleteProgram(program)
  return null
}

function tintTriplet(raw: string): [number, number, number] {
  const parts = raw.split(/\s+/).map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return [255, 255, 255]
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255]
}

interface RefractionOverlayProps {
  /** 滚动容器：只处理落在它可视区里的玻璃块 */
  trackRef: RefObject<HTMLElement | null>
  /** 玻璃块选择器（在容器内查）：命中的元素下找直接子级 .glass（库的裁形盒），没有就量元素本身 */
  selector: string
}

/**
 * 气泡的 WebGL 折射（2026-12-02 用户「人类和 Agent 的气泡也要这种边缘液化＋色散的效果」）。
 * 一块玻璃一个 WebGL 上下文撞 Chromium 上限（16 个，超了最先丢的是最早建的面板）→ 只开**一个离屏** WebGL，
 * 逐块画完搬进各气泡自己的 2D 画布。画布挂在气泡的 .glass 里最前面：合成器滚动手里
 * 拿着它跟气泡一起走——形状永远粘在气泡上、圆角由 DOM 的 overflow 自己裁；需要主线程刷新的只剩「玻璃里透出的
 * 背景」本身，晚一帧也看不出。（第一版是一张大画布铺在滚动区下面，滚动是合成器线程做的、画布是主线程画的，
 * 差一两帧 → 玻璃和气泡错位，2026-12-02 用户「移动的过程一会方一会圆的」。）
 * shader 与面板同一份 FRAG：气泡走对称弯月面（uSlab = 0），色散档 / 边带 token 同面板。
 * 画布挂好后给 <html> 写 data-liquid-glass='on'，CSS 据此切换；WebGL 拿不到 / shader 编不过就不写，气泡照旧。
 * 背景源两种：壁纸图片（token url）或场景画布（流星背景，design-system/backdropScene）——场景下按「这一版改动的区域」
 * 增量刷新：流星没压到的气泡不重传、不重画。
 * 只管滚动区里的气泡（同步出图）。右键菜单 / 弹出菜单 / 文字签这些浮层不进这里：它们浮在列表 / 气泡 / 面板上，
 * 采壁纸是伪透明，截真背板（capturePage）又要等合成器出一帧、肉眼可见地慢——2026-12-03 用户「把这个位移截图的
 * 逻辑都不要了，我们还是做那种真的能透明的，不纠结色散和位移」→ 浮层回到 CSS 的原生 backdrop-filter（同设置浮窗）。
 * 帧约定同 RefractionGlass：页面隐藏停帧；环境总闸（设置浮窗）= 背景不推进时不逐帧重画，但「输入」变了要补一拍
 * （换主题 / 拖旋钮 / 壁纸图加载完，见 step 里的冻结闸）。
 */
export function RefractionOverlay({ trackRef, selector }: RefractionOverlayProps): null {
  useEffect(() => {
    const track = trackRef.current
    if (!track) return undefined
    const stage = new OffscreenCanvas(1, 1)
    const glc = stage.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    })
    const program = glc ? compile(glc) : null
    // WebGL 拿不到 / shader 编不过：不挂 data-liquid-glass，气泡照旧走 CSS 的 blur / url(#) 那套
    if (!glc || !program) return undefined
    const root = document.documentElement
    const uniforms: Record<string, WebGLUniformLocation | null> = {}
    for (const name of UNIFORMS) uniforms[name] = glc.getUniformLocation(program, name)
    const vao = glc.createVertexArray()
    const buffer = glc.createBuffer()
    const backdropTexture = glc.createTexture()
    if (!vao || !buffer || !backdropTexture) return undefined
    glc.bindVertexArray(vao)
    glc.bindBuffer(glc.ARRAY_BUFFER, buffer)
    glc.bufferData(glc.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), glc.STATIC_DRAW)
    glc.enableVertexAttribArray(0)
    glc.vertexAttribPointer(0, 2, glc.FLOAT, false, 0, 0)
    glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
    glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_WRAP_S, glc.CLAMP_TO_EDGE)
    glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_WRAP_T, glc.CLAMP_TO_EDGE)
    glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_MIN_FILTER, glc.LINEAR_MIPMAP_LINEAR)
    glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_MAG_FILTER, glc.LINEAR)
    glc.pixelStorei(glc.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)

    const backdrop = new Image()
    let pictureKey = ''
    let pictureW = 0
    let pictureH = 0
    /** 背景与视口 1:1 对位（场景画布）；false = 图片 cover/center */
    let pictureViewport = false
    const cells = new Map<HTMLElement, Cell>()
    /** 圆角按元素记一次（库里是写死的内联值，不随帧变） */
    const radiusCache = new WeakMap<HTMLElement, number>()
    let items: HTMLElement[] = []
    let listDirty = true
    let ticks = 0
    let frame = 0
    let disposed = false
    let lost = false
    root.dataset.liquidGlass = 'on'

    const onLost = (event: Event) => {
      event.preventDefault()
      lost = true
      delete root.dataset.liquidGlass
    }
    stage.addEventListener('webglcontextlost', onLost)
    // 列表变了才重查元素；每 90 tick 兜底再查一次（class 变动也会标脏）
    const observer = new MutationObserver(() => {
      listDirty = true
    })
    observer.observe(track, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })

    const cellFor = (glass: HTMLElement): Cell | null => {
      const found = cells.get(glass)
      if (found) return found
      const canvas = document.createElement('canvas')
      canvas.className = 'refraction-bubble'
      canvas.setAttribute('aria-hidden', 'true')
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      glass.insertBefore(canvas, glass.firstChild)
      const cell: Cell = { canvas, ctx, w: 0, h: 0, sig: '', key: '', tint: '', tintK: 0, bandClear: 0, own: '', ownTick: -999, seeK: 1 }
      cells.set(glass, cell)
      return cell
    }

    /** 离屏舞台只长不缩：改 width / height 会重新分配 GL 的绘图缓冲（逐块改尺寸 = 逐块重分配，流星场景下气泡逐帧重画时
     *  是最贵的一笔）。每块只画进左上角 w × h；搬运时气泡画布比舞台小，多出来的右 / 下不跟着走 */
    const stageFit = (w: number, h: number): void => {
      if (stage.width < w) stage.width = w
      if (stage.height < h) stage.height = h
    }

    /** 这一拍的输入串（冻结闸用）：玻璃 token + 背景源（场景版本键 / 壁纸地址与加载态）+ 形态标记（泡上的透色覆写按它走） */
    const stepWorld = (sceneNow: SceneFrame | null): string =>
      `${JSON.stringify(readGlassTokens())}|${sceneNow ? `${sceneNow.key}:${sceneNow.canvas.width}x${sceneNow.canvas.height}` : `img:${readBackdropUrl()}:${backdrop.complete && backdrop.naturalWidth > 0 ? 1 : 0}`}|${root.dataset.backdropScene ?? ''}|${root.dataset.backdropMode ?? ''}|${root.dataset.backdropForm ?? ''}`
    /** 冻结期间上一次出图时的输入串 */
    let frozenWorld = ''
    const step = () => {
      if (lost || disposed || document.hidden) return
      // 环境总闸：冻结（设置浮窗开着）= 背景不推进，不必逐帧重画；但输入变了要补一拍。
      // 原先是冻结即 return、一格不画——设置开着切主题，气泡的玻璃画布停在旧主题的最后一帧（晨光水纹 → 夜幕流星：
      // 人类泡透着亮底、Agent 泡是蓝玻璃），被设置浮窗的 backdrop-filter 模糊着透出来 = 浮窗上的「错位旧画面」
      // （2026-12-05 八十九轮顺手发现，2026-12-06 甜心「这个查一下」；QA 实证：藏掉 .refraction-bubble 残影立刻消失）。
      // 冻结后的第一拍也放行：浮窗打开那一刻背后是自洽的一帧。没冻结 = 清空，下次冻结重新记
      if (ambientFrozen()) {
        if (stepWorld(readSceneFrame()) === frozenWorld) return
      } else {
        frozenWorld = ''
      }
      ticks++
      if (listDirty || ticks % 90 === 0) {
        items = Array.from(track.querySelectorAll<HTMLElement>(selector))
        listDirty = false
        // 气泡被卸了：它带的画布一起清
        for (const [glass, cell] of cells) {
          if (glass.isConnected) continue
          cell.canvas.remove()
          cells.delete(glass)
        }
      }
      const scene = readSceneFrame()
      if (!scene) {
        const url = readBackdropUrl()
        if (!url) return
        if (!backdrop.src.endsWith(url)) {
          backdrop.src = url
          return
        }
        if (!(backdrop.complete && backdrop.naturalWidth > 0)) return
        if (pictureKey !== backdrop.src) {
          glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
          glc.texImage2D(glc.TEXTURE_2D, 0, glc.RGBA, glc.RGBA, glc.UNSIGNED_BYTE, backdrop)
          glc.generateMipmap(glc.TEXTURE_2D)
          pictureKey = backdrop.src
          pictureW = backdrop.naturalWidth
          pictureH = backdrop.naturalHeight
          pictureViewport = false
          for (const cell of cells.values()) cell.sig = ''
        }
      }
      // 场景画布（流星背景，design-system/backdropScene）：版本涨了，先看这一版改动的区域压到了哪些气泡——
      // 一块都没压到就不重传、不重画（全部气泡共用一张纹理，传一次就够）
      const touched = new Set<HTMLElement>()
      if (scene && pictureKey !== scene.key) {
        for (const el of items) {
          const glass = (el.querySelector(':scope > .glass') ?? el) as HTMLElement
          const r = glass.getBoundingClientRect()
          if (r.width >= 2 && r.height >= 2 && sceneTouches(scene, r.left, r.top, r.right, r.bottom, SCENE_PAD_BUBBLE)) touched.add(glass)
        }
        if (touched.size) {
          glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
          glc.texImage2D(glc.TEXTURE_2D, 0, glc.RGBA, glc.RGBA, glc.UNSIGNED_BYTE, scene.canvas)
          glc.generateMipmap(glc.TEXTURE_2D)
          pictureKey = scene.key
          pictureW = scene.canvas.width
          pictureH = scene.canvas.height
          pictureViewport = true
        }
      }
      if (!pictureW || !pictureH) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const trackRect = track.getBoundingClientRect()
      const viewLeft = trackRect.left + track.clientLeft
      const viewTop = trackRect.top + track.clientTop
      const viewW = track.clientWidth
      const viewH = track.clientHeight
      if (!viewW || !viewH) return
      const tokens = readGlassTokens()
      const tokenSig = JSON.stringify(tokens)
      // 背景铺法：图片 = cover/center（与 .app-backdrop 同语法）；场景画布 = 与视口 1:1 对位
      const winW = window.innerWidth
      const winH = window.innerHeight
      const cover = pictureViewport ? 1 : Math.max(winW / pictureW, winH / pictureH)
      const contentW = pictureViewport ? winW : pictureW * cover
      const contentH = pictureViewport ? winH : pictureH * cover
      const contentX = pictureViewport ? 0 : (winW - contentW) / 2
      const contentY = pictureViewport ? 0 : (winH - contentH) / 2
      const texelsPerPixel = pictureW / contentW / dpr
      const texelsPerCss = pictureW / contentW
      // 雾宽 = 气泡自带的 FOG + 全局 --orbit-glass-blur；无颗粒口径同面板（mip 盒边 ≥ 核间距：按雾宽 × 1.25 取档）
      const spread = Math.max(0, FOG + tokens.blur)
      const lod = Math.max(0, Math.log2(Math.max(texelsPerPixel, texelsPerCss * spread * 1.25, 0.000001)))
      // 走到这儿纹理已就绪，本拍会把所有输入变了的气泡重画一遍：冻结中记下这一拍的输入，闸到下次输入变化前不再放行
      // （上面等壁纸加载的几处早退不改它——加载完输入串里的加载态翻转，自然再放行）
      frozenWorld = ambientFrozen() ? stepWorld(scene) : ''
      for (const el of items) {
        const glass = (el.querySelector(':scope > .glass') ?? el) as HTMLElement
        const r = glass.getBoundingClientRect()
        const visible =
          r.width >= 2 &&
          r.height >= 2 &&
          r.right > viewLeft &&
          r.left < viewLeft + viewW &&
          r.bottom > viewTop &&
          r.top < viewTop + viewH
        let cell = cells.get(glass)
        if (!cell) {
          if (!visible) continue
          const fresh = cellFor(glass)
          if (!fresh) continue
          cell = fresh
        }
        if (!visible) {
          // 滚出可视区：清空省显存（下次进来 sig 为空，重画）
          if (cell.w) {
            cell.w = 0
            cell.h = 0
            cell.canvas.width = 0
            cell.canvas.height = 0
          }
          cell.sig = ''
          continue
        }
        const w = Math.max(1, Math.round(r.width * dpr))
        const h = Math.max(1, Math.round(r.height * dpr))
        let radius = radiusCache.get(glass)
        if (radius === undefined) {
          const parsed = Number.parseFloat(getComputedStyle(glass).borderTopLeftRadius)
          radius = Number.isFinite(parsed) ? parsed : 0
          radiusCache.set(glass, radius)
        }
        const short = Math.min(r.width, r.height)
        const rad = Math.min(radius, short / 2)
        // 场深比 / 位移量走 token（没写就用常量）
        const band = Math.min(BAND_MAX, Math.max(BAND_MIN, short * (tokens.bubbleDepth || BAND_RATIO)))
        // 这颗气泡取的背景版本：场景背景下没压到改动区域 = 留在上一次的版本（不重画）
        const key = !scene || touched.has(glass) ? pictureKey : cell.key || pictureKey
        const sig = `${tokenSig}|${key}|${dpr}|${w}x${h}|${r.left.toFixed(2)},${r.top.toFixed(2)},${r.width.toFixed(2)},${r.height.toFixed(2)}|${rad}|${band}`
        if (sig === cell.sig) continue
        cell.sig = sig
        cell.key = key
        if (cell.w !== w || cell.h !== h) {
          cell.w = w
          cell.h = h
          cell.canvas.width = w
          cell.canvas.height = h
        }
        // 画进离屏 GL 画布 → 搬进气泡自己的画布（必须同一拍：GL 画布的缓冲区提交后就清）。
        // 舞台可能比这块大：只清左上角这一块（剪裁着清），画满视口
        stageFit(w, h)
        glc.viewport(0, 0, w, h)
        glc.enable(glc.SCISSOR_TEST)
        glc.scissor(0, 0, w, h)
        glc.clearColor(0, 0, 0, 0)
        glc.clear(glc.COLOR_BUFFER_BIT)
        glc.disable(glc.SCISSOR_TEST)
        glc.useProgram(program)
        glc.bindVertexArray(vao)
        glc.activeTexture(glc.TEXTURE0)
        glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
        glc.uniform2f(uniforms.uOrigin, (r.left - contentX) / contentW, (r.top - contentY) / contentH)
        glc.uniform2f(uniforms.uStep, 1 / contentW, 1 / contentH)
        glc.uniform1i(uniforms.uBackdrop, 0)
        glc.uniform2f(uniforms.uCanvas, w, h)
        glc.uniform2f(uniforms.uView, r.width, r.height)
        glc.uniform2f(uniforms.uBox, 0, 0)
        glc.uniform2f(uniforms.uSize, r.width, r.height)
        const scale = tokens.bubbleScale || SCALE
        // 位移 / 色散按纹素算：场景画布 1 纹素 = 1 CSS px（场景 token 的数值就是 CSS px），图片约 2 纹素 / CSS px——都不换算
        glc.uniform3f(uniforms.uScale, scale, scale + 8 + tokens.disperse, scale + 16 + tokens.disperse * 2)
        glc.uniform2i(uniforms.uChannel, CHANNELS.R, CHANNELS.G)
        glc.uniform1f(uniforms.uSpread, spread)
        glc.uniform1f(uniforms.uLod, lod)
        glc.uniform1f(uniforms.uSaturation, 1.1)
        glc.uniform1f(uniforms.uAlpha, tokens.alpha)
        // 这块气泡自己的透色（2026-12-04 晨光水纹蓝玻璃）：Agent 泡在 CSS 里就地写 --orbit-bubble-tint / -k / --orbit-bubble-band-clear，
        // 没写就沿用根上的面板档——人类泡照旧是清玻璃。场景背景下气泡逐帧重画，取样式只在全局 token / 场景变了的时候做；
        // 但泡上的覆写是 CSS 就地写的，不进 token 串（热更新时脚本先到、样式后到：首帧按「没有透色」取了一次就再也不醒），
        // 所以每 60 tick（约 1 秒）也重取一次
        const ownKey = `${tokenSig}|${root.dataset.backdropScene ?? ''}|${root.dataset.backdropMode ?? ''}`
        if (cell.own !== ownKey || ticks - cell.ownTick >= 60) {
          cell.ownTick = ticks
          const own = getComputedStyle(el)
          cell.tint = own.getPropertyValue('--orbit-bubble-tint').trim() || tokens.tint
          cell.tintK = Number(own.getPropertyValue('--orbit-bubble-tint-k')) || tokens.tintK
          cell.bandClear = Number(own.getPropertyValue('--orbit-bubble-band-clear')) || tokens.bandClear
          cell.seeK = Number(own.getPropertyValue('--orbit-bubble-see-k')) || tokens.seeK
          cell.own = ownKey
        }
        glc.uniform3f(uniforms.uTint, ...tintTriplet(cell.tint))
        glc.uniform1f(uniforms.uTintK, cell.tintK)
        glc.uniform3f(uniforms.uStainA, ...tintTriplet(tokens.stainA))
        glc.uniform3f(uniforms.uStainB, ...tintTriplet(tokens.stainB))
        glc.uniform1f(uniforms.uStainK, tokens.stainK)
        glc.uniform1f(uniforms.uSparkle, 0)
        glc.uniform1f(uniforms.uSparkleLod, tokens.sparkleLod)
        glc.uniform1f(uniforms.uFringe, 0)
        glc.uniform1f(uniforms.uBandClear, cell.bandClear)
        glc.uniform1f(uniforms.uBandSat, tokens.bandSat)
        // 圆角 / 淡出交给 .glass 的 overflow 裁和宿主的 opacity；小块走对称弯月面
        glc.uniform1f(uniforms.uCut, 0)
        glc.uniform1f(uniforms.uOpacity, 1)
        glc.uniform1f(uniforms.uSlab, 0)
        glc.uniform1f(uniforms.uLift, tokens.lift)
        glc.uniform1f(uniforms.uSeeK, cell.seeK)
        glc.uniform1f(uniforms.uFringeSoft, tokens.fringeSoft)
        glc.drawArrays(glc.TRIANGLES, 0, 3)
        // 只搬这一块自己画的那 w × h，copy 合成 = 整块替换（透明处也照搬，不用先清底）。
        // ⚠ 源矩形在画布坐标里要下移（舞台高 − 本块高）：上面的视口 / 剪裁 (0, 0, w, h) 是 GL 窗口坐标的**左下角**，
        // 而 drawImage 的源矩形是画布坐标的左上角。舞台只长不缩——最大的那颗气泡把它撑到 263 高之后，凡是比舞台矮的
        // 气泡画的和读的就不是同一块：读到的永远是上一刻高气泡（Agent 泡）留在上沿的残影（2026-12-04 晨光水纹实锤：
        // 人类气泡整颗成了 Agent 泡的宝蓝，逐列比对与最后一颗 Agent 泡的画布一致，接缝正好落在它的画布宽度上；
        // 暗色下大家都是深玻璃，只在人类气泡里露出一条别家倒角的白边——2026-12-04 用户「气泡中间有一条白色的裂缝」）。
        // 不能用 bitmaprenderer 的 transferFromImageBitmap：舞台只长不缩，位图比气泡画布大时它把整张舞台**缩放**塞进去
        // （2026-12-04 实拍：345px 的智能体气泡被横向压到 76%、右侧 24% 透明，流星在泡里跳位、多出一个头）。
        // 改画布尺寸会重置上下文状态，所以每一拍都重设合成方式
        cell.ctx.globalCompositeOperation = 'copy'
        cell.ctx.drawImage(stage, 0, stage.height - h, w, h, 0, 0, w, h)
      }
    }
    const tick = () => {
      frame = 0
      if (disposed || document.hidden) return
      frame = requestAnimationFrame(tick)
      step()
    }
    const wake = () => {
      if (frame === 0 && !disposed && !document.hidden && !lost) frame = requestAnimationFrame(tick)
    }
    document.addEventListener('visibilitychange', wake)
    wake()

    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      stage.removeEventListener('webglcontextlost', onLost)
      document.removeEventListener('visibilitychange', wake)
      delete root.dataset.liquidGlass
      for (const cell of cells.values()) cell.canvas.remove()
      cells.clear()
      glc.deleteTexture(backdropTexture)
      glc.deleteBuffer(buffer)
      glc.deleteVertexArray(vao)
      glc.deleteProgram(program)
    }
  }, [trackRef, selector, HOT_BUILD])

  return null
}
