import { detect, preload, type Box } from './detect'
import { encode, decode, uniformFit, type Frame, type Method, type Header } from './codec'
import { chunkBytes as chunk } from './budget'
import type { Wire, Message } from './link'

/** UI units: decimal KB per frame, ms of added delay, Mbps (0 = unpaced)
 * and loss in percent per application chunk. These are independent of ICE. */
export type Settings = {method:Method|'Compare', budget:number, delay:number, loss:number, rate:number, events:boolean, deep:boolean, auto?:boolean, progressive?:boolean, early?:boolean}
export type Result = {picture:HTMLCanvasElement, boxes:Box[], header:Header, bytes:number, ms:number, fallback?:boolean}
export type Transfer = Frame & {preview?:ArrayBuffer}
export const pause = (ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
export const payloadSize = (frame:Transfer)=>frame.bytes.byteLength+(frame.preview?.byteLength||0)

// Pace the two layers separately. Loss is injected before the reliable channel.
export async function transmit(wire:Wire, frame:Transfer, settings:Settings, draw=Math.random) {
  const {bytes,header,preview} = frame
  const {delay,loss,rate} = settings
  const packets = Math.ceil(bytes.byteLength/chunk)
  let dropped=0
  function deliver(data:ArrayBuffer){
    if(draw()*100<loss) dropped++
    else wire.send(data)
  }
  if(delay) await pause(delay)
  if(preview){
    if(rate) await pause(8*preview.byteLength/(rate*1000))
    wire.send(JSON.stringify({preview:header.id,early:!!settings.early}))
    deliver(preview)
  }
  wire.send(JSON.stringify({start:header.id,packets,method:header.method}))
  const begin=performance.now()
  for(let offset=0;offset<bytes.byteLength;offset+=chunk){
    const end=Math.min(offset+chunk,bytes.byteLength)
    if(rate){
      // Aim for the time each chunk should finish. This avoids adding the cost of every loop twice.
      const wait=begin+8*end/(rate*1000)-performance.now()
      if(wait>0) await pause(wait)
    }
    deliver(bytes.slice(offset,end))
  }
  wire.send('end')
  return {packets:packets+Number(!!preview),dropped}
}

/** Build one transfer. The optional preview spends part of the same cap.
 * In Compare mode, matchBytes is the actual ROI payload including preview.
 * The uniform baseline gets that many bytes for its single main layer. */
export async function prepare(photo:HTMLCanvasElement, boxes:Box[], settings:Settings, method:Method, id:number, comparison:number, matchBytes?:number):Promise<Transfer> {
  const budget=settings.budget*1000
  if(method==='ABR' && matchBytes!==undefined)
    return uniformFit(photo,Math.min(budget,matchBytes),id,settings.deep,comparison)
  if(settings.progressive && method!=='ABR' && budget>=10000 && boxes.length){
    // Keep the preview independent. Neither preview loss nor detail loss invalidates the other layer.
    const preview=await uniformFit(photo,Math.min(4000,Math.floor(budget*.22)),id,settings.deep,comparison)
    const main=await encode(photo,boxes,method,budget-preview.bytes.byteLength,id,comparison,settings.deep)
    if(main.header.tiles.length) return {...main,preview:preview.bytes}
  }
  return encode(photo,boxes,method,budget,id,comparison,settings.deep)
}

type Layer = Awaited<ReturnType<typeof decode>>
/** Consume ordered control messages and binary chunks for one peer.
 * Preview decode can finish after a new frame starts. The generation and
 * frame ID checks prevent a late callback from updating the new frame.
 * ACK follows reconstruction. The final reply follows receiver inference. */
export function receiver(wire:Wire, show:(result:Result)=>void, log:(s:string)=>void, preview:(p:HTMLCanvasElement|null)=>void, provisional?:(boxes:Box[])=>void) {
  let parts:ArrayBuffer[] = []
  let id=0, expected=0, busy=false, previewId=0, waitingForPreview=false
  let method:Method='ROI-v3', previewSize=0
  let layer:Promise<Layer|undefined>|undefined
  let generation=0
  let early=false
  let scan:Promise<{boxes:Box[],ms:number}|undefined>|undefined
  return async (message:Message)=>{
    if (busy) return
    try {
      if (message instanceof ArrayBuffer) {
        if(waitingForPreview){
          waitingForPreview=false
          const key=previewId, token=generation
          previewSize=message.byteLength
          if(message.byteLength<=chunk) layer=decode(message).then(frame=>{
            if(token!==generation||key!==previewId||key!==frame.header.id||frame.header.method!=='ABR') return
            if(!busy) preview(frame.picture)
            log('Preview decoded · frame '+key)
            if(early && !busy){
              // Receiver-only, provisional inference. Never delay ACK to wait for a preview.
              const begin=performance.now()
              scan=detect('receiver',frame.picture,frame.header.deep===true).then(boxes=>{
                const ms=Math.round(performance.now()-begin)
                if(generation===token && previewId===key && !busy){
                  provisional?.(boxes)
                  log('Provisional preview · '+boxes.length+' candidate(s) · frame '+key)
                  wire.send(JSON.stringify({id:key,early:true,count:boxes.length}))
                }
                return {boxes,ms}
              }).catch(()=>undefined)
            }
            return frame
          }).catch(()=>undefined)
        } else if(expected && parts.length<expected && message.byteLength<=chunk) parts.push(message)
        return
      }
      if (message!=='end') {
        const info = JSON.parse(message)
        if(Number.isSafeInteger(info.preview)&&info.preview>0){
          generation++
          previewId=info.preview
          early=info.early===true
          scan=undefined
          layer=undefined
          waitingForPreview=true
          return
        }
        if (!Number.isSafeInteger(info.start)||!Number.isInteger(info.packets)||info.packets<1||info.packets>50)
          throw Error('Invalid transfer')
        waitingForPreview=false
        parts=[]
        expected=info.packets
        id=info.start
        method=info.method==='ROI-v2'?'ROI-v2':'ROI-v3'
        if(id!==previewId){layer=undefined;scan=undefined;previewId=0}
        return
      }
      if (!expected) return
      busy=true
      const mark=performance.now()
      const fallback=parts.length!==expected
      // Only an intact preview from this frame can stand in for missing detail.
      const recovered=fallback ? await layer : undefined
      if(fallback&&!recovered){
        log('Frame '+id+' dropped · '+(expected-parts.length)+' missing chunks')
        wire.send(JSON.stringify({id,drop:true}))
        return
      }
      const bytes = recovered?undefined:await new Blob(parts).arrayBuffer()
      const {picture,header}=recovered??await decode(bytes!)
      if (header.id!==id) throw Error('Mismatched frame number')
      preview(picture)
      const decodeMs=Math.round(performance.now()-mark)
      // The picture is ready now. Send the ACK before waiting for the swimmer scan.
      wire.send(JSON.stringify({id,ack:true,decodeMs,fallback}))
      log('Frame '+id+(fallback?' · detail lost, scanning preview':' reconstructed · checking for swimmers'))
      const waiting = performance.now()
      await preload('receiver')
      const start = performance.now()
      if (start-waiting>=100) log('Receiver model wait · '+Math.round(start-waiting)+' ms')
      const prior=fallback ? await scan : undefined
      const boxes = prior?.boxes ?? await detect('receiver',picture,header.deep===true)
      const ms = prior?.ms ?? Math.round(performance.now()-start)
      show({picture,header:fallback?{...header,method}:header,boxes,bytes:bytes?.byteLength??previewSize,ms,fallback})
      wire.send(JSON.stringify({id,count:boxes.length,ms}))
    } catch (error) {
      log(String(error))
      wire.send(JSON.stringify({id,error:true}))
    } finally {
      if (busy) {preview(null); busy=false; expected=0; parts=[];layer=undefined;scan=undefined;previewId=0}
    }
  }
}

type Receipt={earlyMs:number,earlyCount:number,ackMs:number,decodeMs:number,detectMs:number,fallback:boolean,failed:boolean}
/** One outstanding frame per station. Ignore replies for other IDs. A
 * provisional count is informational, and ACK extends the wait for inference.
 * Only a result, drop, error or timeout completes the pending operation. */
export function sender(wire:Wire, log:(s:string)=>void, status:(s:string)=>void) {
  let timeout:ReturnType<typeof setTimeout>
  let pending:{id:number, start:number, receipt:Receipt, done:()=>void, fail:(e:Error)=>void} | undefined
  function reply(message:Message) {
    if (!pending || typeof message!=='string') return
    let answer
    try {answer=JSON.parse(message)} catch {return}
    if (answer.id!==pending.id) return
    const receipt=pending.receipt
    if(answer.early===true){
      if(Number.isSafeInteger(answer.count)&&answer.count>=0&&answer.count<=300){
        receipt.earlyMs=Math.round(performance.now()-pending.start)
        receipt.earlyCount=answer.count
        log('Preview reply · '+answer.count+' provisional candidate(s) after '+receipt.earlyMs+' ms · awaiting final scan')
      }
      return
    }
    if (answer.ack) {
      clearTimeout(timeout)
      status('Delivered · awaiting detection')
      timeout=setTimeout(()=>pending?.fail(Error('Delivered, but no detector response. Check the receiver.')),300000)
      receipt.ackMs=Math.round(performance.now()-pending.start)
      receipt.decodeMs=Number(answer.decodeMs)||0
      receipt.fallback=!!answer.fallback
      log('Delivery acknowledged in '+receipt.ackMs+' ms'+(receipt.fallback?' · preview only':''))
      return
    }
    if (answer.error) pending.fail(Error('Ground station could not process the image. Check its log.'))
    else {
      receipt.failed=!!answer.drop
      receipt.detectMs=Number(answer.ms)||0
      if (!answer.drop) log('Receiver found '+Number(answer.count)+' swimmer(s) in '+receipt.detectMs+' ms')
      pending.done()
    }
    pending=undefined
  }
  async function send(frame:Transfer, settings:Settings, draw=Math.random) {
    const {id,method} = frame.header
    log('Sending #'+id+' · '+method+' · '+(payloadSize(frame)/1000).toFixed(1)+' KB')
    const receipt:Receipt={earlyMs:0,earlyCount:0,ackMs:0,decodeMs:0,detectMs:0,fallback:false,failed:false}
    const pendingStart=performance.now()
    const complete = new Promise<void>((done,fail)=>{
      pending={id,start:pendingStart,receipt,done,fail}
    })
    timeout=setTimeout(()=>pending?.fail(Error('No delivery acknowledgement. Reconnect and retry.')),45000)
    try {
      let appBytes=0
      // Count outgoing control text as UTF-8 bytes too. WebRTC headers are outside this count.
      const counted:Wire={close:wire.close,send:data=>{
        wire.send(data)
        appBytes+=typeof data==='string'?new TextEncoder().encode(data).length:data.byteLength
      }}
      const [stats]=await Promise.all([transmit(counted,frame,settings,draw),complete])
      const sendMs=Math.round(performance.now()-pendingStart)
      return {...stats,...receipt,appBytes,sendMs}
    } finally { clearTimeout(timeout); pending=undefined }
  }
  return {send,reply,stats:wire.stats,cancel:()=>pending?.fail(Error('Disconnected'))}
}
