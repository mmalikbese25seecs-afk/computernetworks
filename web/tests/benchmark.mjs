// Run the same Canvas, ONNX worker and wire codec as the app, without network loss.
// Labels never enter the browser. Match only after both reconstructions are scored.
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {readFileSync, readdirSync, writeFileSync, mkdirSync} from 'node:fs'
import path from 'node:path'
import {strict as assert} from 'node:assert'
import ts from 'typescript'

const split=process.env.SPLIT||'val'
assert.ok(['dev','val'].includes(split))
const control=process.env.CONTROL==='1'
const proposal=process.env.PROPOSAL==='1'
const budgets=(process.env.BUDGETS||(proposal||control?'10,15,25':'10,25,60')).split(',').map(Number)
assert.equal(new Set(budgets).size,budgets.length)
assert.ok(budgets.every(b=>Number.isInteger(b)&&b>=5&&b<=250))
const deep=process.env.DEEP==='1'
const data=process.env.DATA_DIR||'../data'
const dir=path.join(data,'images',split)+path.sep
const names=readdirSync(dir).filter(f=>f.endsWith('.jpg')).sort()
assert.ok(names.length)
const methods=control?['ROI-v3','Fixed','ABR-full']:proposal?['ROI-v3','ABR-fit','ABR','ROI-v2']:['ROI-v2','ABR']
// Rerunning the experiment must not overwrite the submitted results.
mkdirSync('../runs/browser',{recursive:true})
const prefix='../runs/browser/'+(control?'margin_':proposal?'proposal_':'browser_')+split+'_'+(deep?'deep':'fast')
const routes=new Map([['/',['text/html','<!doctype html><title>Local codec benchmark</title>']]])
for(const module of ['codec','detect']){
  const code=readFileSync('core/'+module+'.ts','utf8')
  routes.set('/'+module,['text/javascript',ts.transpile(code,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})])
}
for(const file of ['detect.js','models/scout.onnx','models/receiver.onnx',...readdirSync('public/runtime').map(f=>'runtime/'+f)]){
  routes.set('/'+file,[file.endsWith('.wasm')?'application/wasm':file.endsWith('.js')||file.endsWith('.mjs')?'text/javascript':'application/octet-stream',readFileSync('public/'+file)])
}
const server=createServer((req,res)=>{
  const route=routes.get(req.url.split('?')[0])
  if(!route) return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':route[0],'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'})
  res.end(route[1])
})

// Confidence-ordered, one-to-one matching at IoU >= 0.50, as in src/metrics.py.
function score(labels,predictions){
  const left=new Set(labels)
  for(const a of predictions.slice().sort((a,b)=>b.score-a.score)){
    let best,limit=.5
    for(const b of left){
      const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
      const h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
      const iou=w*h/(a.w*a.h+b.w*b.h-w*h)
      if(iou>=limit){best=b;limit=iou}
    }
    if(best) left.delete(best)
  }
  const tp=labels.length-left.size
  const small=labels.filter(b=>b.small)
  return {tp,fn:left.size,fp:predictions.length-tp,small:small.length,smallTP:small.filter(b=>!left.has(b)).length}
}

