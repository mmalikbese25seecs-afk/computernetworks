import type { Box } from './detect'

export type Method = 'ROI-v2' | 'ROI-v3' | 'ABR'
/** Wire format: UTF-8 JSON, newline, background JPEG, optional tile mosaic.
 * 'background' is a byte length. The row-major tile IDs place each patch in
 * the full-resolution photo, in the same order as patches in the mosaic. */
export type Header = {
  id:number, comparison:number, deep:boolean, method:Method, width:number, height:number, budget:number,
  background:number, tiles:number[], quality:number, detail:number
}
export type Frame = { header:Header, bytes:ArrayBuffer }
const tile = 64

export function canvas(w:number,h:number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1,Math.round(w))
  c.height = Math.max(1,Math.round(h))
  return c
}

// Keep the original shape. The long side stops at 1920 px to limit memory use.
export function snapshot(image:ImageBitmap | HTMLVideoElement) {
  const w = image instanceof HTMLVideoElement ? image.videoWidth : image.width
  const h = image instanceof HTMLVideoElement ? image.videoHeight : image.height
  if (!w || !h) throw Error('No frame available yet.')
  const scale = Math.min(1,1920/Math.max(w,h))
  const frame = canvas(w*scale,h*scale)
  frame.getContext('2d')!.drawImage(image,0,0,frame.width,frame.height)
  return frame
}

function jpeg(source:HTMLCanvasElement, quality:number) {
  return new Promise<Blob>((resolve,reject) => source.toBlob(
    blob=>blob ? resolve(blob) : reject(Error('JPEG encoding failed')), 'image/jpeg', quality/100))
}

// A tile number identifies its position in the full image.
function regions(photo:HTMLCanvasElement, boxes:Box[], padding:number, priority:boolean) {
  const chosen = new Set<number>()
  const columns = Math.ceil(photo.width/tile)
  const maxArea=Math.max(1,...boxes.map(b=>b.w*b.h))
  for (const {x,y,w,h,score} of boxes) {
    // Proposal section 2, alpha = 0.5. Protect the complete box and spend
    // extra context pixels on smaller and less certain candidates first.
    // At score 0.60 and half the largest area, the weight is 0.45.
    // With 40 px of padding this adds 18 px before rounding to the tile grid.
    const weight=.5*(1-score)+.5*(1-w*h/maxArea)
    const margin=priority ? Math.round(padding*weight) : padding
    const right = Math.min(photo.width-1, x+w+margin)
    const bottom = Math.min(photo.height-1, y+h+margin)
    for (let r=Math.floor(Math.max(0,y-margin)/tile); r<=Math.floor(bottom/tile); r++)
      for (let c=Math.floor(Math.max(0,x-margin)/tile); c<=Math.floor(right/tile); c++)
        chosen.add(r*columns+c)
  }
  return [...chosen]
}

// Pack and unpack use the very same positions in opposite directions.
function copyTiles(photo:HTMLCanvasElement, mosaic:HTMLCanvasElement | ImageBitmap, ids:number[], unpack:boolean) {
  const columns = Math.ceil(photo.width/tile), across = Math.ceil(Math.sqrt(ids.length))
  const ctx = (unpack ? photo : mosaic as HTMLCanvasElement).getContext('2d')!
  ids.forEach((id,i)=>{
    // x,y locate the square in the photo. u,v locate it in the packed JPEG.
    const x=id%columns*tile, y=Math.floor(id/columns)*tile
    const u=i%across*tile, v=Math.floor(i/across)*tile
    if (unpack) ctx.drawImage(mosaic,u,v,tile,tile,x,y,tile,tile)
    else ctx.drawImage(photo,x,y,tile,tile,u,v,tile,tile)
  })
}

// Each row gives background scale, JPEG quality, tile quality and extra margin.
// Preserve context around missed swimmers. At low budgets shrink the margin
// before lowering the background quality. Never send a tile's pixels twice.
const roi = [[1,65,92,24],[1,50,90,16],[1,40,88,10],[1,30,85,6],
             [1,25,75,4],[1,20,65,2],[1,12,55,0],[.5,20,60,0],
             // On tight links retain every scout region at native resolution.
             // Scale only the background, then reduce tile quality if needed.
             [.5,12,45,0],[.25,25,45,0],[.25,15,30,0],[.125,15,20,0]]
const abr = [90,70,50,30,20,10].map(q=>[1,q,0,0]).concat([[.5,30,0,0],[.5,10,0,0],[.25,10,0,0],[.125,5,0,0]])
const priorityRoi = [[1,65,92,28],[1,48,90,22],[1,35,86,18],[1,24,80,14],
                     [.5,38,84,14],[.5,25,76,10],[.5,18,65,8],[.375,22,60,7],
                     [.25,25,55,6],[.25,18,40,4],[.125,18,32,2],[.125,15,20,0]]

