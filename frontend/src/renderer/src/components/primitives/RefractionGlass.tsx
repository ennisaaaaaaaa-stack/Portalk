import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { TOKENS_REV_EVENT } from '../../design-system/accentHue'
import { readSceneFrame, sceneOf, sceneTouches, SCENE_PAD_PANEL, type SceneFrame } from '../../design-system/backdropScene'
import { BACKDROP_SOLVED_EVENT } from '../../design-system/backdropLum'

/**
 * 折射玻璃（react-bits GlassSurface WebGL 路径移植，2026-11-22）：
 * 背景作为纹理进 shader——边缘按位移图透镜折射（RGB 三通道偏移=色散）、
 * 中心平坦清晰、shader 内高斯雾化（uSpread）+ 饱和度矩阵 + mipmap LOD。
 * 签名比对按需重绘（无常驻作画）；背景源 = --orbit-background-image token
 * （换背景自动跟随，背景亮度 alpha 进 shader 补偿）；WebGL 失败回落 frost。
 * 用户判词（2026-11-22）：压暗纱显脏已撤，色散保留，文字走 scrim 不走罩纱。
 * 两个出口：
 * - RefractionCanvas：absolute 内嵌画布层（塞进各面板已有的蒙版玻璃 div，
 *   蒙版自动裁形；frost 层用 .is-refraction::before { display:none } 下线）
 * - RefractionGlass：容器封装（composer 用；子元素 display:contents 不打断布局）
 * 移植自 react-bits GlassSurface (MIT, github.com/DavidHDev/react-bits)。
 */

/** 构建标记：模块每次（热）求值都是一个全新的字符串（随机后缀），放进绘制 effect 的依赖。
 *  React 的 Fast Refresh 只重渲染、不重跑依赖没变的 effect（react-dom 19.3 只给 class 组件标重挂载）——
 *  没有它，文件热更新后页面上挂着的组件函数已经是新的，跑着的绘制循环还是上一版闭包（2026-11-28 实测，
 * 不用 Symbol：React 开发版比较依赖时会把依赖数组拼成字符串（长度变化的警告分支），Symbol 一拼就抛异常、
 * 整棵树被卸载（2026-11-29 真窗白屏实锤）
 * 换成新组件函数的那一刻标记就变，effect 当即用新闭包重跑；生产构建里无感 */
const HOT_BUILD = `RefractionGlass build ${Math.random().toString(36).slice(2)}`

export interface RefractionGlassProps extends React.HTMLAttributes<HTMLDivElement> {
  children?: ReactNode
  className?: string
  style?: CSSProperties
  /** 位移图的圆角几何（map 编码用；容器圆角由 CSS border-radius 驱动，canvas inherit） */
  radius?: number
  /** shader 内高斯雾化强度（px）；0 = 纯折射无雾化——现档全 0（2026-12-02 用户「能不能把玻璃组件的高斯模糊效果去掉
   *  只保留液化效果，我看看清晰度还行不行」；此前面板 3 / composer 8） */
  displace?: number
  /** 边缘折射强度（负=向内收） */
  distortionScale?: number
  /** RGB 色散偏移（像素） */
  redOffset?: number
  greenOffset?: number
  blueOffset?: number
  /** 饱和（0=灰，1=原色；旧 frost 配方档 1.22） */
  saturation?: number
  /** 位移图边缘软化（feGaussianBlur px，边框折射带宽） */
  borderWidth?: number
  /** 位移图内部平移档（0..100） */
  brightness?: number
  /** 位移图内部透明度（0..1） */
  opacity?: number
  /** 位移场深（布局 px；最深到维度的一半） */
  meniscus?: number
  /** 倒角受光层（透传给画布层；容器自己的内阴影栈照旧） */
  frame?: boolean
}

export const VERT = `#version 300 es
in vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`

export const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uBackdrop;
uniform sampler2D uMap;
uniform vec2 uCanvas;
uniform vec2 uSize;
uniform vec2 uOrigin;
uniform vec2 uStep;
uniform vec3 uScale;
uniform ivec2 uChannel;
uniform float uSpread;
uniform float uLod;
uniform float uRadius;
uniform float uBand;
uniform float uSaturation;
uniform float uAlpha;
uniform vec3 uTint;
uniform float uTintK;
uniform vec3 uStainA;
uniform vec3 uStainB;
uniform float uStainK;
uniform float uSparkle;
uniform float uSparkleLod;
uniform float uFringe;
uniform vec2 uView;
uniform vec2 uBox;
uniform float uCut;
uniform float uOpacity;
uniform float uBandClear;
uniform float uBandSat;
uniform float uSlab;
uniform float uFringeSoft;
uniform float uLift;
uniform float uSeeK;
out vec4 outColor;

/** 圆角矩形有符号距离（< 0 在内）：共享画布的裁形用 */
float sdRound(vec2 p) {
  vec2 hf = uSize * 0.5;
  float rad = min(uRadius, min(hf.x, hf.y));
  vec2 q = abs(p - hf) - (hf - vec2(rad));
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - rad;
}

