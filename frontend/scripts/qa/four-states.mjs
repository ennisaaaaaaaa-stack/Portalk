// 四态隔离：composer ::before 的 veil / backdrop 哪层没渲染
const list = await fetch('http://127.0.0.1:9223/json/list').then(r => r.json())
const page = list.find(t => t.type === 'page' && t.url.includes('4175'))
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? '').slice(0, 400))
  return r.result?.value
}
const shot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data
const { writeFileSync } = await import('node:fs')

ws.onopen = async () => {
  try {
    await send('Runtime.enable')
    const states = {
      a_production: null,
      b_veil_only: '.composer::before { backdrop-filter: none !important; }',
      c_backdrop_only: '.composer::before { background: transparent !important; }',
      d_none: '.composer::before { background: transparent !important; backdrop-filter: none !important; }'
    }
    for (const [name, css] of Object.entries(states)) {
      await evaljs(`(() => {
        let s = document.getElementById('ab-style'); if (s) s.remove()
        ${css ? `s = document.createElement('style'); s.id = 'ab-style'; s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s)` : ''}
        return 'state set'
      })()`)
      await new Promise(r => setTimeout(r, 350))
      const data = await shot()
      writeFileSync(`state-${name}.png`, Buffer.from(data, 'base64'))
      console.log('saved', `state-${name}.png`)
    }
    await evaljs(`(() => { const s = document.getElementById('ab-style'); if (s) s.remove(); return 'cleaned' })()`)
    process.exit(0)
  } catch (err) { console.error('FAILED:', err?.message ?? err); process.exit(1) }
  finally { ws.close() }
}
ws.onerror = () => { console.error('ws error'); process.exit(1) }
