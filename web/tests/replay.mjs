// Replay measured JPEG sizes and matched detections through controlled links.
// The transfer model is analytical. This is separate from timed browser trials.
import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import ts from 'typescript'
import {profiles} from './trials.mjs'
const src=readFileSync('core/budget.ts','utf8')
const js=ts.transpile(src,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})
const {controller,chunkBytes,deadlineMs}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const dir=process.env.STUDY_DIR||'../runs/network'
function read(file){
  const [head,...rows]=readFileSync(dir+'/'+file+'.csv','utf8').trim().split(/\r?\n/)
  const keys=head.split(',')
  return rows.map(line=>Object.fromEntries(line.split(',').map((s,i)=>[keys[i],Number.isFinite(+s)?+s:s])))
}
function save(file,rows){
  writeFileSync(dir+'/'+file+'.csv',[Object.keys(rows[0]),...rows.map(Object.values)].map(r=>r.join(',')+'\n').join(''))
}
const codec=read('codec_frames').filter(r=>r.group==='pilot')
const live=read('live_frames').filter(r=>r.profile!=='preview')
assert.equal(codec.length,480)
assert.equal(live.length,112)
const names=[...new Set(codec.map(r=>r.name))]
const lookup=new Map(codec.map(r=>[[r.name,r.method,r.budget].join(),r]))
const find=(name,method,budget)=>lookup.get([name,method,budget].join())
assert.equal(lookup.size,480)
const med=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
// Standardise compute cost per method to avoid replaying machine load spikes.
const cost={}
for(const method of ['ROI-v3','ABR-fit']){
  const frames=live.filter(r=>r.method===method)
  cost[method]=med(frames.map(r=>r.totalMs-r.ackMs))
}
const decode=med(live.map(r=>r.decodeMs))
console.log('Median non-ACK times and decode (ms)',cost,decode)
function rng(seed){
  return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
}
const methods=['Auto','ABR-fit','ROI-10','ROI-15','ROI-25','ROI-60']
const runs=[],example=[]
for(const [profile,steps] of Object.entries({...profiles,randomLoss:[.5],burstLoss:[.5]})){
  for(let seed=1;seed<=20;seed++){
    const random=rng(seed+353)
    const order=names.slice()
    for(let j=order.length-1;j>0;j--){
      const k=Math.floor(random()*(j+1))
      ;[order[j],order[k]]=[order[k],order[j]]
    }
    const auto=controller()
    const sums=Object.fromEntries(methods.map(method=>[method,{
      profile,seed,method,frames:0,bytes:0,arrivedBytes:0,linkMs:0,totalMs:0,late:0,drops:0,
      labels:0,tp:0,onTimeTP:0,small:0,smallTP:0,fp:0
    }]))
    let burst=false
    for(const [i,name] of order.entries()){
      const rate=steps[Math.floor(i*steps.length/order.length)]
      // Bursty outages have a 10% stationary probability and a mean three-frame duration.
      burst=burst?random()>=1/3:random()<1/27
      // Give all six methods the same loss draws for this photo. Small frames use fewer draws.
      const draws=Array.from({length:5},random)
      const chosen=auto.next()
      for(const method of methods){
        const baseline=method==='ABR-fit'
        const budget=method.startsWith('ROI-')?Number(method.slice(4)):chosen
        const r=find(name,baseline?'ABR-fit':'ROI-v3',budget)
        const packets=Math.ceil(r.bytes/chunkBytes)
        const dropped=draws.slice(0,packets).filter(u=>profile==='randomLoss'?u<.1:profile==='burstLoss'&&burst).length
        const linkMs=50+8*r.bytes/(rate*1000)
        const ackMs=linkMs+decode
        const totalMs=cost[r.method]+ackMs
        if(method==='Auto'){
          auto.observe({bytes:r.bytes,packets,dropped,ackMs,totalMs})
          if(seed===1) example.push({profile,i,name,rate,budget,bytes:r.bytes,dropped,totalMs:Math.round(totalMs)})
        }
        const row=sums[method]
        row.frames++
        row.bytes+=r.bytes
        row.linkMs+=linkMs
        row.labels+=r.tp+r.fn
        row.small+=r.small
        if(dropped){row.drops++;continue}
        row.arrivedBytes+=r.bytes
        row.totalMs+=totalMs
        row.tp+=r.tp
        row.smallTP+=r.smallTP
        row.fp+=r.fp
        if(totalMs<=deadlineMs) row.onTimeTP+=r.tp
        else row.late++
      }
    }
    for(const row of Object.values(sums)){
      assert.equal(row.labels,196)
      assert.equal(row.small,167)
      row.totalMs=Math.round(row.totalMs)
      row.linkMs=Math.round(row.linkMs)
      runs.push(row)
    }
  }
}
save('replay_runs',runs)
save('budget_trace',example)
console.log('PASS',runs.length,'runs,',runs.length*40,'replayed frames')