/** 平滑边缘剖面：离边 dist → 在场深 depth 内由 1 降到 0（smootherstep，两端导数为 0——没有「带」的内边界） */
float edgeProfile(float dist, float depth) {
  float t = clamp(dist / max(depth, 1.0), 0.0, 1.0);
  return 1.0 - t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

/** 位移场（2026-12-02 用户「位移液化看起来很生硬 像直线弯折」→ ReactBits 参考图 distortionScale −80 / borderWidth 0.15
 *  「它材质是通透没有模糊的，但这不损害它有玻璃的体积感」）：不再是等宽的窄弯月面，而是可分的平滑透镜场——
 *  横向 = 左右两条边缘剖面之差、竖向 = 上下两条之差，场深 uBand（px，最深到维度的一半：面板 110、气泡半短边）。
 *  剖面横跨大半个面板、两端导数为 0，内容是被缓缓「揉」进去的，不是在一条线上折一下。
 *  可分（不用法线）是为了窄面板：左右两场重叠时法线会在中线上翻向、拉出一道缝。
 *  uSlab = 1（面板）：竖向一律「从下方取样」（厚板折射：顶边卷自己的内部 = 厚玻璃的上倒角，其余边吸斜下方）；
 *  uSlab = 0（气泡）：四边对称向外吸。量纲同以前：边上 |分量| = 0.5，乘 uScale 得纹素；m = 场强 0..1 */
vec2 fieldOf(vec2 p, float band, out float m) {
  vec2 depth = min(uSize * 0.5, vec2(band));
  float lx = edgeProfile(p.x, depth.x);
  float rx = edgeProfile(uSize.x - p.x, depth.x);
  float ty = edgeProfile(p.y, depth.y);
  float by = edgeProfile(uSize.y - p.y, depth.y);
  vec2 dir = mix(vec2(lx - rx, ty - by), vec2(lx - rx, -(ty + by)), uSlab);
  m = 2.0 * max(abs(dir.x), abs(dir.y));
  return dir * 0.5;
}

/** 透镜场（场深 uBand） */
vec2 field(vec2 p, out float m) {
  return fieldOf(p, uBand, m);
}

vec4 bend(vec2 p) {
  // 位移 = field() × uScale（负 → 采样外侧，与 ReactBits 同向）。位移图（uMap）只剩散光保真那段拿它当边缘 mask 用
  float m = 0.0;
  vec2 shift = field(p, m);
  vec2 base = uOrigin + p * uStep;
  vec4 red = textureLod(uBackdrop, base + shift * uScale.r * uStep, uLod);
  // 色散副本柔化：绿 / 蓝比红多吸的那两截副本各多取 uFringeSoft 档 mip——亮部穿过边缘时不再是三颗分开的
  // RGB 点，而是晕开的彩边（2026-12-02 用户参考图「柔和的边缘弯折」）。只糊副本，红通道的主体清晰度不变
  vec4 green = textureLod(uBackdrop, base + shift * uScale.g * uStep, uLod + uFringeSoft);
  vec4 blue = textureLod(uBackdrop, base + shift * uScale.b * uStep, uLod + uFringeSoft * 2.0);
  return vec4(red.r, green.g, blue.b, (red.a + green.a + blue.a) / 3.0);
}

void main() {
  // 块内坐标 = 画布内 CSS 像素（uView = 画布的 CSS 尺寸）− 本块原点（uBox）；单块画布 uBox = 0、uView = uSize
  vec2 p = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uCanvas * uView - uBox;
  vec4 color = vec4(0.0);
  if (uSpread < 0.05) {
    color = bend(p);
  } else if (uSpread < 2.0) {
    // 小雾（夜幕流星这类没有颗粒可压的场景，2026-12-04）：3×3 核就够——9 次采样。玻璃在场景下逐帧重画，
    // 5×5 的 25 次采样是大面板最重的一笔
    float total = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 offset = vec2(float(i), float(j)) * uSpread * 1.2;
        float weight = exp(-dot(offset, offset) / (2.0 * uSpread * uSpread));
        color += bend(p + offset) * weight;
        total += weight;
      }
    }
    color /= total;
  } else {
    float total = 0.0;
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        vec2 offset = vec2(float(i), float(j)) * uSpread * 0.8;
        float weight = exp(-dot(offset, offset) / (2.0 * uSpread * uSpread));
        color += bend(p + offset) * weight;
        total += weight;
      }
    }
    color /= total;
  }
  vec3 rgb = color.a > 0.0 ? color.rgb / color.a : vec3(0.0);
  // 灰不染色（2026-12-03 用户「灰色背景有点泛蓝」）：加饱和只给有彩度的像素——蓝灰壁纸（星坠云漪主色 106 120 144，
  // 色度 0.11）进了玻璃被放大两成就读作「泛蓝」。门控 = 像素色度（max − min）0.10 → 0.26 平滑过闸：
  // 灰 ≈ 0、彩色底（冰河 0.54）≈ 1；色散彩边自带色度，照常吃加饱和；暗星野内部色度本来就低，加了也看不见
  float chroma = max(max(rgb.r, rgb.g), rgb.b) - min(min(rgb.r, rgb.g), rgb.b);
  float satGate = smoothstep(0.10, 0.26, chroma);
  float s = 1.0 + (uSaturation - 1.0) * satGate;
  mat3 tone = mat3(
    0.213 + 0.787 * s, 0.213 - 0.213 * s, 0.213 - 0.213 * s,
    0.715 - 0.715 * s, 0.715 + 0.285 * s, 0.715 - 0.715 * s,
    0.072 - 0.072 * s, 0.072 - 0.072 * s, 0.072 + 0.928 * s
  );
  vec3 base = clamp(tone * rgb, 0.0, 1.0);
  vec3 dispersed = rgb;
  // 边带（弯月面那圈）：① 透色放宽——钴蓝形态整体 rgb *= mix(1, 深钴蓝, k) 把色散边一起乘成钴蓝（2026-12-02 用户
  // 「暗色比亮色是不是更饱和一点？就这个色散」「蓝色那个底不色散」）：倒角是清玻璃，按 uBandClear 在边带里少乘；
  // ② 加饱和——弯月面把三通道错位压扁，彩边本来就细，按 uBandSat 把边带的色度提上来（暗底透色 k = 0，① 不起作用）
  float bm = 0.0;
  field(p, bm);
  // 清玻璃带比透镜带窄，宽度跟着尺寸走：窄条（输入坞这类矮件）按短边的 20%——场深盖满全高，按透镜带放宽 = 整条透出来，
  // 亮冰面正好压在打字区（2026-12-03 亮底实拍；30% 时上下各 14px 在白冰底上读作描了一圈白边）；大面板放到短边的 45%
  // （上限 = 场深 × 1.75）。都按 20% 那档时左栏是一圈亮框包着一块平的深钴蓝内矩形，过渡只有 30 多像素
  // （2026-12-03 用户「中间比边缘深很多、过渡不柔和、明显的内圈长方形」）→ 铺开成从边缘向中心缓慢加深的暗角
  float shortSide = min(uSize.x, uSize.y);
  float clearBand = shortSide * mix(0.2, 0.45, smoothstep(60.0, 160.0, shortSide));
  float cm = 0.0;
  fieldOf(p, min(uBand * 1.75, clearBand), cm);
  // 透光增强（uSeeK，缺省 1 = 关；2026-12-05 用户「蓝玻璃太实心啦……在保证字体清晰的前提下通透一点」）：深色玻璃体要把
  // 纸白字兜住，乘色的强度降不下来，「透」只能靠让背景的结构更显——背景相对素底的明暗差按指数放大（参考亮度 0.94 ≈
  // 晨光水纹的素底）：水纹线在玻璃里成了更深的蓝纹、光斑更亮、涟漪环扫过时是一道亮弧。字底的明暗只在「变深」这一侧不受影响
  float seeGain = uSeeK > 1.0 ? clamp(pow(dot(base, vec3(0.2126, 0.7152, 0.0722)) / 0.94, uSeeK - 1.0), 0.0, 1.22) : 1.0;
  rgb = base * seeGain * uAlpha * mix(vec3(1.0), uTint, uTintK * (1.0 - uBandClear * cm));
  rgb = mix(vec3(dot(rgb, vec3(0.2126, 0.7152, 0.0722))), rgb, 1.0 + uBandSat * bm * satGate);
  // 散光保真：乘法加深把网点/星芒/细浪线这些高频亮点一并压平（整块玻璃读作单色平板）。
  // 把未模糊采样里高于模糊底的正细节按 uSparkle 加回去——高频亮点重新在玻璃上闪。
  // 只在深底区生效（mask）：亮斑区的字底已经贴着对比度下限，不加光
  if (uSparkle > 0.0) {
    // 保真采样的清晰度（uSparkleLod）：比玻璃自身的模糊浅几个 mip 档。2 = 网点级锐点——锐点会把
    // 液化的糊感戳破，亮色玻璃读作「蒙层 + 网点」而不是暗色那种平滑的液态磨砂；越小越柔
    vec4 sharp = textureLod(uBackdrop, uOrigin + p * uStep, max(uLod - uSparkleLod, 0.0));
    vec3 hi = sharp.a > 0.0 ? clamp(tone * (sharp.rgb / sharp.a), 0.0, 1.0) : vec3(0.0);
    float mask = 1.0 - smoothstep(0.5, 0.8, dot(base, vec3(0.2126, 0.7152, 0.0722)));
    rgb += max(hi - base, vec3(0.0)) * (uSparkle * mask) * uAlpha;
    // 边缘色散复原：三通道错位采样在折射带里产生的红/青彩边，同样被逐通道乘法压平。
    // 取「错位色 − 未错位色」的纯色度分量（去亮度，免得把两档模糊的差当噪声加进去）加回。
    // 只在折射带有值：位移图的偏移量做边缘 mask，中心恒为零。强度单独走 uFringe：
    // 同样大的色度差落在深钴蓝上比落在亮底上艳得多（用户「比深色背景版本更艳」），
    // 按原强度加回会抢戏
    vec4 map = texture(uMap, clamp(p / uSize, 0.0, 1.0));
    float edge = smoothstep(0.0, 0.1, length(vec2(map.r, map.g) - 0.5));
    vec3 straight = textureLod(uBackdrop, uOrigin + p * uStep, uLod + 1.0).rgb;
    vec3 diff = tone * (dispersed - straight);
    rgb += (diff - vec3(dot(diff, vec3(0.2126, 0.7152, 0.0722)))) * (uFringe * edge) * uAlpha;
  }
  // 染色（--orbit-glass-stain-a/b/k）：乘法加深只能压暗/脱饱和，改不了色相（蓝天 × 玫 = 灰紫）。
  // 嫩色底图 × 白字模版下，在磨砂折射之上盖一层设计指定的颜色（source-over）：面板色由 token 定、
  // 不由底图定；折射边缘 / 散光在染色层之下按比例透出。k = 0 恒等；a → b 自上而下微斜渐变（厚度感）
  if (uStainK > 0.0) {
    float t = clamp(0.2 * (p.x / max(uSize.x, 1.0)) + 0.8 * (p.y / max(uSize.y, 1.0)), 0.0, 1.0);
    rgb = mix(rgb, mix(uStainA, uStainB, t), uStainK);
  }
  // 玻璃本体（--orbit-glass-lift，2026-12-04 用户「不然玻璃件看起来就是纯黑」）：纯黑底的场景里背景没有内容，
  // 玻璃 = 纯黑，看不出「有块玻璃」。给一层极淡的烟色，上面略亮（光从上来）——材质的存在感不靠流星。0 = 关
  float sheen = 1.0 - 0.6 * clamp(0.35 * p.x / max(uSize.x, 1.0) + 0.65 * p.y / max(uSize.y, 1.0), 0.0, 1.0);
  rgb += uLift * sheen * vec3(0.8, 0.87, 1.0);
  rgb = clamp(rgb, 0.0, 1.0);
  // 共享覆盖画布（RefractionOverlay）没人替它裁圆角 / 淡出：uCut = 1 时按圆角矩形 SDF 自己裁边；uOpacity 跟宿主的 opacity
  float a = color.a * uOpacity;
  if (uCut > 0.5) a *= 1.0 - smoothstep(-0.75, 0.75, sdRound(p));
  outColor = vec4(rgb * a, a);
}`

export const CHANNELS: Record<string, number> = { R: 0, G: 1, B: 2, A: 3 }

/** 玻璃 token 快照（每 tick 重读：实窗内联改即刻生效）。RefractionCanvas 与共享覆盖画布 RefractionOverlay 同一份口径 */
export interface GlassTokens {
  /** --orbit-background-alpha：shader 内的补偿乘子 */
  alpha: number
  /** 透色色调（R G B）/ 强度 k（钴蓝形态：同色相乘法加深；k = 0 恒等） */
  tint: string
  tintK: number
  /** 散光保真强度 / 采样清晰度、钴蓝形态的边缘色散复原强度（均默认关） */
  sparkle: number
  sparkleLod: number
  fringe: number
  /** 色散档：绿 +k / 蓝 +2k 个底图纹素，叠在组件自带的通道偏移上 */
  disperse: number
  /** 雾宽（px，全局 --orbit-glass-blur）：叠在组件自带的 displace 上 */
  blur: number
  /** 位移量 / 场深（面板：--orbit-glass-scale / -depth；气泡：--orbit-glass-bubble-scale / -depth）：
   *  非零就压过组件 prop 的 distortionScale / meniscus（七十一 / 七十二轮的调参浮窗写的就是这些，浮窗七十三轮撤了） */
  scale: number
  depth: number
  bubbleScale: number
  bubbleDepth: number
  /** 色散副本柔化（绿 / 蓝副本各多取的 mip 档 × 1 / × 2） */
  fringeSoft: number
  /** 边带透色放宽 / 加饱和 */
  bandClear: number
  bandSat: number
  /** 染色（source-over 盖色；k = 0 关） */
  stainA: string
  stainB: string
  stainK: number
  /** 位移场形态（--orbit-glass-slab）：1 = 厚板（竖向一律从下方取样，面板出厂档）、0 = 对称弯月面（气泡那种）。
   *  夜幕流星场景的面板也走 0——厚板场在纯黑底上把一条细流星拽得拐弯（2026-12-04 用户「穿过玻璃组件的时候
   *  流星的轨道就会偏转得非常厉害，气泡没有这个问题」） */
  slab: number
  /** 玻璃本体（--orbit-glass-lift）：加在折射结果上的那层极淡烟色，0 = 关 */
  lift: number
  /** 透光增强指数（--orbit-glass-see-k）：1 = 关；> 1 把背景相对素底的明暗差按指数放大（见 FRAG） */
  seeK: number
  /** 蓝玻璃的 shader 乘色（--orbit-blue-tint / -k，tokens.css 场景段）+ 它的透光增强（--orbit-blue-see-k）。
   *  Agent 泡走 RefractionOverlay 的逐泡覆写，大面浮层（设置 / 合并转发记录）走 SheetRefraction；没写 = 这种主题没有蓝玻璃 */
  blueTint: string
  blueTintK: number
  blueSeeK: number
  /** 大面浮层那一档（--orbit-blue-sheet-*）：整面铺开时同色比小气泡更显，体色单独配；没写 = 沿用气泡那份 */
  blueSheetTint: string
  blueSheetTintK: number
  blueSheetSeeK: number
}

/** 保真采样清晰度（mip 档）：token 缺失 / 非法回 2（= 原档，网点级锐点） */
function readSparkleLod(raw: string): number {
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) && value >= 0 ? value : 2
}

export function readGlassTokens(cs: CSSStyleDeclaration = getComputedStyle(document.documentElement)): GlassTokens {
  return {
    alpha: Number(cs.getPropertyValue('--orbit-background-alpha')) || 1,
    tint: cs.getPropertyValue('--orbit-glass-tint').trim(),
    tintK: Number(cs.getPropertyValue('--orbit-glass-tint-k')) || 0,
    sparkle: Number(cs.getPropertyValue('--orbit-glass-sparkle')) || 0,
    fringe: Number(cs.getPropertyValue('--orbit-glass-fringe')) || 0,
    disperse: Number(cs.getPropertyValue('--orbit-glass-disperse')) || 0,
    blur: Number(cs.getPropertyValue('--orbit-glass-blur')) || 0,
    scale: Number(cs.getPropertyValue('--orbit-glass-scale')) || 0,
    depth: Number(cs.getPropertyValue('--orbit-glass-depth')) || 0,
    bubbleScale: Number(cs.getPropertyValue('--orbit-glass-bubble-scale')) || 0,
    bubbleDepth: Number(cs.getPropertyValue('--orbit-glass-bubble-depth')) || 0,
    fringeSoft: Number(cs.getPropertyValue('--orbit-glass-fringe-soft')) || 0,
    bandClear: Number(cs.getPropertyValue('--orbit-glass-band-clear')) || 0,
    bandSat: Number(cs.getPropertyValue('--orbit-glass-band-sat')) || 0,
    sparkleLod: readSparkleLod(cs.getPropertyValue('--orbit-glass-sparkle-lod')),
    stainA: cs.getPropertyValue('--orbit-glass-stain-a').trim(),
    stainB: cs.getPropertyValue('--orbit-glass-stain-b').trim(),
    stainK: Number(cs.getPropertyValue('--orbit-glass-stain-k')) || 0,
    slab: cs.getPropertyValue('--orbit-glass-slab').trim() === '0' ? 0 : 1,
    lift: Number(cs.getPropertyValue('--orbit-glass-lift')) || 0,
    seeK: Number(cs.getPropertyValue('--orbit-glass-see-k')) || 1,
    blueTint: cs.getPropertyValue('--orbit-blue-tint').trim(),
    blueTintK: Number(cs.getPropertyValue('--orbit-blue-tint-k')) || 0,
    blueSeeK: Number(cs.getPropertyValue('--orbit-blue-see-k')) || 1,
    blueSheetTint: cs.getPropertyValue('--orbit-blue-sheet-tint').trim() || cs.getPropertyValue('--orbit-blue-tint').trim(),
    blueSheetTintK: Number(cs.getPropertyValue('--orbit-blue-sheet-tint-k')) || Number(cs.getPropertyValue('--orbit-blue-tint-k')) || 0,
    blueSheetSeeK: Number(cs.getPropertyValue('--orbit-blue-sheet-see-k')) || Number(cs.getPropertyValue('--orbit-blue-see-k')) || 1
  }
}

/** 背景源（token url，cover/center 与 .app-backdrop 同语法）；没设、或既不是站内路径也不是本页建的 blob URL → 空串。
 *  blob = 设置里导入的自定义背景（2026-12-04 起；此前只认站内路径，自定义图从来进不了折射，走的是 CSS 冰霜兜底） */
export function readBackdropUrl(cs: CSSStyleDeclaration = getComputedStyle(document.documentElement)): string {
  const raw = (cs.getPropertyValue('--orbit-background-image') || '').trim()
  const url = raw.replace(/^url\(|\)$/g, '').replace(/['"]/g, '')
  return url.startsWith('/') || url.startsWith('blob:') ? url : ''
}

interface GLBundle {
  gl: WebGL2RenderingContext
  program: WebGLProgram
  uniforms: Record<string, WebGLUniformLocation | null>
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
  backdropTexture: WebGLTexture
  mapTexture: WebGLTexture
  mapContext: CanvasRenderingContext2D
  mapCanvas: HTMLCanvasElement
}

const compile = (gl: WebGL2RenderingContext): GLBundle | null => {
  const make = (type: number, source: string) => {
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true) return shader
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
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    gl.deleteProgram(program)
    return null
  }
  const uniforms: Record<string, WebGLUniformLocation | null> = {}
  for (const name of ['uBackdrop', 'uMap', 'uCanvas', 'uSize', 'uOrigin', 'uStep', 'uScale', 'uChannel', 'uSpread', 'uLod', 'uRadius', 'uBand', 'uSaturation', 'uAlpha', 'uTint', 'uTintK', 'uStainA', 'uStainB', 'uStainK', 'uSparkle', 'uSparkleLod', 'uFringe', 'uView', 'uBox', 'uCut', 'uOpacity', 'uBandClear', 'uBandSat', 'uSlab', 'uFringeSoft', 'uLift', 'uSeeK']) {
    uniforms[name] = gl.getUniformLocation(program, name)
  }
  const vao = gl.createVertexArray()
  const buffer = gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const makeTexture = () => {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    return texture
  }
  const mapCanvas = document.createElement('canvas')
  const mapContext = mapCanvas.getContext('2d')
  if (!vao || !buffer || !mapContext) return null
  return {
    gl,
    program,
    uniforms,
    vao,
    buffer,
    backdropTexture: makeTexture(),
    mapTexture: makeTexture(),
    mapContext,
    mapCanvas
  }
}

/** 位移图（SVG data-url）：红蓝梯度 difference 混合 + 内矩形软化——边缘折射、中心平坦 */
function buildDisplacementMap(w: number, h: number, radius: number, borderWidth: number, brightness: number, opacity: number, blur: number, uid: string): string {
  const edge = Math.min(w, h) * (borderWidth * 0.5)
  const svg = `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="rg${uid}" x1="100%" y1="0%" x2="0%" y2="0%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="red"/>
        </linearGradient>
        <linearGradient id="bg${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="blue"/>
        </linearGradient>
        <filter id="sf${uid}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">
          <feGaussianBlur stdDeviation="${blur}"/>
        </filter>
      </defs>
      <rect width="${w}" height="${h}" fill="black"/>
      <rect width="${w}" height="${h}" rx="${radius}" fill="url(#rg${uid})"/>
      <rect width="${w}" height="${h}" rx="${radius}" fill="url(#bg${uid})" style="mix-blend-mode: difference"/>
      <rect x="${edge}" y="${edge}" width="${w - edge * 2}" height="${h - edge * 2}" rx="${radius}" fill="hsl(0 0% ${brightness}% / ${opacity})" filter="url(#sf${uid})"/>
    </svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export interface RefractionCanvasProps {
  /** WebGL 失败/上下文丢失回调（容器据此切 frost 回落） */
  onFailed?: () => void
  className?: string
  style?: CSSProperties
  radius?: number
  displace?: number
  distortionScale?: number
  redOffset?: number
  greenOffset?: number
  blueOffset?: number
  saturation?: number
  borderWidth?: number
  brightness?: number
  opacity?: number
  /** 位移场深（布局 px；最深到维度的一半）：边缘剖面由 1 降到 0 的距离——大面板上横跨大半个面板，弯折才柔和 */
  meniscus?: number
  /** 倒角受光层（ReactBits __frame 同构）：画布是替换元素、内阴影画不上去，单独铺一层贴边亮线 + 柔光晕 */
  frame?: boolean
  /** 蓝玻璃浮层（2026-12-05，SheetRefraction 用）：体色改由 shader 乘根上的 --orbit-blue-tint（同 Agent 泡），
   *  倒角几乎不放宽（浮窗四边都贴着字，清玻璃带留给 CSS 的边光去画）。WebGL 拿不到画布就不挂，宿主走 CSS 渐变体 */
  blueSheet?: boolean
}