function csv(rows){
  return [Object.keys(rows[0]),...rows.map(Object.values)].map(row=>row.join(',')+'\n').join('')
}
const rows=[]
const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge',headless:true})
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  console.log(browser.version(),split,budgets,deep?'deep':'fast')
  await page.evaluate(async()=>{
    window.codec=await import('/codec')
    window.detector=await import('/detect')
    await detector.preload('scout')
    await detector.preload('receiver')
  })
  for(const [index,name] of names.entries()){
    const input=readFileSync(dir+name)
    routes.set('/photo/'+index,['image/jpeg',input])
    const {width,height,results}=await page.evaluate(async({index,budgets,deep,methods})=>{
      const image=await createImageBitmap(await (await fetch('/photo/'+index)).blob())
      const source=codec.snapshot(image)
      image.close()
      const {width,height}=source
      const boxes=await detector.detect('scout',source,deep)
      const clean=await detector.detect('receiver',source,deep)
      const results=[{method:'Scout',pred:boxes},{method:'Clean',pred:clean}]
      for(const budget of budgets){
        let limit=budget*1000
        for(const method of methods){
          // ABR-full can spend the whole cap, even when ROI-v3 used fewer bytes.
          const frame=method==='ABR-full'?await codec.uniformFit(source,budget*1000,index+1,deep):
            method==='ABR-fit'?await codec.uniformFit(source,limit,index+1,deep):
            await codec.encode(source,boxes,method==='Fixed'?'ROI-v3':method,budget*1000,index+1,0,deep,method==='Fixed')
          if(method==='ROI-v3') limit=frame.bytes.byteLength
          if(method==='ABR-fit' && frame.bytes.byteLength>limit) throw Error('Matched baseline over budget')
          const {picture,header}=await codec.decode(frame.bytes)
          if(picture.width!==width||picture.height!==height||frame.bytes.byteLength>budget*1000)
            throw Error('Invalid reconstruction or budget exceeded')
          const pred=await detector.detect('receiver',picture,deep)
          results.push({method,budget,pred,bytes:frame.bytes.byteLength,tiles:header.tiles.length,
            quality:header.quality,detail:header.detail})
        }
      }
      return {width,height,results}
    },{index,budgets,deep,methods})
    routes.delete('/photo/'+index)
    const labels=readFileSync(path.join(data,'labels',split,name.replace(/\.jpg$/,'.txt')),'utf8')
      .split(/\r?\n/).filter(s=>s.trim()).map(s=>s.trim().split(/\s+/).map(Number))
      .filter(([cls])=>cls===0).map(([,x,y,w,h])=>({x:(x-w/2)*width,y:(y-h/2)*height,w:w*width,h:h*height,
        small:Math.max(w*width,h*height)<=.035*Math.max(width,height)}))
    for(const {method,budget=0,pred,bytes=input.length,tiles=0,quality=0,detail=0} of results){
      rows.push({name,method,budget,source:input.length,bytes,tiles,quality,detail,held:+!results[0].pred.length,...score(labels,pred)})
    }
    if(index%5===0) console.log(index+1,'/',names.length,name,new Date().toISOString())
  }
}finally{await browser.close();server.close()}

const summary=[]
for(const {method,budget} of rows.slice(0,2+methods.length*budgets.length)){
  const group=rows.filter(r=>r.method===method&&r.budget===budget)
  const sum=key=>group.reduce((s,r)=>s+r[key],0)
  const tp=sum('tp'),fn=sum('fn'),fp=sum('fp'),bytes=sum('bytes'),source=sum('source')
  const pct=(a,b)=>+(100*a/Math.max(1,b)).toFixed(2)
  summary.push({method,budget,frames:group.length,source,bytes,meanKB:+(bytes/group.length/1000).toFixed(2),
    savedPct:pct(source-bytes,source),tiled:group.filter(r=>r.tiles).length,tp,fn,fp,
    recall:pct(tp,tp+fn),precision:pct(tp,tp+fp),f1:pct(2*tp,2*tp+fn+fp),
    held:sum('held'),gatedRecall:pct(group.reduce((s,r)=>s+(r.held?0:r.tp),0),tp+fn),
    small:sum('small'),smallTP:sum('smallTP'),smallRecall:pct(sum('smallTP'),sum('small')),
    // 0.5 Mbps, 250 ms delay. A single lost 12 KB application chunk drops the frame.
    meanLinkMs:+(250+8*bytes/group.length/500).toFixed(1),
    recallAt10Loss:pct(group.reduce((s,r)=>s+r.tp*.9**Math.ceil(r.bytes/12000),0),tp+fn),
    smallAt10Loss:pct(group.reduce((s,r)=>s+r.smallTP*.9**Math.ceil(r.bytes/12000),0),sum('small'))})
}
console.table(summary)
writeFileSync(prefix+'_frames.csv',csv(rows))
writeFileSync(prefix+'.csv',csv(summary))
