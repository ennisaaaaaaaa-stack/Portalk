import { useEffect, useRef } from 'react'
import { ambientFrozen } from '../../design-system/ambient'
import { publishSceneFrame, readSceneFrame } from '../../design-system/backdropScene'

/** 构建标记（同 RefractionGlass 的 HOT_BUILD）：模块每次（热）求值都是一个全新的字符串，放进绘制 effect 的依赖——
 *  Fast Refresh 只重渲染、不重跑依赖没变的 effect，没它热更新后跑着的还是上一版闭包 */
const HOT_BUILD = `RippleBackdrop build ${Math.random().toString(36).slice(2)}`

/** 玻璃纹理副本的分辨率：CSS px × 此倍率（封顶 TEXTURE_MAX_W 宽）。约定 1 纹素 = 1 CSS px（同流星场景） */
const TEXTURE_SCALE = 1
const TEXTURE_MAX_W = 1920
/** 离屏 GL 画布的渲染密度：每 CSS px 的纹素数（上限）。这是全屏片元着色器逐帧跑的场景（每像素几十次三角函数），
 *  2 倍屏按设备像素画是 4 倍的片元数。首版按 CSS 密度画（画面全是柔和的低频内容，双线性放大看不出差别）；
 *  2026-12-04 用户「背景蓝色等高线 可以更纤细颜色更浅」——线要细到 1px 以下，按 CSS 密度采样就是断续的虚线
 *  （像素中心落不落在线上全凭运气）→ 改按设备像素画，细线由着色器自己抗锯齿。玻璃纹理副本仍是 1 纹素 / CSS px */
const SOURCE_SCALE = 2
/** 水面波：方向 (kx, ky)、时间频率 w、相位 ph。shader 和 JS 量分位数的那份是同一张表（下面由它拼出 GLSL 常量） */
const WAVES: readonly (readonly [number, number, number, number])[] = [
  [1.0, 0.0, 0.31, 1.7],
  [0.42, 0.91, -0.27, 4.1],
  [-0.72, 0.69, 0.23, 0.9],
  [-0.2, -0.98, -0.36, 5.3]
]
/** 水面波长（CSS px）：场坐标一格 = 一个波长 */
const PATTERN_SCALE = 260
/** 场坐标 = CSS px × 2π / 波长（波表里的波数都是 1，所以一格正好一个波长） */
const PATTERN_K = (2 * Math.PI) / PATTERN_SCALE
/** 聚光的阈值 = 当前坡度分布的分位数（JS 每隔若干帧在粗网格上量一次）：最陡的那一片微亮，疏密恒定 */
const SLOPE_GRID_W = 40
const SLOPE_GRID_H = 25
const SLOPE_LO_Q = 0.80
const SLOPE_HI_Q = 0.99
const SLOPE_EVERY = 15
/** 波纹槽位（shader 的 uDrop 数组同长）：环境里自己落的 + 指针按下的，满了顶掉最旧的 */
const DROP_SLOTS = 4
/** 一圈波纹活多久（秒）/ 环最终扩到多大（CSS px，先快后慢） */
const DROP_LIFE = 4.4
const DROP_RADIUS = 150
/** 环境波纹的节奏：平均 5 秒一圈（指数分布，3 秒保底），落点全屏随机 */
const DROP_MEAN = 5
const DROP_MIN = 3
/** 指针按下时在按点落一圈，比环境波纹轻 */
const POINTER_DROP = 0.5

const VERT = `#version 300 es
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`

/** 晨光水纹（2026-12-04 用户「偏白底极简风格的动态……可以用水波纹和弥散光这种元素；然后要体现玻璃组件的质感就行」）。
 *  四层，由下往上：① 左上亮的斜向底色（窗光从左上来）；② 弥散光——三大团极淡的色光（冷蓝 / 暖白 / 浅青）按各自很慢的
 *  周期漂；③ 焦散网——水面高度场（几组方向不同的波 + 域扭曲）取梯度，最陡的一成多面积 = 水面把光聚起来的细亮线，线周带一点
 *  冷阴影；④ 波纹——落下的水滴 / 按下的指针：扩散的环 + 内侧回声 + 外侧暗 trough，环脊把焦散网的坐标推开（像真的折了一下）。
 *  整幅都在动 → 不能像流星那样只重画改动区域，所以上 GPU：WebGL 画，每帧搬一份进 1 纹素 / CSS px 的纹理副本交给玻璃。
 *  近白的大渐变必须抖动，不然有色带 */
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec2 uOrigin;
uniform float uDpr; // 离屏画布每 CSS px 的纹素数（不等于设备像素比，见 SOURCE_SCALE）
uniform float uTime;
uniform vec2 uSlope;
uniform vec4 uDrop[${DROP_SLOTS}];
out vec4 outColor;