/** 折射画布层：absolute 内嵌（inset:0），塞进蒙版容器即自动裁形；自量尺寸按需重绘 */
export function RefractionCanvas({
  onFailed,
  className,
  style,
  radius = 18,
  displace = 0,
  meniscus = 110,
  distortionScale = -90,
  redOffset = 0,
  greenOffset = 8,
  blueOffset = 16,
  saturation = 1.1,
  borderWidth = 0.07,
  brightness = 50,
  opacity = 0.93,
  frame = true,
  blueSheet = false
}: RefractionCanvasProps): React.JSX.Element | null {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const [tokensRev, setTokensRev] = useState(0)
  useEffect(() => {
    const onRev = () => setTokensRev((v) => v + 1)
    window.addEventListener(TOKENS_REV_EVENT, onRev)
    return () => window.removeEventListener(TOKENS_REV_EVENT, onRev)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    })
    const bundle = gl ? compile(gl) : null
    if (!gl || !bundle) {
      setFailed(true)
      onFailed?.()
      return undefined
    }
    const { gl: glc, program, uniforms, vao, buffer, backdropTexture, mapTexture, mapContext, mapCanvas } = bundle

    const uid = Math.random().toString(36).slice(2, 8)
    /** viewport = 背景与视口 1:1 对位（场景画布）；false = 图片 cover/center */
    const picture = { key: '', width: 0, height: 0, mipmapped: false, ready: false, viewport: false }
    const map = { url: '', ready: false, sig: '' }
    const backdrop = new Image()
    let frame = 0
    let drawn = ''

    const loadMap = (url: string) => {
      map.url = url
      const image = new Image()
      image.onload = () => {
        if (map.url !== url) return
        const ratio = Math.min(2, window.devicePixelRatio || 1)
        const w = canvas.offsetWidth
        const h = canvas.offsetHeight
        mapCanvas.width = Math.max(1, Math.round(w * ratio))
        mapCanvas.height = Math.max(1, Math.round(h * ratio))
        mapContext.clearRect(0, 0, mapCanvas.width, mapCanvas.height)
        mapContext.drawImage(image, 0, 0, mapCanvas.width, mapCanvas.height)
        glc.bindTexture(glc.TEXTURE_2D, mapTexture)
        glc.texImage2D(glc.TEXTURE_2D, 0, glc.RGBA, glc.RGBA, glc.UNSIGNED_BYTE, mapCanvas)
        map.ready = true
        drawn = ''
      }
      image.src = url
    }

    /** 位移图签名：容器尺寸/参数变了才重建 */
    const rebuildMapIfNeeded = () => {
      const w = canvas.offsetWidth
      const h = canvas.offsetHeight
      const sig = `${w}x${h}|${radius}|${borderWidth}|${brightness}|${opacity}|${Math.max(10, displace * 2)}`
      if (map.sig === sig) return
      map.sig = sig
      loadMap(buildDisplacementMap(w, h, radius, borderWidth, brightness, opacity, Math.max(10, displace * 2), uid))
    }

    /** 传纹理：图片（cover/center 铺满窗口）或场景画布（与视口 1:1 对位，design-system/backdropScene） */
    const uploadBackdrop = (source: HTMLImageElement | HTMLCanvasElement, viewport: boolean) => {
      glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
      glc.texImage2D(glc.TEXTURE_2D, 0, glc.RGBA, glc.RGBA, glc.UNSIGNED_BYTE, source)
      glc.generateMipmap(glc.TEXTURE_2D)
      glc.texParameteri(glc.TEXTURE_2D, glc.TEXTURE_MIN_FILTER, glc.LINEAR_MIPMAP_LINEAR)
      picture.width = source instanceof HTMLImageElement ? source.naturalWidth : source.width
      picture.height = source instanceof HTMLImageElement ? source.naturalHeight : source.height
      picture.viewport = viewport
      picture.mipmapped = true
      picture.ready = picture.width > 0
    }

    /** 背景源解析：token url → Image（cover/center，与 .app-backdrop 同语法）；
     *  alpha 旋钮（--orbit-background-alpha）作为 shader 补偿一并读出；
     *  染色（--orbit-glass-stain-a/b/k，主题预设写；k 缺省 0 = 关，面板色仍由底图乘暗决定）
     *  同乘透色色调（--orbit-glass-tint / -k，backdropLum 按实测亮度写；k=0 恒等）
     *  与散光保真强度（--orbit-glass-sparkle，0=关）、保真采样清晰度（--orbit-glass-sparkle-lod，mip 档）、
     *  边缘色散强度（--orbit-glass-fringe，0=关）、色散档（--orbit-glass-disperse：绿 +k / 蓝 +2k 个底图纹素，
     *  叠在组件自带的通道偏移上） */
    const resolveBackdrop = (scene: SceneFrame | null): GlassTokens | null => {
      // 场景主题（流星背景）：背景是活画布，不走图片
      if (scene) return readGlassTokens()
      const url = readBackdropUrl()
      if (!url) return null
      if (backdrop.src.endsWith(url) && backdrop.complete && backdrop.naturalWidth > 0) {
        return readGlassTokens()
      }
      backdrop.onload = () => {
        picture.key = ''
      }
      backdrop.src = url
      return readGlassTokens()
    }
    const tintTriplet = (raw: string): [number, number, number] => {
      const parts = raw.split(/\s+/).map(Number)
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return [255, 255, 255]
      return [parts[0] / 255, parts[1] / 255, parts[2] / 255]
    }

    /** 本帧取景：画布尺寸 + 背景铺法 + 签名。图片 = cover/center（与 .app-backdrop 同语法）；
     *  场景画布 = 与视口 1:1 对位（design-system/backdropScene） */
    const viewOf = (src: GlassTokens, box: DOMRect) => {
      const layoutW = canvas.offsetWidth
      const layoutH = canvas.offsetHeight
      const winW = window.innerWidth
      const winH = window.innerHeight
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const cover = picture.viewport ? 1 : Math.max(winW / picture.width, winH / picture.height)
      const contentW = picture.viewport ? winW : picture.width * cover
      const contentH = picture.viewport ? winH : picture.height * cover
      const contentX = picture.viewport ? 0 : (winW - contentW) / 2
      const contentY = picture.viewport ? 0 : (winH - contentH) / 2
      const width = Math.max(1, Math.round(layoutW * ratio))
      const height = Math.max(1, Math.round(layoutH * ratio))
      const scaleX = box.width / layoutW
      const scaleY = box.height / layoutH
      return {
        ratio,
        layoutW,
        layoutH,
        width,
        height,
        scaleX,
        scaleY,
        contentX,
        contentY,
        contentW,
        contentH,
        signature: [
          box.left, box.top, box.width, box.height,
          contentX, contentY, contentW, contentH,
          width, height, picture.key, map.url,
          displace, meniscus, saturation, distortionScale, redOffset, greenOffset, blueOffset, src.alpha,
          src.tint, src.tintK, src.sparkle, src.sparkleLod, src.fringe, src.blur,
          src.stainA, src.stainB, src.stainK, src.disperse, src.fringeSoft, src.scale, src.depth, src.bandClear, src.bandSat,
          src.slab, src.lift, src.seeK
        ].join('|')
      }
    }

    const tick = () => {
      frame = 0
      if (document.hidden) return
      frame = requestAnimationFrame(tick)
      rebuildMapIfNeeded()
      const scene = readSceneFrame()
      const sheetTokens = resolveBackdrop(scene)
      if (!sheetTokens) return
      const src = blueSheet
        ? { ...sheetTokens, tint: sheetTokens.blueSheetTint || sheetTokens.tint, tintK: sheetTokens.blueSheetTintK || sheetTokens.tintK, bandClear: 0.03, seeK: sheetTokens.blueSheetSeeK }
        : sheetTokens
      const box = canvas.getBoundingClientRect()
      let view = viewOf(src, box)
      if (scene) {
        // 场景画布（流星背景）：版本涨了、且本面板压到这一版改动的区域（外扩一圈——边缘位移要从面板外面取样），
        // 或者本来就该重画（尺寸 / token 变了），才重传纹理；流星不在附近时这块玻璃纹丝不动
        if (
          picture.key !== scene.key &&
          (view.signature !== drawn || sceneTouches(scene, box.left, box.top, box.right, box.bottom, SCENE_PAD_PANEL))
        ) {
          try {
            uploadBackdrop(scene.canvas, true)
          } catch {
            setFailed(true)
            onFailed?.()
            return
          }
          picture.key = scene.key
          view = viewOf(src, box)
        }
      } else if (backdrop.complete && backdrop.naturalWidth > 0 && picture.key !== backdrop.src) {
        try {
          uploadBackdrop(backdrop, false)
        } catch {
          setFailed(true)
          onFailed?.()
          return
        }
        picture.key = backdrop.src
        view = viewOf(src, box)
        drawn = ''
      }
      if (!picture.ready || !map.ready) return
      if (view.signature === drawn) return
      drawn = view.signature
      if (canvas.width !== view.width || canvas.height !== view.height) {
        canvas.width = view.width
        canvas.height = view.height
      }
      const texelsPerPixel = (picture.width / view.contentW) * (view.scaleX / view.ratio)
      // 雾宽 = 组件自带的 displace + 全局 --orbit-glass-blur。无颗粒口径：5×5 核的每个采样点拿 mip 的盒式平均垫底，
      // 盒边得 ≥ 核间距（0.8 × 雾宽）才不漏网点——lod 按「雾宽 × 1.25 CSS px」取档。原来按 spreadTexels × 0.5 取档，
      // 盒只有间距的一半大，底图的网点 / 噪点从核缝里漏出来（2026-12-02 用户「之前玻璃组件的模糊效果能看到颗粒感」）
      const spread = Math.max(0, displace + src.blur)
      const spreadTexels = (picture.width / view.contentW) * view.scaleX * spread * 1.25
      const lod = picture.mipmapped
        ? Math.max(0, Math.log2(Math.max(texelsPerPixel, spreadTexels, 0.000001)))
        : 0
      // 位移量 / 场深：token 非零就压过组件 prop
      const scale = src.scale || distortionScale
      const depth = src.depth || meniscus
      glc.viewport(0, 0, view.width, view.height)
      glc.useProgram(program)
      glc.bindVertexArray(vao)
      glc.activeTexture(glc.TEXTURE0)
      glc.bindTexture(glc.TEXTURE_2D, backdropTexture)
      glc.uniform1i(uniforms.uBackdrop, 0)
      glc.activeTexture(glc.TEXTURE1)
      glc.bindTexture(glc.TEXTURE_2D, mapTexture)
      glc.uniform1i(uniforms.uMap, 1)
      glc.uniform2f(uniforms.uCanvas, view.width, view.height)
      glc.uniform2f(uniforms.uView, view.layoutW, view.layoutH)
      glc.uniform2f(uniforms.uBox, 0, 0)
      glc.uniform2f(uniforms.uSize, view.layoutW, view.layoutH)
      glc.uniform2f(uniforms.uOrigin, (box.left - view.contentX) / view.contentW, (box.top - view.contentY) / view.contentH)
      glc.uniform2f(uniforms.uStep, view.scaleX / view.contentW, view.scaleY / view.contentH)
      // 色散档：绿 / 蓝比红多吸一截 → 边缘的亮部红 / 蓝分开。
      // 位移 / 色散按纹素算：图片主题约 2 纹素 / CSS px；场景画布 1 纹素 / CSS px——场景下 token 的数值就是 CSS px，
      // 场景那一套数值单独写在 tokens.css 的场景段，这里不做换算
      glc.uniform3f(uniforms.uScale, scale + redOffset, scale + greenOffset + src.disperse, scale + blueOffset + src.disperse * 2)
      glc.uniform2i(uniforms.uChannel, CHANNELS.R, CHANNELS.G)
      glc.uniform1f(uniforms.uSpread, spread)
      glc.uniform1f(uniforms.uLod, lod)
      glc.uniform1f(uniforms.uRadius, radius)
      glc.uniform1f(uniforms.uBand, Math.max(1, depth))
      glc.uniform1f(uniforms.uSaturation, saturation)
      glc.uniform1f(uniforms.uAlpha, src.alpha)
      glc.uniform3f(uniforms.uTint, ...tintTriplet(src.tint))
      glc.uniform1f(uniforms.uTintK, src.tintK)
      glc.uniform1f(uniforms.uSparkle, src.sparkle)
      glc.uniform1f(uniforms.uSparkleLod, src.sparkleLod)
      glc.uniform1f(uniforms.uFringe, src.fringe)
      glc.uniform3f(uniforms.uStainA, ...tintTriplet(src.stainA))
      glc.uniform3f(uniforms.uStainB, ...tintTriplet(src.stainB))
      glc.uniform1f(uniforms.uStainK, src.stainK)
      glc.uniform1f(uniforms.uBandClear, src.bandClear)
      glc.uniform1f(uniforms.uBandSat, src.bandSat)
      // 单块画布：裁形 / 淡出交给宿主（overflow + border-radius / opacity）
      glc.uniform1f(uniforms.uCut, 0)
      glc.uniform1f(uniforms.uOpacity, 1)
      glc.uniform1f(uniforms.uSlab, src.slab)
      glc.uniform1f(uniforms.uLift, src.lift)
      glc.uniform1f(uniforms.uSeeK, src.seeK)
      glc.uniform1f(uniforms.uFringeSoft, src.fringeSoft)
      glc.drawArrays(glc.TRIANGLES, 0, 3)
    }

    const wake = () => {
      if (frame === 0 && !document.hidden) frame = requestAnimationFrame(tick)
    }
    const onLost = (event: Event) => {
      event.preventDefault()
      setFailed(true)
      onFailed?.()
    }
    const ro = new ResizeObserver(() => {
      drawn = ''
      wake()
    })
    ro.observe(canvas)
    document.addEventListener('visibilitychange', wake)
    canvas.addEventListener('webglcontextlost', onLost)
    wake()

    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      document.removeEventListener('visibilitychange', wake)
      canvas.removeEventListener('webglcontextlost', onLost)
      glc.deleteTexture(backdropTexture)
      glc.deleteTexture(mapTexture)
      glc.deleteBuffer(buffer)
      glc.deleteVertexArray(vao)
      glc.deleteProgram(program)
    }
  }, [tokensRev, HOT_BUILD, radius, displace, meniscus, distortionScale, redOffset, greenOffset, blueOffset, saturation, borderWidth, brightness, opacity, blueSheet])

  if (failed) return null

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={className}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', ...style }}
      />
      {/* 倒角受光（2026-12-02 用户「原版轻微的立体感和厚实感」→「B＋D」）：ReactBits __frame 同构——贴边一圈细亮线
          + 一层柔光晕 = 「厚玻璃的倒角在受光」，暗底白 / 亮底墨走 token；后三层 5% 墨的大内阴影给面板一点
          上亮下暗的微差（原版照搬）。跟画布同盒、被宿主同样裁形 */}
      {frame && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            pointerEvents: 'none',
            zIndex: 2,
            boxShadow:
              // 后三层的墨度 --orbit-glass-frame-ink-a（缺省 0.05）：暗底 / 亮底图片上这组是「厚玻璃的上亮下暗」，
              // 偏白的场景底上三层叠起来读作金属管（2026-12-04 晨光水纹 QA）——场景块把它收到一成多
              '0 0 2px 1px var(--orbit-glass-frame-rim) inset, 0 0 10px 4px var(--orbit-glass-frame-glow) inset, 0 4px 16px rgb(17 17 26 / var(--orbit-glass-frame-ink-a, 0.05)) inset, 0 8px 24px rgb(17 17 26 / var(--orbit-glass-frame-ink-a, 0.05)) inset, 0 16px 56px rgb(17 17 26 / var(--orbit-glass-frame-ink-a, 0.05)) inset'
          }}
        />
      )}
    </>
  )
}

