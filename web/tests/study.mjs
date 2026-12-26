// Browser detector measurements and real local WebRTC trials. No labels enter the page.
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFileSync,readdirSync,mkdirSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import path from 'node:path'
import ts from 'typescript'
import sharp from 'sharp'
import {score} from './score.mjs'

const data=process.env.DATA_DIR||'../data'
const generating=process.argv.includes('--corpus')
const early=process.argv.includes('--early')
const output=generating||early?'../runs/transport':'../runs/network'
mkdirSync(output,{recursive:true})
const routes=new Map([['/',['text/html','<!doctype html><title>SeaLink study</title>']]])
for(const module of ['codec','detect','budget','mission','link']){
  const js=ts.transpile(readFileSync('core/'+module+'.ts','utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})
  routes.set('/'+module,['text/javascript',js])
}
for(const file of ['detect.js','models/scout.onnx','models/receiver.onnx',...readdirSync('public/runtime').map(f=>'runtime/'+f)]){
  routes.set('/'+file,[file.endsWith('.wasm')?'application/wasm':file.endsWith('.onnx')?'application/octet-stream':'text/javascript',readFileSync('public/'+file)])
}
// Keep low-score predictions only in the offline AP study. Production stays at 0.25.
if(generating){
  const entry=routes.get('/detect.js')
  const source=entry[1].toString()
  assert.ok(source.includes("role==='scout' ? .10 : .25"))
  entry[1]=source.replace("role==='scout' ? .10 : .25","role==='scout' ? .10 : .01")
}
const server=createServer((req,res)=>{
  const item=routes.get(req.url.split('?')[0])
  if(!item) return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':item[0],'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'})
  res.end(item[1])
})
function writer(name){
  const file=output+'/'+name+'.csv'
  let keys
  return row=>{
    if(!keys){
      keys=Object.keys(row)
      writeFileSync(file,keys.join(',')+'\n')
    }
    assert.deepEqual(Object.keys(row),keys)
    appendFileSync(file,Object.values(row).join(',')+'\n')
  }
}
function labels(folder,name,width,height){
  return readFileSync(path.join(folder,'labels/val',name.replace('.jpg','.txt')),'utf8')
    .split(/\r?\n/).filter(s=>s.trim()).map(s=>s.trim().split(/\s+/).map(Number))
    .filter(([c])=>c===0).map(([,x,y,w,h])=>({x:(x-w/2)*width,y:(y-h/2)*height,w:w*width,h:h*height,
      small:Math.max(w*width,h*height)<=.035*Math.max(width,height)}))
}
// A real multi-scan JPEG. Optimise at the largest scale that fits, without padding.
async function progressive(input,width,limit){
  for(const scale of [1,.75,.5,.375,.25,.125,.0625]){
    let lo=scale===.0625?1:12, hi=95, best
    const image=sharp(input).resize(Math.round(width*scale))
    while(lo<=hi){
      const quality=best?Math.floor((lo+hi)/2):lo
      const bytes=await image.clone().jpeg({quality,progressive:true}).toBuffer()
      if(bytes.length<=limit){best=bytes;lo=quality+1}
      else hi=quality-1
    }
    if(best){
      assert.ok(best.includes(Buffer.from([255,194])))
      return best
    }
  }
  throw Error('No progressive JPEG fits')
}
const photos=folder=>readdirSync(path.join(folder,'images/val')).filter(f=>/^\d+\.jpg$/.test(f)).sort()
const main=photos(data)
assert.equal(main.length,40)
const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge',headless:true})
try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e))
  await page.goto('http://127.0.0.1:'+server.address().port)
  console.log(browser.version(),sharp.versions.sharp)
  await page.evaluate(async()=>{
    window.codec=await import('/codec')
    window.detector=await import('/detect')
    window.loadImage=async url=>createImageBitmap(await (await fetch(url)).blob())
    await detector.preload('scout')
    await detector.preload('receiver')
    const warm=codec.canvas(640,360)
    await detector.detect('scout',warm)
    await detector.detect('receiver',warm)
  })
  if(early){
    const {earlyStudy}=await import('./early.mjs')
    await earlyStudy({page,main,data,routes,writer,labels,score})
  }else if(generating){
    const {corpus}=await import('./corpus.mjs')
    await corpus({page,main,data,routes,labels,score,output})
  }else if(process.argv.includes('--live')){
    const {live}=await import('./trials.mjs')
    await live({page,main,data,routes,writer,labels,score})
  }else{
    const save=writer('codec_frames')
    // Every fourth pilot photo also gets a bright patch. Keep those copies separate from clean photos.
    const groups=[['pilot',data,main],['glare',data,main.filter((_,i)=>i%4===0)]]
    if(existsSync('../runs/extra/images/val')){
      const extra=photos('../runs/extra')
      assert.equal(extra.length,23)
      groups.push(['extra','../runs/extra',extra])
    }
    for(const [group,folder,names] of groups){
      for(const [i,name] of names.entries()){
        let input=readFileSync(path.join(folder,'images/val',name))
        if(group==='glare'){
          const {width:w,height:h}=await sharp(input).metadata()
          const flare='<svg width="'+w+'" height="'+h+'"><defs><radialGradient id="g"><stop stop-color="white" stop-opacity=".95"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient></defs><ellipse cx="50%" cy="50%" rx="42%" ry="48%" fill="url(#g)"/></svg>'
          input=await sharp(input).composite([{input:Buffer.from(flare)}]).png().toBuffer()
        }
        routes.set('/input',['image/'+(group==='glare'?'png':'jpeg'),input])
        const {width,height,scout}=await page.evaluate(async()=>{
          const image=await loadImage('/input')
          window.photo=codec.snapshot(image)
          image.close()
          const start=performance.now()
          window.boxes=await detector.detect('scout',photo)
          return {width:photo.width,height:photo.height,scout:Math.round(performance.now()-start)}
        })
        const truth=labels(folder,name,width,height)
        for(const budget of group==='pilot'?[10,15,25,60]:[10,25]){
          let limit
          for(const method of ['ROI-v3','ABR-fit','Progressive']){
            const t=performance.now()
            const progressiveJPEG=method==='Progressive'?await progressive(input,width,limit):null
            const jpegMs=Math.round(performance.now()-t)
            if(progressiveJPEG) routes.set('/pj',['image/jpeg',progressiveJPEG])
            const r=await page.evaluate(async({budget,limit,method,id,jpegMs,size})=>{
              const t=performance.now()
              const frame=method==='ROI-v3'?await codec.encode(photo,boxes,method,budget*1000,id):
                method==='ABR-fit'?await codec.uniformFit(photo,limit,id):null
              const encoded=performance.now()
              let picture
              if(frame) picture=(await codec.decode(frame.bytes)).picture
              else{
                const image=await loadImage('/pj')
                picture=codec.canvas(photo.width,photo.height)
                picture.getContext('2d').drawImage(image,0,0,photo.width,photo.height)
                image.close()
              }
              const decoded=performance.now()
              const pred=await detector.detect('receiver',picture)
              return {bytes:frame?frame.bytes.byteLength:size,encMs:frame?Math.round(encoded-t):jpegMs,
                decMs:Math.round(decoded-encoded),detectMs:Math.round(performance.now()-decoded),pred}
            },{budget,limit,method,id:i+1,jpegMs,size:progressiveJPEG?.length})
            if(method==='ROI-v3') limit=r.bytes
            assert.ok(r.bytes>0&&r.bytes<=limit&&limit<=1000*budget)
            const {pred,...metrics}=r
            save({group,name,budget,method,scoutMs:method==='ROI-v3'?scout:0,...metrics,...score(truth,pred)})
          }
        }
        console.log(group,i+1,names.length,name)
      }
    }
  }
}finally{await browser.close();server.close()}