// A rate-matched uniform baseline. Prefer the largest usable resolution, then
// search JPEG quality at that resolution. Never pad a frame to meet a target.
export async function uniformFit(photo:HTMLCanvasElement, budget:number, id:number, deep=false, comparison=0):Promise<Frame> {
  const {width,height}=photo
  for (const scale of [1,.75,.5,.375,.25,.125,.0625]){
    const base=scale===1?photo:canvas(width*scale,height*scale)
    if (base!==photo) base.getContext('2d')!.drawImage(photo,0,0,base.width,base.height)
    let lo=scale===.0625?1:12, hi=95, best:Frame|undefined
    while(lo<=hi){
      // Check the lowest quality first. If it fits, search for the highest one that still fits.
      const quality:number=best?Math.floor((lo+hi)/2):lo
      const background=await jpeg(base,quality)
      const header:Header={id,comparison,deep,method:'ABR',width,height,budget,
        background:background.size,tiles:[],quality,detail:0}
      const payload=new Blob([JSON.stringify(header),'\n',background])
      if(payload.size<=budget){
        best={header,bytes:await payload.arrayBuffer()}
        lo=quality+1
      } else hi=quality-1
    }
    if(best) return best
  }
  throw Error('No uniform JPEG fits this payload.')
}

/** Choose the first complete payload that fits the byte ceiling. An ROI
 * method with zero tiles identifies a whole-frame fallback. Detector boxes
 * never enter the header, so the receiver must make its own predictions. */
export async function encode(photo:HTMLCanvasElement, boxes:Box[], method:Method, budget:number, id:number, comparison=0, deep=false, fixedMargin=false):Promise<Frame> {
  const {width,height} = photo
  // If no tile encoding fits, try the same whole-image fallback as ABR.
  const choices = method!=='ABR' && boxes.length ? [...(method==='ROI-v3'?priorityRoi:roi),...abr] : abr
  for (const [scale,quality,detail,margin] of choices) {
    // For the control run, give every box half the available margin.
    // The ladder, image, scout and frame header stay the same.
    const padding = Math.round(margin*Math.min(1,width/1280))
    const tiles = detail ? regions(photo,boxes,fixedMargin?Math.round(padding/2):padding,method==='ROI-v3'&&!fixedMargin) : []
    let base = photo
    if (scale!==1 || tiles.length) {
      base = canvas(width*scale,height*scale)
      const ctx=base.getContext('2d')!
      ctx.drawImage(photo,0,0,base.width,base.height)
      const cols=Math.ceil(width/tile)
      // Cover the detail squares in the background. Their pixels are already in the other JPEG.
      ctx.fillStyle='#54777c'
      for(const index of tiles) {
        ctx.fillRect(index%cols*tile*scale,Math.floor(index/cols)*tile*scale,tile*scale,tile*scale)
      }
    }
    const background = await jpeg(base,quality)
    if (background.size>budget) continue
    const header = {id,comparison,deep,method,width,height,budget,background:background.size,tiles,quality,detail}
    const parts:BlobPart[] = [JSON.stringify(header),'\n',background]
    if (tiles.length) {
      const across = Math.ceil(Math.sqrt(tiles.length))
      const mosaic = canvas(across*tile, Math.ceil(tiles.length/across)*tile)
      copyTiles(photo,mosaic,tiles,false)
      parts.push(await jpeg(mosaic,detail))
    }
    const payload = new Blob(parts)
    if (payload.size<=budget) return {header, bytes:await payload.arrayBuffer()}
  }
  throw Error('Increase the frame budget to fit this photo.')
}

// Rebuild purely from transmitted bytes. The original image and boxes stay at the sender.
export async function decode(bytes:ArrayBuffer) {
  // The first newline ends the header. Its byte count tells where the second JPEG starts.
  const split = new Uint8Array(bytes).indexOf(10)
  if (split<0 || split>8192) throw Error('Invalid frame header')
  const header:Header = JSON.parse(new TextDecoder().decode(bytes.slice(0,split)))
  const {width,height,tiles,background,method} = header
  const count = Math.ceil(width/tile)*Math.ceil(height/tile)
  if (![width,height].every(v=>Number.isInteger(v)&&v>0&&v<=1920) ||
      !['ROI-v2','ROI-v3','ABR'].includes(method) || !Array.isArray(tiles) || tiles.length>count ||
      tiles.some(n=>!Number.isInteger(n)||n<0||n>=count) ||
      new Set(tiles).size!==tiles.length || (method==='ABR' && tiles.length>0) ||
      !Number.isInteger(background) || background<=0 ||
      (tiles.length ? background+split+1>=bytes.byteLength : background+split+1!==bytes.byteLength) ||
      bytes.byteLength>header.budget ||
      ![header.id,header.budget,header.quality,header.detail].every(Number.isSafeInteger)) throw Error('Invalid frame')
  const picture = canvas(width,height)
  const end = split+1+background
  const base = await createImageBitmap(new Blob([bytes.slice(split+1,end)]))
  picture.getContext('2d')!.drawImage(base,0,0,width,height)
  base.close()
  if (tiles.length) {
    const mosaic = await createImageBitmap(new Blob([bytes.slice(end)]))
    try {
      const across=Math.ceil(Math.sqrt(tiles.length))
      if (mosaic.width!==across*tile || mosaic.height!==Math.ceil(tiles.length/across)*tile)
        throw Error('Invalid tile dimensions')
      copyTiles(picture,mosaic,tiles,true)
    } finally { mosaic.close() }
  }
  return {picture,header}
}