/** 容器封装（composer 用）：折射画布 + 边缘内阴影栈 + 子元素直通布局 */
export function RefractionGlass({
  children,
  className,
  style,
  radius = 26,
  displace = 0,
  meniscus = 110,
  distortionScale = -90,
  redOffset = 0,
  greenOffset = 10,
  blueOffset = 20,
  saturation = 1.1,
  borderWidth = 0.07,
  brightness = 50,
  opacity = 0.93,
  frame = true,
  ...rest
}: RefractionGlassProps): React.JSX.Element {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <div
        {...rest}
        className={className}
        style={{
          ...style,
          background: 'rgb(var(--orbit-black) / var(--orbit-field-alpha))',
          backdropFilter: 'blur(8px) saturate(1.22)'
        }}
      >
        {children}
      </div>
    )
  }

  return (
    <div
      {...rest}
      className={className}
      style={{ ...style, overflow: 'hidden', position: 'relative', isolation: 'isolate' }}
    >
      {/* 画布压到内容之下（z -1；宿主自成层叠上下文，负 z 不会掉到宿主背景后面）：绝对定位 + z auto 的画布按绘制顺序
          会盖住普通流里的子元素——输入坞的 textarea / 引用条 / 附件芯片被玻璃盖住，打字进得了状态却看不见
          （2026-12-03 用户「输入框输入不了东西」；定位过的工具钮浮在画布之上所以一直没暴露，占位文字其实从换装起就没出过） */}
      <RefractionCanvas
        radius={radius}
        displace={displace}
        meniscus={meniscus}
        distortionScale={distortionScale}
        redOffset={redOffset}
        greenOffset={greenOffset}
        blueOffset={blueOffset}
        saturation={saturation}
        borderWidth={borderWidth}
        brightness={brightness}
        opacity={opacity}
        frame={frame}
        style={{ zIndex: -1 }}
        onFailed={() => setFailed(true)}
      />
      {/* 边缘内阴影栈（面板存在感的来源，不是压暗面）：面纱已撤（用户判词
          「压暗的颜色显脏，透色好看」）——文字可读性交 text-scrim，玻璃保持纯透色 */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          pointerEvents: 'none',
          zIndex: -1,
          boxShadow:
            // 大内发光的墨度 --orbit-glass-inner-a（缺省跟 --orbit-glow-alpha）：亮底解算出 0.24，压在偏白场景的输入坞上
            // 是一圈灰边（同上）——场景块单独收
            'inset 0 0 2px rgb(var(--orbit-silver) / var(--orbit-faint-alpha)), inset 0 0 1.4rem rgb(var(--orbit-black) / var(--orbit-glass-inner-a, var(--orbit-glow-alpha)))'
        }}
      />
      <div style={{ display: 'contents' }}>{children}</div>
    </div>
  )
}

