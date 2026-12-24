// Follow only visible actions. This catches broken links between the static
// photo lab and the two React pages that per-page tests cannot detect.
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {server} from './serve.mjs'

const site=process.env.SITE ? null : server().listen(0,'127.0.0.1')
if(site) await new Promise(ok=>site.once('listening',ok))
const origin=process.env.SITE||'http://127.0.0.1:'+site.address().port
const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge'})
const page=await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
// An uncached public run transfers about 41 MB before the first inference.
page.setDefaultTimeout(process.env.SITE?600000:120000)
mkdirSync('.playwright',{recursive:true})
async function checkPage(name){
  await page.locator('nav[aria-label=Main] a[aria-current=page]').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name)
  await page.screenshot({path:'.playwright/journey-'+name+'.png'})
  console.log(name,page.url())
}
try{
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
  await checkPage('home')
  await page.getByRole('link',{name:'Try the sample'}).click()
  await page.locator('#drop canvas').waitFor()
  await checkPage('lab')
  assert.equal(await page.locator('#advanced').getAttribute('open'),null)
  await page.getByRole('button',{name:'Run comparison'}).click()
  await page.waitForFunction(()=>!document.querySelector('#run').disabled)
  assert.equal(await page.locator('#out .panel').count(),3,await page.locator('#msg').innerText())
  // On storage-enabled browsers the second experiment should reuse both models.
  const stored=await page.evaluate(async()=>{
    try { return (await (await caches.open('sealink-models')).keys()).length }
    catch { return 0 }
  })
  const downloads=[]
  page.on('request',request=>{
    if(new URL(request.url()).pathname.startsWith('/models/')) downloads.push(request.url())
  })
  await page.getByRole('link',{name:'Open Mission control'}).click()
  await page.getByText('Local WebRTC · Connected').waitFor()
  await checkPage('mission')
  await page.getByRole('button',{name:'Send sample'}).click()
  await page.locator('.station .result').waitFor()
  if(stored===2) assert.deepEqual(downloads,[])
  console.log('Cached models:',stored,'new model requests:',downloads.length)
  await page.getByRole('link',{name:'Test packet loss'}).click()
  await page.locator('.delivery').first().waitFor()
  await checkPage('network')
  await page.getByRole('button',{name:'Run UDP trial'}).click()
  await page.locator('.trialSummary, .experiment [role=alert]').first().waitFor()
  assert.equal(await page.locator('.experiment tbody tr').count(),5,await page.locator('.experiment').innerText())
  await page.getByRole('button',{name:'Clear',exact:true}).click()
  assert.equal(await page.locator('.trialSummary').count(),0)
  await page.getByRole('link',{name:'Open photo lab'}).click()
  await page.locator('#drop canvas').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS phone journey from sample to WebRTC, live UDP and back')
}finally{
  await browser.close()
  site?.close()
}
