// Run with node results/paired_check.mjs. Frame-level sensitivity only.
// Each resample keeps both methods on the same set of frames.
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const csv=readFileSync(new URL('proposal_val_fast_frames.csv',import.meta.url),'utf8')
const [head,...lines]=csv.trim().split(/\r?\n/)
const keys=head.split(',')
const rows=lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],i<2?v:+v])))
let seed=353
function random(){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  return seed/4294967296
}
for(const budget of [10,15,25]){
 const roi=rows.filter(r=>r.budget===budget&&r.method==='ROI-v3')
 const pairs=roi.map(r=>{
   const abr=rows.find(s=>s.budget===budget&&s.method==='ABR-fit'&&s.name===r.name)
   assert.equal(abr.small,r.small)
   assert.ok(abr.bytes<=r.bytes&&r.bytes<=budget*1000)
   return {count:r.small,delta:r.smallTP-abr.smallTP}
 })
 const samples=[]
 for(let i=0;i<10000;i++){
   let found=0,n=0
   for(let j=0;j<pairs.length;j++){
     const item=pairs[Math.floor(random()*pairs.length)]
     found+=item.delta;n+=item.count
   }
   if(n) samples.push(100*found/n)
 }
 samples.sort((a,b)=>a-b)
 const quantile=q=>samples[Math.floor(q*samples.length)].toFixed(2)
 console.log(budget,'KB. Frames with more, equal or fewer small matches:',
   [1,0,-1].map(sign=>pairs.filter(r=>Math.sign(r.delta)===sign).length),
   '95% paired frame bootstrap interval in percentage points:',quantile(.025),quantile(.975))
}
