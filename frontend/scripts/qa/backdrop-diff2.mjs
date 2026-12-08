// 像素级 backdrop 判定 v2：rect 由页面实时给出，乘 DPR 后采样
const list = await fetch('http://127.0.0.1:9223/json/list').then(r => r.json())
const page = list.find(t => t.type === 'page' && t.url.includes('4175'))
if (!page) throw new Error('no target')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (m, p = {}) => new Promise((res, rej) => {
  const mid = ++id
  const t = setTimeout(() => rej(new Error('TO ' + m)), 15000)
  pending.set(mid, { res: v => { clearTimeout(t); res(v) }, rej: e => { clearTimeout(t); rej(e) } })
  ws.send(JSON.stringify({ id: mid, method: m, params: p }))
})
ws.onmessage = e => {
  const msg = JSON.parse(e.data)
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id); pending.delete(msg.id)
    msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)
  }
}
const evaljs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? '').slice(0, 300))
  return r.result?.value
}
const shot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data

ws.onopen = async () => {
  try {
    await send('Runtime.enable')
    const setup = await evaljs(`(() => {
      const el = document.querySelector('.composer')
      const r = el.getBoundingClientRect()
      const dpr = devicePixelRatio
      let s = document.getElementById('ab-style')
      if (!s) { s = document.createElement('style'); s.id = 'ab-style'; document.head.appendChild(s) }
      s.textContent = '.composer::before { background: transparent !important; backdrop-filter: blur(var(--probe-blur, 0px)) saturate(2) !important; }'
      return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, dpr }
    })()`)
    const R = setup.rect, dpr = setup.dpr
    const px = { x1: Math.round((R.x + 8) * dpr), y1: Math.round((R.y + 8) * dpr), x2: Math.round((R.x + R.w - 8) * dpr), y2: Math.round((R.y + R.h - 8) * dpr) }
    await evaljs(`document.querySelector('.composer').style.setProperty('--probe-blur', '40px')`)
    await new Promise(r => setTimeout(r, 400))
    const a40 = await shot()
    await evaljs(`document.querySelector('.composer').style.setProperty('--probe-blur', '0px')`)
    await new Promise(r => setTimeout(r, 400))
    const a0 = await shot()
    const diff = await evaljs(`(async (d40, d0, px) => {
      const mk = async b64 => {
        const res = await fetch('data:image/png;base64,' + b64)
        return createImageBitmap(await res.blob())
      }
      const [i40, i0] = await Promise.all([mk(d40), mk(d0)])
      const c40 = new OffscreenCanvas(i40.width, i40.height), c0 = new OffscreenCanvas(i0.width, i0.height)
      c40.getContext('2d').drawImage(i40, 0, 0); c0.getContext('2d').drawImage(i0, 0, 0)
      const p40 = c40.getContext('2d').getImageData(0, 0, i40.width, i40.height).data
      const p0 = c0.getContext('2d').getImageData(0, 0, i0.width, i0.height).data
      let sum = 0, cnt = 0, big = 0
      for (let y = px.y1; y < px.y2; y++) for (let x = px.x1; x < px.x2; x++) {
        const i = (y * i40.width + x) * 4
        const d = Math.abs(p40[i]-p0[i]) + Math.abs(p40[i+1]-p0[i+1]) + Math.abs(p40[i+2]-p0[i+2])
        sum += d; cnt++; if (d > 60) big++
      }
      // 对照组：左栏面板区域同样对比（面板 backdrop 已知活着）
      return { meanDiff: (sum / cnt).toFixed(2), bigPixelsPct: (big / cnt * 100).toFixed(1) + '%', sampled: cnt }
    })('${a40}', '${a0}', ${JSON.stringify(px)})`)
    console.log('composer region diff (blur40 vs blur0):', JSON.stringify(diff))
    console.log(diff.meanDiff > 8 ? '=> BACKDROP 活着' : '=> BACKDROP 死了（零差异）')
    process.exit(0)
  } catch (err) { console.error('FAILED:', err?.message ?? err); process.exit(1) }
  finally { ws.close() }
}
ws.onerror = () => { console.error('ws error'); process.exit(1) }