const float DROP_LIFE = ${DROP_LIFE.toFixed(2)};
const float DROP_RADIUS = ${DROP_RADIUS.toFixed(1)};
const vec4 WAVES[${WAVES.length}] = vec4[${WAVES.length}](${WAVES.map(
    ([kx, ky, w, ph]) => `vec4(${kx.toFixed(2)}, ${ky.toFixed(2)}, ${w.toFixed(2)}, ${ph.toFixed(2)})`
  ).join(', ')});
const float K = ${PATTERN_K.toFixed(6)};

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

/** 水面高度场（-1..1）：几组方向、速度都不同的波叠起来，每一组的相位又被一个慢波扰动——网是不规则的，而且在流 */
float height(vec2 p, float t) {
  float h = 0.0;
  for (int i = 0; i < ${WAVES.length}; i++) {
    vec4 wave = WAVES[i];
    float th = wave.x * p.x + wave.y * p.y + wave.z * t + 1.2 * sin(0.5 * (wave.x * p.y - wave.y * p.x) + 0.2 * wave.z * t + wave.w);
    h += sin(th);
  }
  return h / ${WAVES.length.toFixed(1)};
}

void main() {
  // 视口 CSS px（左上为原点）：波纹的落点、指针按点都是这个坐标系
  vec2 css = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) / uDpr + uOrigin;
  vec2 view = uSize / uDpr;
  vec2 uv = css / view;
  float aspect = view.x / view.y;
  vec2 q = (uv - 0.5) * vec2(aspect, 1.0);
  float t = uTime;

  // ① 底色：左上亮、右下沉一点点的斜向渐变
  float diag = clamp(uv.x * 0.45 + (1.0 - uv.y) * 0.55, 0.0, 1.0);
  vec3 col = mix(vec3(0.922, 0.932, 0.946), vec3(0.976, 0.980, 0.984), smoothstep(0.0, 1.0, diag));

  // ② 弥散光：三大团色光慢慢漂（周期两三分钟），权重是高斯
  vec2 c1 = (vec2(0.20 + 0.10 * sin(0.052 * t), 0.26 + 0.08 * cos(0.041 * t)) - 0.5) * vec2(aspect, 1.0);
  vec2 c2 = (vec2(0.84 + 0.09 * cos(0.037 * t + 1.3), 0.16 + 0.10 * sin(0.047 * t)) - 0.5) * vec2(aspect, 1.0);
  vec2 c3 = (vec2(0.62 + 0.12 * sin(0.031 * t + 2.1), 0.88 + 0.06 * cos(0.043 * t + 0.7)) - 0.5) * vec2(aspect, 1.0);
  vec2 d1 = q - c1;
  vec2 d2 = q - c2;
  vec2 d3 = q - c3;
  col += exp(-dot(d1, d1) / 0.30) * vec3(-0.034, -0.024, 0.004);
  col += exp(-dot(d2, d2) / 0.16) * vec3(0.026, 0.019, 0.002);
  col += exp(-dot(d3, d3) / 0.22) * vec3(-0.026, 0.008, 0.010);

  // ③ 波纹：比水纹先算——环脊要把 ④ 的采样坐标推开
  vec2 p = css * K;
  float ring = 0.0;
  for (int i = 0; i < ${DROP_SLOTS}; i++) {
    vec4 drop = uDrop[i];
    float age = uTime - drop.z;
    if (drop.w <= 0.0 || age <= 0.0 || age >= DROP_LIFE) continue;
    vec2 dv = css - drop.xy;
    float dist = length(dv);
    float radius = DROP_RADIUS * (1.0 - exp(-age / 1.5));
    float w = 3.5 + age * 3.0;
    float env = drop.w * pow(1.0 - age / DROP_LIFE, 1.6) * smoothstep(0.0, 0.2, age);
    float crest = exp(-pow((dist - radius) / w, 2.0));
    float echo = 0.35 * exp(-pow((dist - (radius - 2.6 * w)) / (0.8 * w), 2.0));
    float trough = exp(-pow((dist - (radius + 1.1 * w)) / (0.9 * w), 2.0));
    ring += (crest + echo - trough) * env;
    p += (dv / max(dist, 1.0)) * (0.35 * crest - 0.12 * trough) * env;
  }

  // ④ 水纹 + 聚光：高度场的前向差分梯度（三次求值就够）
  const float e = 0.06;
  float h0 = height(p, t);
  vec2 g = vec2(height(p + vec2(e, 0.0), t) - h0, height(p + vec2(0.0, e), t) - h0) / e;
  float slope = length(g);
  // 水纹 = 等高线：细、柔的冷灰线。离最近一条线的高差换成 CSS px，线的粗细不随坡度变；
  // 坡度小的地方（波峰 / 波谷附近）线自己消失，不会团成斑点
  const float LEVELS = 1.8;
  float gap = abs(fract(h0 * LEVELS + 0.5) - 0.5) / LEVELS;
  float gapPx = gap / max(slope * K, 0.0001);
  float line = 1.0 - smoothstep(0.1, 0.58, gapPx);
  // 颜色 = 星环主色那种冰蓝（2026-12-04 用户「等高线更纤细，用星环主色」）：减法调出来的蓝发灰，改成往目标色混。
  // 「更纤细颜色更浅」：半峰宽收到 ~0.6px、目标色再提一档、混七成（2026-12-04）
  col = mix(col, vec3(0.62, 0.77, 1.0), line * 0.7);
  // 聚光 = 弥散：最陡的那一片微微亮起来（阈值是 JS 量的当前分位数，疏密恒定）
  float web = smoothstep(uSlope.x, uSlope.y, slope);
  col += web * vec3(0.060, 0.062, 0.064);
  // 白底上「变亮」没多少余量——环靠紧贴亮脊外侧的那道暗影显形（真的水纹在白纸上也是这样）
  col += ring * vec3(0.085, 0.090, 0.105);

  // 边缘再压一点点；抖动（近白的大渐变不抖会有色带）
  col *= 1.0 - 0.016 * smoothstep(0.35, 1.0, length(q));
  col += (hash(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

/** shader 里 height() 的 JS 复刻（量分位数用） */
function fieldHeight(x: number, y: number, t: number): number {
  let h = 0
  for (const [kx, ky, w, ph] of WAVES) {
    h += Math.sin(kx * x + ky * y + w * t + 1.2 * Math.sin(0.5 * (kx * y - ky * x) + 0.2 * w * t + ph))
  }
  return h / WAVES.length
}

function fieldSlope(x: number, y: number, t: number): number {
  const e = 0.06
  const h0 = fieldHeight(x, y, t)
  return Math.hypot(fieldHeight(x + e, y, t) - h0, fieldHeight(x, y + e, t) - h0) / e
}

function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const make = (type: number, source: string): WebGLShader | null => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true) return shader
    console.error('[RippleBackdrop] shader 编译失败：', gl.getShaderInfoLog(shader))
    gl.deleteShader(shader)
    return null
  }
  const vertex = make(gl.VERTEX_SHADER, VERT)
  const fragment = make(gl.FRAGMENT_SHADER, FRAG)
  const program = gl.createProgram()
  if (!vertex || !fragment || !program) return null
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.bindAttribLocation(program, 0, 'aPosition')
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (gl.getProgramParameter(program, gl.LINK_STATUS) === true) return program
  console.error('[RippleBackdrop] program 链接失败：', gl.getProgramInfoLog(program))
  gl.deleteProgram(program)
  return null
}