/** 晨光水纹场景下的蓝玻璃浮层（设置浮窗 / 合并转发记录浮窗，2026-12-05）：一块折射画布，体色在 shader 里乘出来——
 *  和 Agent 泡是同一份材质（同一支乘色、同一套透光增强）：水纹线 / 光斑从玻璃里透出来，不再是平涂的色块。
 *  只在场景是晨光水纹时挂（别的主题浮窗各走各的材质，多一块没上色的折射画布反而会打坏暗底下的磨砂）；
 *  换主题等 BACKDROP_SOLVED_EVENT（解算落定才广播，token 已写完）再重读一次 */
function blueSheetScene(): boolean {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--orbit-background-image').trim()
  return sceneOf(raw.startsWith('url(') ? raw.slice(4, -1).replace(/^["']|["']$/g, '') : '') === 'ripples'
}

export function SheetRefraction({
  className,
  radius,
  meniscus = 64
}: {
  className?: string
  radius: number
  /** 场深（布局 px）：浮窗四边的折射带宽度 */
  meniscus?: number
}): React.JSX.Element | null {
  const [on, setOn] = useState(blueSheetScene)
  useEffect(() => {
    const onSolved = () => setOn(blueSheetScene())
    window.addEventListener(BACKDROP_SOLVED_EVENT, onSolved)
    return () => window.removeEventListener(BACKDROP_SOLVED_EVENT, onSolved)
  }, [])
  if (!on) return null
  return (
    <RefractionCanvas
      className={className}
      radius={radius}
      displace={1.5}
      meniscus={meniscus}
      distortionScale={-46}
      frame={false}
      blueSheet
      style={{ zIndex: -1 }}
    />
  )
}
