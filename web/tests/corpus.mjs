// Encode each labeled photo once. Store only local payloads under runs/.
// An independent receiver sees the reconstructed image, without any sender hints.
import {writeFileSync, mkdirSync, readFileSync, appendFileSync, readdirSync} from 'node:fs'
import path from 'node:path'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'

export async function corpus({page,main,data,routes,labels,score,output}){
  const raw=output+'/payloads'
  mkdirSync(raw,{recursive:true})
  const log=output+'/detections.jsonl'
  const extra='../runs/extra'
  const names=readdirSync(extra+'/images/val').filter(n=>/^\d+\.jpg$/.test(n)).sort()
  assert.equal(names.length,23)
  assert.equal(new Set([...names,...main]).size,63)
  writeFileSync(log,'')
  await page.evaluate(()=>{
    // Luma PSNR and mean non-overlapping 8x8 block SSIM. Include partial edge blocks.
    window.compareLuma=(a,b)=>{
      const {width:w,height:h}=a
      const pixels=c=>c.getContext('2d').getImageData(0,0,w,h).data
      const x=pixels(a),y=pixels(b)
      const Y=(v,i)=>.299*v[i]+.587*v[i+1]+.114*v[i+2]
      let error=0,ssim=0,count=0
      for(let top=0;top<h;top+=8)for(let left=0;left<w;left+=8){
        let sx=0,sy=0,xx=0,xy=0,yy=0,n=0
        for(let j=top;j<Math.min(top+8,h);j++)for(let i=left;i<Math.min(left+8,w);i++){
          const k=(j*w+i)*4,p=Y(x,k),q=Y(y,k)
          sx+=p;sy+=q;xx+=p*p;xy+=p*q;yy+=q*q;n++;error+=(p-q)**2
        }
        sx/=n;sy/=n
        const c1=2.55**2,c2=7.65**2
        ssim+=((2*sx*sy+c1)*(2*(xy/n-sx*sy)+c2))/((sx*sx+sy*sy+c1)*(xx/n+yy/n-sx*sx-sy*sy+c2))
        count++
      }
      return {psnr:10*Math.log10(255**2*w*h/error),ssim:ssim/count}
    }
  })
  let id=0
  for(const [group,folder,list] of [['pilot',data,main],['extra',extra,names]]){
    for(const name of list){
      id++
      const input=readFileSync(path.join(folder,'images/val',name))
      routes.set('/input',['image/jpeg',input])
      const dims=await page.evaluate(async()=>{
        const bitmap=await loadImage('/input')
        window.photo=codec.snapshot(bitmap)
        bitmap.close()
        const t=performance.now()
        window.boxes=await detector.detect('scout',photo)
        return [photo.width,photo.height,performance.now()-t]
      })
      const truth=labels(folder,name,...dims)
      for(const cap of [10,25]){
        let ceiling=cap*1000
        for(const method of ['ROI','JPEG']){
          const r=await page.evaluate(async({method,id,ceiling})=>{
            const start=performance.now()
            const frame=method==='ROI'?await codec.encode(photo,boxes,'ROI-v3',ceiling,id):
              await codec.uniformFit(photo,ceiling,id)
            const encoded=performance.now()
            const {picture}=await codec.decode(frame.bytes)
            const decoded=performance.now()
            const pred=await detector.detect('receiver',picture)
            const detected=performance.now()
            return {pred,encMs:encoded-start,decMs:decoded-encoded,inferMs:detected-decoded,
              ...compareLuma(photo,picture),payload:Array.from(new Uint8Array(frame.bytes))}
          },{method,id,ceiling})
          // Store the bytes separately. The checksum connects each packet trial to the right detector row.
          const {payload,...stats}=r
          const bytes=Buffer.from(payload)
          assert.ok(bytes.length>0&&bytes.length<=ceiling)
          ceiling=bytes.length
          const file=id+'-'+cap+'-'+method+'.bin'
          writeFileSync(path.join(raw,file),bytes)
          const row={id,group,name,cap,method,file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
            scoutMs:method==='ROI'?dims[2]:0,...stats,truth,...score(truth,r.pred.filter(b=>b.score>=.25))}
          appendFileSync(log,JSON.stringify(row)+'\n')
        }
      }
      console.log('Measured',id,'of 63',group,name)
    }
  }
}
