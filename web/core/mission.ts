import { detect, preload, type Box } from './detect'
import { encode, decode, type Frame, type Method, type Header } from './codec'
import type { Wire, Message } from './link'

export type Settings = {method:Method|'Compare', budget:number, delay:number, loss:number, rate:number, events:boolean, deep:boolean}
export type Result = {picture:HTMLCanvasElement, boxes:Box[], header:Header, bytes:number, ms:number}
export const pause = (ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
const chunk = 12000

// Loss is applied to application chunks before WebRTC. A partial JPEG is discarded.
export async function transmit(wire:Wire, frame:Frame, settings:Settings) {
  const {bytes,header} = frame
  const {delay,loss,rate} = settings
  const packets = Math.ceil(bytes.byteLength/chunk)
  wire.send(JSON.stringify({start:header.id,packets}))
  const wait = delay + (rate ? 8*bytes.byteLength/(rate*1000) : 0)
  if (wait>0) await pause(wait)
  let dropped = 0
  for (let offset=0; offset<bytes.byteLength; offset+=chunk) {
    if (Math.random()*100 < loss) dropped++
    else wire.send(bytes.slice(offset,offset+chunk))
  }
  wire.send('end')
  return {packets,dropped}
}

export async function prepare(photo:HTMLCanvasElement, boxes:Box[], settings:Settings, method:Method, id:number, comparison:number) {
  return encode(photo,boxes,method,settings.budget*1000,id,comparison,settings.deep)
}

// No access to the sender's image, predictions or controls.
export function receiver(wire:Wire, show:(result:Result)=>void, log:(s:string)=>void, preview:(p:HTMLCanvasElement|null)=>void) {
  let parts:ArrayBuffer[] = []
  let id=0, expected=0, busy=false
  return async (message:Message)=>{
    if (busy) return
    try {
      if (message instanceof ArrayBuffer) {
        if (expected && parts.length<expected && message.byteLength<=chunk) parts.push(message)
        return
      }
      if (message!=='end') {
        const info = JSON.parse(message)
        if (!Number.isSafeInteger(info.start)||!Number.isInteger(info.packets)||info.packets<1||info.packets>50)
          throw Error('Invalid transfer')
        parts=[]
        expected=info.packets
        id=info.start
        return
      }
      if (!expected) return
      busy=true
      if (parts.length!==expected) {
        log('Frame '+id+' dropped · '+(expected-parts.length)+' missing chunks')
        wire.send(JSON.stringify({id,drop:true}))
        return
      }
      const bytes = await new Blob(parts).arrayBuffer()
      const {picture,header} = await decode(bytes)
      if (header.id!==id) throw Error('Mismatched frame number')
      preview(picture)
      wire.send(JSON.stringify({id,ack:true}))
      log('Frame '+id+' reconstructed · checking for swimmers')
      // A paired sender can deliver before the receiver finishes downloading
      // the model. Separate the cold start from inference on the decoded frame.
      const waiting = performance.now()
      await preload('receiver')
      const start = performance.now()
      if (start-waiting>=100) log('Receiver model wait · '+Math.round(start-waiting)+' ms')
      const boxes = await detect('receiver',picture,header.deep===true)
      const ms = Math.round(performance.now()-start)
      show({picture,header,boxes,bytes:bytes.byteLength,ms})
      wire.send(JSON.stringify({id,count:boxes.length,ms}))
    } catch (error) {
      log(String(error))
      wire.send(JSON.stringify({id,error:true}))
    } finally {
      if (busy) { preview(null); busy=false; expected=0; parts=[] }
    }
  }
}

// Wait for the ground station's result before sending another frame.
export function sender(wire:Wire, log:(s:string)=>void, status:(s:string)=>void) {
  let timeout:ReturnType<typeof setTimeout>
  let pending:{id:number, start:number, done:()=>void, fail:(e:Error)=>void} | undefined
  function reply(message:Message) {
    if (!pending || typeof message!=='string') return
    let answer
    try {answer=JSON.parse(message)} catch {return}
    if (answer.id!==pending.id) return
    if (answer.ack) {
      clearTimeout(timeout)
      status('Delivered · awaiting detection')
      timeout=setTimeout(()=>pending?.fail(Error('Delivered, but no detector response. Check the receiver.')),300000)
      log('Delivery acknowledged in '+Math.round(performance.now()-pending.start)+' ms')
      return
    }
    if (answer.error) pending.fail(Error('Ground station could not process the image. Check its log.'))
    else {
      if (!answer.drop) log('Receiver found '+Number(answer.count)+' swimmer(s) in '+Number(answer.ms)+' ms')
      pending.done()
    }
    pending=undefined
  }
  async function send(frame:Frame, settings:Settings) {
    const {id,method} = frame.header
    log('Sending #'+id+' · '+method+' · '+(frame.bytes.byteLength/1000).toFixed(1)+' KB')
    const complete = new Promise<void>((done,fail)=>{
      pending={id,start:performance.now(),done,fail}
    })
    timeout=setTimeout(()=>pending?.fail(Error('No delivery acknowledgement. Reconnect and retry.')),45000)
    try {
      const [stats]=await Promise.all([transmit(wire,frame,settings),complete])
      return stats
    } finally { clearTimeout(timeout); pending=undefined }
  }
  return {send,reply,cancel:()=>pending?.fail(Error('Disconnected'))}
}
