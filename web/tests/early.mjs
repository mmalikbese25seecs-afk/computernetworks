// Paired current-code trials. Identical two-layer payload, warmed receiver.
// Only the preview scan switch changes within a pair. Scoring remains in Node.
import {readFileSync} from 'node:fs'
import path from 'node:path'
import {strict as assert} from 'node:assert'

export async function earlyStudy({page,main,data,routes,writer,labels,score}){
  await page.evaluate(async()=>{
    window.m=await import('/mission')
    const link=await import('/link')
    let receive
    await new Promise((resolve,reject)=>{
      link.local({
        ready:wire=>{
          receive=m.receiver(wire,r=>window.result=r,()=>{},()=>{},boxes=>window.first=boxes)
          resolve()
        },
        failed:reject,receive:msg=>receive(msg)
      },msg=>window.tx.reply(msg)).then(wire=>window.tx=m.sender(wire,()=>{},()=>{})).catch(reject)
    })
    while(!window.tx) await m.pause(5)
  })
  // Keep the original labels in Node so an early guess can be checked after the reply arrives.
  const save=writer('early')
  for(const rate of [.25,2]){
    for(let rep=0;rep<3;rep++){
      for(let i=0;i<8;i++){
        const name=main[i*5]
        routes.set('/input',['image/jpeg',readFileSync(path.join(data,'images/val',name))])
        const pair=await page.evaluate(async({rate,i,rep})=>{
          const image=await loadImage('/input')
          const photo=codec.snapshot(image)
          image.close()
          const boxes=await detector.detect('scout',photo)
          const config={progressive:true,rate,delay:50,loss:0,deep:false,budget:25}
          const frame=await m.prepare(photo,boxes,config,'ROI-v3',i+1,0)
          const samples=[]
          for(const early of (i+rep)%2?[true,false]:[false,true]){
            window.first=null
            window.result=null
            const stats=await tx.send(frame,{...config,early})
            samples.push({early:Number(early),sendMs:stats.sendMs,ackMs:stats.ackMs,
              earlyMs:stats.earlyMs,earlyCount:stats.earlyCount,previewBytes:frame.preview?.byteLength||0,
              bytes:m.payloadSize(frame),first:window.first,final:result.boxes})
          }
          return {width:photo.width,height:photo.height,samples}
        },{rate,i,rep})
        const truth=labels(data,name,pair.width,pair.height)
        assert.deepEqual(pair.samples[0].final,pair.samples[1].final)
        for(const {first,final,...row} of pair.samples){
          assert.equal(row.earlyCount,first?.length||0)
          const provisional=score(truth,first||[])
          save({rate,rep,name,...row,earlyTP:provisional.tp,earlyFP:provisional.fp,...score(truth,final)})
        }
        console.log(rate,rep,name,pair.samples.map(r=>[r.earlyMs,r.sendMs]))
      }
    }
  }
}
