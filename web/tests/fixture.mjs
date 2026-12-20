// Build the loopback fixture from the bundled public artwork. No dataset required.
import {chromium} from 'playwright-core'
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {server} from './serve.mjs'
const site=server().listen(0,'127.0.0.1')
await new Promise(resolve=>site.once('listening',resolve))
const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge',headless:true})
try{
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+site.address().port+'/mission/')
  const sample=await page.evaluate(async()=>{
    const codec=await import('/engine/codec.js')
    const detector=await import('/engine/detect.js')
    const bitmap=await createImageBitmap(await (await fetch('/art/sample.webp')).blob())
    const image=codec.snapshot(bitmap)
    bitmap.close()
    const boxes=await detector.detect('scout',image)
    const frame=await codec.encode(image,boxes,'ROI-v3',25000,1)
    await codec.decode(frame.bytes)
    return Array.from(new Uint8Array(frame.bytes))
  })
  assert.ok(sample.length<=25000 && sample.length>16000)
  writeFileSync('../results/transport/sample.frame',Buffer.from(sample))
  console.log('Prepared',sample.length,'bytes for the local UDP demo')
}finally{await browser.close();site.close()}
