// 心跳树 QA 探针：发一条消息 → 等心跳树长出 → 三档窗口尺寸各截两帧（中期 burst / 收束 heartbeat）
// usage: node scripts/qa/heartbeat-probe.mjs <outDir>
// 依赖应用自带 CDP（127.0.0.1:9223）；断言：树出现、节点非黑话文案、收束 heartbeat 落账
const [, , outDir = '.'] = process.argv
const { writeFileSync, mkdirSync } = await import('node:fs')
mkdirSync(outDir, { recursive: true })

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
const shot = async (out) => {
  const d = (await send('Page.captureScreenshot', { format: 'png' })).data
  writeFileSync(out, Buffer.from(d, 'base64'))
  console.log('saved', out)
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

/** 发一条消息（React 受控 textarea：native setter + input 事件 + 点发送） */
const sendChat = async (text) => {
  await evaljs(`(() => {
    const ta = document.querySelector('.composer textarea')
    if (!ta) throw new Error('no composer textarea')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    setter.call(ta, ${JSON.stringify(text)})
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    return 'draft set'
  })()`)
  await evaljs(`(() => {
    const btn = document.querySelector('button[aria-label="发送"]')
    if (!btn || btn.disabled) throw new Error('send button unavailable')
    btn.click()
    return 'sent'
  })()`)
}

/** 轮询等待谓词成立（页面侧求值） */
const waitFor = async (expr, timeoutMs, pollMs = 500) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await evaljs(expr)) return true
    await sleep(pollMs)
  }
  return false
}

const treeTextExpr = `(() => {
  const t = document.querySelector('.heartbeat-tree')
  return t ? t.textContent : ''
})()`

ws.onopen = async () => {
  try {
    await send('Runtime.enable')
    const presets = ['standard', 'compact', 'reference']
    const results = []
    for (const preset of presets) {
      await evaljs(`window.portalkDesktop ? window.portalkDesktop.setWindowPreset(${JSON.stringify(preset)}) : 'browser-preview'`)
      await sleep(900)
      // 等上一轮的树完全退场（fade 清账），避免截图叠到旧轮残影
      await waitFor(`!document.querySelector('.heartbeat-tree')`, 12000)

      await sendChat('帮我盯一下行业报告第二章的竞品定价，顺手把口径比对一遍')
      // 中期帧：树出现后 1.5s（burst 进行中，typinig/speaking 相已过）
      const treeShown = await waitFor(treeTextExpr, 15000)
      if (!treeShown) throw new Error(`[${preset}] heartbeat tree never appeared`)
      await sleep(1500)
      const midText = await evaljs(treeTextExpr)
      await shot(`${outDir}/heartbeat-${preset}-mid.png`)

      // 收束帧：heartbeat 节点落账（淡出清账前 ~4.2s 窗口）
      const heartbeatLanded = await waitFor(
        `!!document.querySelector('.heartbeat-line[data-kind="heartbeat"]')`,
        25000
      )
      const endText = heartbeatLanded ? await evaljs(treeTextExpr) : '(no heartbeat node)'
      if (heartbeatLanded) await shot(`${outDir}/heartbeat-${preset}-end.png`)
      results.push({ preset, midText, endText, heartbeatLanded })
    }
    for (const r of results) {
      console.log(`\n=== ${r.preset} ===`)
      console.log('mid :', r.midText)
      console.log('end :', r.endText)
      console.log('heartbeat node:', r.heartbeatLanded ? 'OK' : 'MISS')
    }
    process.exit(0)
  } catch (err) { console.error('FAILED:', err?.message ?? err); process.exit(1) }
  finally { ws.close() }
}
ws.onerror = () => { console.error('ws error'); process.exit(1) }
