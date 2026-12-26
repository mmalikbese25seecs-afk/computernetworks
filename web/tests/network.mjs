import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

// Use a tiny fake decoder and wire for the loss cases. The browser tests cover the real models.
const load=async(name,imports={})=>{
  let js=ts.transpile(readFileSync('core/'+name+'.ts','utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})
  for(const [key,source] of Object.entries(imports)) js=js.replace('./'+key,'data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
  return import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
}
const {controller,canScanEarly}=await load('budget')
assert.equal(canScanEarly(18000,.25),true)
assert.equal(canScanEarly(18000,2),false)
assert.equal(canScanEarly(18000,0),false)
assert.equal(canScanEarly(18000,0,{bytes:20000,ackMs:780,detectMs:440,decodeMs:5}),true)
assert.equal(canScanEarly(18000,.25,{bytes:20000,ackMs:780,detectMs:850,decodeMs:5}),false)
const auto=controller()
assert.equal(auto.next(),25)
const fast={bytes:10000,ackMs:20,totalMs:650,dropped:0,packets:1}
auto.observe(fast)
assert.equal(auto.observe(fast).budget,60)
assert.equal(auto.observe({...fast,ackMs:350}).budget,10)
assert.equal(auto.observe({...fast,dropped:1}).budget,10)
for(let i=0;i<12;i++) auto.observe(fast)
assert.equal(auto.next(),60)
assert.equal(auto.observe({...fast,totalMs:1501}).budget,10)
assert.equal(auto.observe(fast).budget,10)
// Isolate the wire protocol. The browser tests exercise real encoding and inference.
const {sender,receiver}=await load('mission',{
  detect:'export const preload=async()=>{},detect=async()=>[]',
  codec:'export const decode=async b=>({header:{id:1,method:"ABR"},picture:{length:b.byteLength}}), encode=()=>{}, uniformFit=()=>{}',
  budget:'export const chunkBytes=12000'
})
for(const [draws,expected] of [
  [[1,1,1],'full'],[[0,1,1],'full'],[[1,0,1],'preview'],[[1,1,0],'preview'],[[0,0,1],'drop']
]){
  let shown
  const tx=sender({send:msg=>receive(msg)},()=>{},()=>{})
  const receive=receiver({send:msg=>tx.reply(msg)},result=>shown=result,()=>{},()=>{})
  const frame={header:{id:1,method:'ROI-v3'},bytes:new ArrayBuffer(15000),preview:new ArrayBuffer(2500)}
  const status=await tx.send(frame,{delay:0,loss:50,rate:0},()=>draws.shift())
  assert.equal(status.packets,3)
  assert.equal(status.failed,expected==='drop')
  assert.equal(status.fallback,expected==='preview')
  assert.equal(shown?.picture.length,expected==='full'?15000:expected==='preview'?2500:undefined)
  // Re-use the channel. A later drop cannot show a previous preview.
  const second=await tx.send({...frame,preview:undefined},{delay:0,rate:0,loss:100})
  assert.ok(second.failed&&!second.fallback)
}
console.log('PASS feedback, deadline, full delivery, independent loss, recovery and stale-preview isolation')
