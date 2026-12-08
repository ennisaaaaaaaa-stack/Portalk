/**
 * 环境动画总闸（2026-11-15）：遮罩类浮窗（设置等）打开时，冻结遮罩背后的
 * 一切环境动画——粒子球 rAF / 时钟走秒 / 液环 / 滚动条丝（丝走 CSS 冻结，
 * 见 app.css [data-settings-open]）。暗区闪烁的根修：不再逐个列举动画，
 * 总闸一开全停，关闭即恢复。
 *
 * 用法：setAmbientFrozen(true/false) 随浮窗开关调用；
 * 各循环在帧/tick 处检查 ambientFrozen()（布尔读，60fps 下零负担）。
 */
let frozen = false

export function setAmbientFrozen(value: boolean): void {
  frozen = value
}

export function ambientFrozen(): boolean {
  return frozen
}
