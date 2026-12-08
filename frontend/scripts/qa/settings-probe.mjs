// Portalk 设置弹窗诊断：连接应用自带 CDP(127.0.0.1:9223)
// usage: node settings-probe.mjs <out.png> [evalExpr] [drag=x1,y1,x2,y2] [click=x,y] [reload] [clip=x,y,w,h,scale]
const [, , out = 'shot.png', evalExpr, dragArg, clickArg, reloadArg, clipArg] = process.argv
const clip = clipArg
  ? (([x, y, w, h, sc]) => ({ x: +x, y: +y, width: +w, height: +h, scale: sc ? +sc : 3 }))(clipArg.split('=').pop().split(','))
  : undefined

const list = await fetch('http://127.0.0.1:9223/json/list').then(r => r.json())
const page = list.find(t => t.type === 'page' && t.url.includes('4175'))
if (!page) throw new Error('no Portalk page target: ' + JSON.stringify(list.map(t => ({ u: t.url, t: t.type }))))
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id
  const timer = setTimeout(() => reject(new Error('TIMEOUT ' + method)), 12000)
  pending.set(mid, { resolve: v => { clearTimeout(timer); resolve(v) }, reject: e => { clearTimeout(timer); reject(e) } })
  ws.send(JSON.stringify({ id: mid, method, params }))
})
ws.onmessage = e => {
  const msg = JSON.parse(e.data)
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
  }
}

const evaljs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('PAGE-ERR ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 400))
  return r.result?.value
}

// 真实输入管线的拖拽（mousePressed → moves → mouseReleased）
const cdpDrag = async (x1, y1, x2, y2) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1, pointerType: 'mouse' })
  const steps = 12
  for (let i = 1; i <= steps; i++) {
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', pointerType: 'mouse',
      x: Math.round(x1 + (x2 - x1) * i / steps), y: Math.round(y1 + (y2 - y1) * i / steps),
      button: 'left'
    })
    await new Promise(r => setTimeout(r, 16))
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1, pointerType: 'mouse' })
  await new Promise(r => setTimeout(r, 300))
}

ws.onopen = async () => {
  try {
    await send('Runtime.enable')
    if (reloadArg) {
      await send('Page.enable')
      await send('Page.reload', { ignoreCache: true })
      await new Promise(r => setTimeout(r, 2500))
    }
    if (dragArg) {
      const [x1, y1, x2, y2] = dragArg.split('=').pop().split(',').map(Number)
      await cdpDrag(x1, y1, x2, y2)
    }
    if (clickArg) {
      const [x, y] = clickArg.split('=').pop().split(',').map(Number)
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' })
      await new Promise(r => setTimeout(r, 300))
    }
    if (evalExpr) {
      const v = await evaljs(evalExpr)
      console.log('EVAL=>', JSON.stringify(v))
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(out, Buffer.from(shot.data, 'base64'))
    console.log('saved', out)
    process.exitCode = 0
  } catch (err) {
    console.error('FAILED:', err?.message ?? err)
    process.exitCode = 1
  } finally { ws.close(); process.exit(process.exitCode ?? 0) }
}
ws.onerror = () => { console.error('ws error'); process.exit(1) }
