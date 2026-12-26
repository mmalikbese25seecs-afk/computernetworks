import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import path from 'node:path'

// Each number is a link speed in Mbps. A changing profile uses the next speed on each send.
export const profiles={
  excellent:[8], normal:[2], weak:[.5], critical:[.25],
  collapse:[4,4,4,4,.3,.3,.3,.3], recovery:[.3,.3,.3,.3,4,4,4,4],
  unstable:[2,.25,4,.5,.25,8,.3,2]
}

export async function live({page,main,data,routes,writer,labels,score}){
  const save=writer('live_frames')
  await page.evaluate(async()=>{
    const link=await import('/link')
    window.m=await import('/mission')
    window.policy=await import('/budget')
    let receive
    const opened=new Promise((resolve,reject)=>{
      link.local({
        ready:wire=>{
          receive=m.receiver(wire,r=>window.result=r,()=>{},p=>{if(p&&!window.previewMs) window.previewMs=Math.round(performance.now()-window.begin)})
          resolve()
        },
        failed:reject,receive:message=>receive(message)
      },message=>tx.reply(message)).then(wire=>window.tx=m.sender(wire,()=>{},()=>{})).catch(reject)
    })
    await opened
    while(!window.tx) await m.pause(5)
  })
  for(const [profile,rates] of Object.entries({...profiles,preview:[.3]})){
    await page.evaluate(()=>{window.control=policy.controller()})
    for(let index=0;index<8;index++){
      const name=main[index*5]
      routes.set('/input',['image/jpeg',readFileSync(path.join(data,'images/val',name))])
      const rate=rates[index%rates.length]
      const pair=await page.evaluate(async({rate,index,profile})=>{
        const image=await loadImage('/input')
        const base=codec.snapshot(image)
        const progressive=profile==='preview'
        const budget=progressive?25:control.next()
        const settings={budget,delay:50,loss:progressive?50:0,rate,events:false,deep:false,progressive}
        const rows=[]
        // Measure a separate ROI encoding solely to allocate the matched ceiling when ABR runs first.
        const firstABR=!progressive && index%2===1
        const id=2*index+1
        let match=firstABR?m.payloadSize(await m.prepare(base,await detector.detect('scout',base),settings,'ROI-v3',id,0)):undefined
        for(const method of progressive?['ROI-v3']:firstABR?['ABR','ROI-v3']:['ROI-v3','ABR']){
          window.result=null
          window.previewMs=0
          window.begin=performance.now()
          const photo=codec.snapshot(image)
          const t=performance.now()
          const boxes=method==='ABR'?[]:await detector.detect('scout',photo)
          const u=performance.now()
          const frame=await m.prepare(photo,boxes,settings,method,id+Number(method==='ABR'),0,match)
          const bytes=m.payloadSize(frame)
          if(method==='ROI-v3') match=bytes
          const v=performance.now()
          // Even trials force the first detail chunk to be lost. Odd trials lose nothing.
          let chunk=0
          const receipt=await tx.send(frame,settings,()=>progressive && index%2===0 && frame.preview && ++chunk===2?0:1)
          const totalMs=Math.round(performance.now()-begin)
          if(method==='ROI-v3') control.observe({...receipt,totalMs,bytes})
          rows.push({method:method==='ABR'?'ABR-fit':'ROI-v3',budget,bytes,
            captureMs:Math.round(t-begin),scoutMs:Math.round(u-t),encMs:Math.round(v-u),
            ...receipt,previewBytes:frame.preview?.byteLength||0,previewMs:frame.preview?previewMs:0,
            totalMs,pred:result?.boxes||[]})
        }
        image.close()
        return {width:base.width,height:base.height,rows}
      },{rate,index,profile})
      const truth=labels(data,name,pair.width,pair.height)
      const roi=pair.rows.find(r=>r.method==='ROI-v3')
      for(const {pred,...row} of pair.rows){
        assert.ok(row.bytes<=roi.bytes && roi.bytes<=roi.budget*1000)
        assert.ok(!row.failed)
        if(row.dropped) assert.ok(row.fallback)
        save({profile,index,name,rate,...row,...score(truth,pred)})
      }
      console.log(profile,index,name,roi.budget,roi.totalMs,roi.fallback)
    }
  }
}