/**
 * 晨光水纹场景背景：偏白的极简动态底（见 FRAG 顶上的分层说明）。
 * 帧约定同 MeteorBackdrop：reduced-motion = 只画一张静帧；页面隐藏停帧；环境总闸（设置浮窗）= 跳过作画但保持排帧
 * （模拟时间只在作画时往前走——闸放开不跳帧）。每画一帧整幅发布（dirty = 整屏）：玻璃那一版全部重传、重画。
 */
export function RippleBackdrop(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const dctx = canvas.getContext('2d', { alpha: false })
    if (!dctx) return undefined
    // WebGL 画在一块归这次 effect 私有的离屏画布上，再搬进显示画布。显示画布归 React：StrictMode 下 effect 会卸载再挂一遍，
    // 上下文挂在它身上，卸载时被我们释放、再挂拿回来的就是一具尸体（2026-12-04 实测：两份 shader 都「编译失败」且日志为空）。
    // 离屏这块随 effect 走，卸载时整块丢掉——占着的 WebGL 上下文也当场还回去（不还的话切几次主题就撞 Chromium 的 16 个上限，
    // 最先丢的是最早建的面板玻璃）
    const source = document.createElement('canvas')
    const gl = source.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false })
    if (!gl) return undefined
    const texture = document.createElement('canvas')
    const tctx = texture.getContext('2d', { alpha: false })
    if (!tctx) return undefined
    const session = Math.random().toString(36).slice(2)
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cssW = 1
    let cssH = 1
    let dpr = 1
    let sourceScale = 1
    let originX = 0
    let originY = 0
    let sim = 7 // 时间原点无所谓
    let spawnIn = 1.6 // 第一圈别让人等
    let nextDrop = 0
    let rev = 0
    let raf = 0
    let last = performance.now()
    let hold = false // 开发期定格用
    let disposed = false
    /** 焦散网阈值的当前值（向新量的分位数缓动，免得每隔几帧跳一下） */
    let slopeLo = 0.4
    let slopeHi = 0.6
    const drops = new Float32Array(DROP_SLOTS * 4)
    const samples: number[] = []

    let program: WebGLProgram | null = null
    let vao: WebGLVertexArrayObject | null = null
    let buffer: WebGLBuffer | null = null
    let uniforms: Record<string, WebGLUniformLocation | null> = {}

    const initGL = (): boolean => {
      program = compile(gl)
      if (!program) return false
      vao = gl.createVertexArray()
      buffer = gl.createBuffer()
      if (!vao || !buffer) return false
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
      uniforms = {
        uSize: gl.getUniformLocation(program, 'uSize'),
        uOrigin: gl.getUniformLocation(program, 'uOrigin'),
        uDpr: gl.getUniformLocation(program, 'uDpr'),
        uTime: gl.getUniformLocation(program, 'uTime'),
        uSlope: gl.getUniformLocation(program, 'uSlope'),
        uDrop: gl.getUniformLocation(program, 'uDrop')
      }
      return true
    }

    /** 画布铺满视口：显示画布按设备像素，离屏 GL 画布 ≤ SOURCE_SCALE 纹素 / CSS px，纹理副本 1 纹素 / CSS px */
    const fit = (): void => {
      const box = canvas.getBoundingClientRect()
      cssW = Math.max(1, canvas.clientWidth || box.width)
      cssH = Math.max(1, canvas.clientHeight || box.height)
      dpr = Math.min(2, window.devicePixelRatio || 1)
      originX = box.left
      originY = box.top
      const w = Math.max(1, Math.round(cssW * dpr))
      const h = Math.max(1, Math.round(cssH * dpr))
      canvas.width = w
      canvas.height = h
      sourceScale = Math.min(dpr, SOURCE_SCALE)
      source.width = Math.max(1, Math.round(cssW * sourceScale))
      source.height = Math.max(1, Math.round(cssH * sourceScale))
      const texScale = Math.min(TEXTURE_SCALE, TEXTURE_MAX_W / cssW)
      texture.width = Math.max(1, Math.round(cssW * texScale))
      texture.height = Math.max(1, Math.round(cssH * texScale))
    }

    /** 量一次坡度分布：亮线 = 最陡的那 SLOPE_LO_Q 以上、到 SLOPE_HI_Q 满亮。
     *  阈值不能写死——整屏只有几个波长，各组波的相位是同步的，时而对齐时而错开，坡度的整体大小随时间差两三倍 */
    const measureSlope = (snap: boolean): void => {
      samples.length = 0
      for (let j = 0; j < SLOPE_GRID_H; j++) {
        for (let i = 0; i < SLOPE_GRID_W; i++) {
          samples.push(fieldSlope(((i + 0.5) * cssW * PATTERN_K) / SLOPE_GRID_W, ((j + 0.5) * cssH * PATTERN_K) / SLOPE_GRID_H, sim))
        }
      }
      samples.sort((a, b) => a - b)
      const at = (p: number): number => samples[Math.min(samples.length - 1, Math.floor(p * samples.length))]
      const k = snap ? 1 : 0.4
      slopeLo += (at(SLOPE_LO_Q) - slopeLo) * k
      slopeHi += (at(SLOPE_HI_Q) - slopeHi) * k
    }

    const spawnDrop = (x: number, y: number, amp: number): void => {
      const i = (nextDrop % DROP_SLOTS) * 4
      nextDrop++
      drops[i] = x
      drops[i + 1] = y
      drops[i + 2] = sim
      drops[i + 3] = amp
    }

    /** 画一帧 → 搬进显示画布（设备像素）和纹理副本（1 纹素 / CSS px）→ 整幅发布 */
    const draw = (): void => {
      if (!program) return
      gl.viewport(0, 0, source.width, source.height)
      gl.useProgram(program)
      gl.uniform2f(uniforms.uSize, source.width, source.height)
      gl.uniform2f(uniforms.uOrigin, originX, originY)
      gl.uniform1f(uniforms.uDpr, sourceScale)
      gl.uniform1f(uniforms.uTime, sim)
      gl.uniform2f(uniforms.uSlope, slopeLo, slopeHi)
      gl.uniform4fv(uniforms.uDrop, drops)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      dctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      tctx.drawImage(source, 0, 0, texture.width, texture.height)
      rev++
      publishSceneFrame({
        canvas: texture,
        key: `scene:${session}:${rev}`,
        dirty: [{ left: 0, top: 0, right: cssW, bottom: cssH }]
      })
    }

    const step = (now: number) => {
      raf = 0
      if (disposed || document.hidden) return
      raf = requestAnimationFrame(step)
      // 环境总闸：冻结 = 跳过作画但保持排帧（关闸下一帧自动恢复，循环不死）
      if (ambientFrozen()) {
        last = now
        return
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      if (!hold) {
        sim += dt
        spawnIn -= dt
        if (spawnIn <= 0) {
          spawnDrop(
            cssW * (0.08 + Math.random() * 0.84),
            cssH * (0.1 + Math.random() * 0.8),
            0.65 + Math.random() * 0.35
          )
          spawnIn = DROP_MIN + -Math.log(1 - Math.random()) * DROP_MEAN
        }
      }
      if (rev % SLOPE_EVERY === 0) measureSlope(rev === 0)
      draw()
    }

    const wake = (): void => {
      if (reduced) return
      if (raf === 0 && !disposed && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(step)
      }
    }

    /** 指针按下：在按点落一圈（落在玻璃底下——正好看得出折射） */
    const onPointerDown = (event: PointerEvent): void => {
      if (!reduced) spawnDrop(event.clientX, event.clientY, POINTER_DROP)
    }

    const onLost = (event: Event): void => {
      event.preventDefault()
      cancelAnimationFrame(raf)
      raf = 0
    }
    const onRestored = (): void => {
      if (initGL()) wake()
    }

    if (import.meta.env.DEV) {
      const debug = window as unknown as Record<string, unknown>
      debug.__rippleDrop = (x: number, y: number, amp = 1): void => spawnDrop(x, y, amp)
      debug.__rippleHold = (on: boolean): void => {
        hold = on
      }
      debug.__rippleSeek = (t: number): void => {
        sim = t
      }
      debug.__rippleState = (): string =>
        JSON.stringify({
          rev,
          sim: +sim.toFixed(2),
          slope: [+slopeLo.toFixed(3), +slopeHi.toFixed(3)],
          drops: drops.filter((v, i) => i % 4 === 3 && v > 0).length,
          published: readSceneFrame()?.key ?? null
        })
    }

    fit()
    if (!initGL()) return undefined
    measureSlope(true)
    if (reduced) {
      // 系统要求减少动效：一张静帧，不排帧、不落波纹
      draw()
    } else {
      draw()
      wake()
    }
    const ro = new ResizeObserver(() => {
      fit()
      draw()
      wake()
    })
    ro.observe(canvas)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('pointerdown', onPointerDown, true)
    source.addEventListener('webglcontextlost', onLost)
    source.addEventListener('webglcontextrestored', onRestored)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('pointerdown', onPointerDown, true)
      source.removeEventListener('webglcontextlost', onLost)
      source.removeEventListener('webglcontextrestored', onRestored)
      if (import.meta.env.DEV) {
        const debug = window as unknown as Record<string, unknown>
        delete debug.__rippleDrop
        delete debug.__rippleHold
        delete debug.__rippleSeek
        delete debug.__rippleState
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      // 只摘自己发布的那一帧（换主题时新场景 / 新图片可能已经接手）
      if (readSceneFrame()?.key.startsWith(`scene:${session}:`)) publishSceneFrame(null)
    }
  }, [HOT_BUILD])

  return <canvas ref={canvasRef} className="scene-backdrop scene-backdrop--ripple" aria-hidden="true" />
}
