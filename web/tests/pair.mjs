import {chromium} from 'playwright-core'
import {server} from './serve.mjs'
import {strict as assert} from 'node:assert'
const site=server().listen(0,'127.0.0.1')
await new Promise(resolve=>site.once('listening',resolve))
const url=process.env.SITE||'http://127.0.0.1:'+site.address().port
const browser=await chromium.launch({channel:'msedge',headless:true})
// Keep the two tabs in separate browser contexts. Only the pairing code connects them.
const ground=await browser.newPage()
const phone=await browser.newPage({viewport:{width:390,height:820}})
for(const page of [ground,phone]){
  page.setDefaultTimeout(110000)
  page.on('response',r=>{
    if (r.url().includes('/api/signal')) console.log(page===ground?'Receiver':'Sender',r.status(),new Date().toTimeString().slice(0,8))
  })
  page.on('pageerror',e=>console.log(e.message))
  page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,300))})
}
try{
  await ground.goto(url+'/mission/')
  await ground.getByRole('button',{name:'Receiver',exact:true}).click()
  await ground.locator('.pair b, .error').first().waitFor()
  if(await ground.locator('.error').count()) throw Error(await ground.locator('.error').innerText())
  const code=await ground.locator('.pair b').innerText()
  await phone.goto(url+'/mission/#'+code)
  await phone.waitForFunction(()=>document.body.innerText.includes('WebRTC · Connected')||document.querySelector('.error'))
  if(await phone.locator('.error').count()) throw Error(await phone.locator('.error').innerText())
  await phone.locator('input[type=file]').first().setInputFiles(process.env.PHOTO||'public/art/sample.webp')
  await ground.locator('.result .found, .error').first().waitFor({timeout:300000})
  if(await ground.locator('.error').count()) throw Error(await ground.locator('.error').innerText())
  await phone.locator('.log summary').click()
  await ground.locator('.log summary').click()
  await phone.getByText(/Delivery acknowledged/).first().waitFor()
  await phone.getByText(/Receiver found/).first().waitFor()
  assert.equal(await phone.locator('.error').count(),0)
  console.log(await ground.locator('.log').innerText())
  console.log(await phone.locator('.log').innerText())
  assert.equal(await phone.locator('.station').count(),0)
  assert.equal(await ground.locator('input[type=file]').count(),0)
  console.log('PASS separate sender and receiver browser contexts')
}finally{await browser.close();site.close()}
