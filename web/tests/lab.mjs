import {chromium} from 'playwright-core'
import {server} from './serve.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
const site=server(process.env.STATIC||'out').listen(0,'127.0.0.1')
await new Promise(resolve=>site.once('listening',resolve))
const url=process.env.SITE||'http://127.0.0.1:'+site.address().port
const browser=await chromium.launch({channel:'msedge',headless:true})
mkdirSync('.playwright',{recursive:true})
const page=await browser.newPage({viewport:{width:1360,height:880},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',e=>{console.log('Page error',e.message);errors.push(e.message)})
page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().slice(0,95))})
page.setDefaultTimeout(45000)
const capture=async name=>page.screenshot({path:'.playwright/'+name+'.png'})
// Wait for inference to finish before reading the panels. The first run also loads the models.
async function run(){
  await page.locator('#run').click()
  await page.waitForFunction(()=>!document.getElementById('run').disabled,null,{timeout:320000})
  console.log(await page.locator('#msg').innerText(),await page.locator('#savings').innerText())
  console.log(await page.locator('#out').innerText())
  assert.equal(await page.locator('#out .panel').count(),3)
}
try{
  await page.goto(url+'/',{timeout:120000})
  await page.locator('#nHome[aria-current]').waitFor()
  await capture('home')
  await page.locator('#watchRescue').click()
  await page.waitForFunction(()=>document.getElementById('movie').readyState>=2)
  await page.mouse.move(505,340)
  await page.locator('#closeFilm').click()
  await page.locator('#enterBay').click()
  await page.locator('#leaveBay').click()
  await page.locator('#nStory').click()
  await page.locator('#stageNav .stage').nth(2).click()
  await page.locator('#nLab').click()
  await page.locator('#drop canvas').waitFor()
  await capture('lab')
  await run()
  assert.ok(await page.locator('#continue a').isVisible())
  await page.locator('.tileToggle').click()
  assert.equal(await page.locator('.tileToggle').getAttribute('aria-pressed'),'true')
  await capture('lab-example')
  // Exercise uploads even in a fresh clone without the evaluation images.
  await page.locator('#file').setInputFiles(process.env.PHOTO||'public/art/sample.webp')
  await page.waitForFunction(()=>document.getElementById('sourceNote').innerText.includes('Input photo'))
  await run()
  const rows=await page.locator('#out .panel').allInnerTexts()
  const bytes=rows.slice(1).map(r=>Number(r.match(/([\d,]+) bytes/)[1].replaceAll(',','')))
  assert.ok(bytes[0]<=25000&&bytes[1]<=bytes[0])
  assert.match(rows[1],/Priority tiles\s+[1-9]/)
  await page.locator('#out .picture').nth(1).click()
  await page.locator('#dismiss').click()
  await page.setViewportSize({width:375,height:810})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await capture('lab-phone')
  await page.locator('#adjust').click()
  await page.locator('#advanced summary').click()
  await page.locator('#ls').press('End')
  await run()
  assert.equal(await page.getByText('Skipped',{exact:true}).count(),2)
  await page.locator('#reset').click()
  assert.equal(await page.locator('#ls').inputValue(),'0')
  if(!process.env.STATIC){
    assert.equal(await page.locator('#study tr').count(),7)
    assert.ok(await page.locator('#continue').isHidden())
    await page.locator('#mast a[href="/mission/"]').click()
    await page.getByRole('heading',{name:'Mission control'}).waitFor()
  }
  assert.deepEqual(errors,[])
  console.log('PASS home, film, bay, pipeline, sample, upload, matched bytes, zoom, mobile and loss')
}finally{await browser.close();site.close()}
