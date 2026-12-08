// 波点点阵时钟：5×7 标准字模，暗点也渲染（LED 面板未点亮格质感）。
// 全部坐标在 viewBox 单位系内，尺寸由 CSS width(rem) 控制 → 随根字号等比缩放。
const DIGITS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['0', '0', '1', '0', '1', '0', '0']
}

const DOT_R = 0.38

type Dot = { cx: number; cy: number; on: boolean; key: string }

function buildDots(value: string): { dots: Dot[]; width: number } {
  const dots: Dot[] = []
  let cursor = 0
  let i = 0
  for (const ch of value) {
    const bitmap = DIGITS[ch]
    if (!bitmap) {
      cursor += 2
      i += 1
      continue
    }
    bitmap.forEach((row, r) => {
      row.split('').forEach((bit, c) => {
        dots.push({
          cx: 0.5 + cursor + c,
          cy: 0.55 + r,
          on: bit === '1',
          key: `${i}-${r}-${c}`
        })
      })
    })
    cursor += bitmap[0].length + 1
    i += 1
  }
  return { dots, width: cursor + 0.5 }
}

export function DotMatrixTime({ value }: { value: string }): React.JSX.Element {
  const { dots, width } = buildDots(value)
  return (
    <svg
      className="dot-matrix-time"
      viewBox={`0 0 ${width} 7.6`}
      role="img"
      aria-label={value}
    >
      {dots.map((dot) => (
        <circle
          key={dot.key}
          className={dot.on ? 'is-on' : 'is-off'}
          cx={dot.cx}
          cy={dot.cy}
          r={DOT_R}
        />
      ))}
    </svg>
  )
}
