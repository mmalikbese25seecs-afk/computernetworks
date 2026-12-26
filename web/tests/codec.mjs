import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge',headless:true})
try {
  const page=await browser.newPage()
  const js=ts.transpile(readFileSync('core/codec.ts','utf8'),{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext
  })
  await page.evaluate(async source=>{
    const {canvas,encode,decode}=await import(URL.createObjectURL(new Blob([source],{type:'text/javascript'})))
    function check(ok,reason){if(!ok) throw Error(reason)}
    // Odd dimensions leave partial tiles on two sides. This catches errors at image edges.
    const photo=canvas(333,259)
    const ctx=photo.getContext('2d')
    ctx.fillStyle='#123456'
    ctx.fillRect(0,0,333,259)
    ctx.fillStyle='#ff0000'
    ctx.fillRect(320,256,13,3)
    const edge={x:320,y:256,w:13,h:3,score:.9}
    const frame=await encode(photo,[edge,edge],'ROI-v2',60000,4)
    const {picture,header}=await decode(frame.bytes)
    check(header.tiles.includes(29)&&new Set(header.tiles).size===header.tiles.length,'Missing or repeated edge tile')
    const pixel=picture.getContext('2d').getImageData(325,256,1,1).data
    check(pixel[0]>180 && pixel[1]<60,'Edge tile misplaced')
    const empty=await encode(photo,[],'ROI-v2',5000,5)
    check(!empty.header.tiles.length && empty.bytes.byteLength<=5000,'No-box fallback')
    const split=new Uint8Array(frame.bytes).indexOf(10)
    async function invalid(changes,payload=frame.bytes.slice(split+1)){
      const bytes=await new Blob([JSON.stringify({...header,...changes}),'\n',payload]).arrayBuffer()
      try {await decode(bytes)} catch {return}
      throw Error('Accepted malformed frame '+JSON.stringify(changes))
    }
    await invalid({tiles:[29,29]})
    await invalid({tiles:[30]})
    await invalid({budget:1})
    await invalid({},frame.bytes.slice(split+1,split+1+header.background))
    await invalid({tiles:[29]}) // wrong mosaic size
    await invalid({method:'ABR'})
    await invalid({tiles:[]}) // unexpected trailing data

    const noise=canvas(1920,1920)
    const nctx=noise.getContext('2d')
    const data=nctx.createImageData(1920,1920)
    let seed=353
    const pixels=new Uint32Array(data.data.buffer)
    for(let i=0;i<pixels.length;i++){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0
      pixels[i]=0xff000000|(seed>>>8)
    }
    nctx.putImageData(data,0,0)
    for(const budget of [5000,10000,25000,60000,250000]){
      for(const method of ['ROI-v3','ROI-v2','ABR']){
        const encoded=await encode(noise,[{x:20,y:20,w:90,h:120,score:.8}],method,budget,1)
        check(encoded.bytes.byteLength<=budget,'Budget exceeded')
        const rebuilt=await decode(encoded.bytes)
        check(rebuilt.picture.width===1920&&rebuilt.picture.height===1920,'Dimensions changed')
      }
    }
  },js)
  console.log('PASS edge placement, duplicate suppression, empty fallback, malformed frames and 5–250 KB budgets')
}finally{await browser.close()}
