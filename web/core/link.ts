// One ordered WebRTC data channel per session.
export type Wire = { send:(data:string|ArrayBuffer)=>void, close:()=>void }
export type Message = string | ArrayBuffer
type Hooks = { ready:(wire:Wire)=>void, receive:(message:Message)=>void, failed:(reason:string)=>void }

// Two real peer connections on the same laptop need no signaling server.
export async function local(hooks:Hooks, replies:(message:Message)=>void) {
  const drone = new RTCPeerConnection(), ground = new RTCPeerConnection()
  const send = drone.createDataChannel('photo')
  const close = ()=>{ drone.close(); ground.close() }
  send.binaryType = 'arraybuffer'
  send.onmessage = event=>replies(event.data)
  drone.onicecandidate = e=>{ if (e.candidate) void ground.addIceCandidate(e.candidate) }
  ground.onicecandidate = e=>{ if (e.candidate) void drone.addIceCandidate(e.candidate) }
  ground.ondatachannel = ({channel})=>{
    channel.binaryType='arraybuffer'
    channel.onmessage = event=>hooks.receive(event.data)
    hooks.ready({send:data=>channel.send(data as ArrayBuffer),close})
  }
  send.onopen = ()=>{ /* Receiver opens after the handshake. */ }
  drone.onconnectionstatechange = ()=>{
    if (drone.connectionState==='failed') hooks.failed('Local connection failed. Reconnect to try again.')
  }
  try {
    await drone.setLocalDescription(await drone.createOffer())
    await ground.setRemoteDescription(drone.localDescription!)
    await ground.setLocalDescription(await ground.createAnswer())
    await drone.setRemoteDescription(ground.localDescription!)
    return {send:(data:Message)=>send.send(data as ArrayBuffer),close}
  } catch (error) { close(); throw error }
}

// Exchange short-lived connection details over HTTPS. Photos only use the data channel.
export function pair(role:'sender'|'receiver', code:string, hooks:Hooks, waiting:()=>void) {
  const pc = new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]})
  const stop = new AbortController()
  const close = ()=>{stop.abort();pc.close()}
  const failed = (reason:string)=>{if(!stop.signal.aborted) hooks.failed(reason)}
  const bind = (channel:RTCDataChannel)=>{
    channel.binaryType='arraybuffer'
    channel.onmessage=e=>hooks.receive(e.data)
    channel.onopen=()=>hooks.ready({send:data=>channel.send(data as ArrayBuffer),close})
    channel.onclose=()=>failed('Peer disconnected. Start a new pairing.')
  }
  pc.onconnectionstatechange=()=>{
    if(pc.connectionState==='failed') failed('Direct link blocked. Try a personal hotspot or Both stations.')
  }
  async function signal(type:'offer'|'answer',sdp?:string) {
    const res=await fetch('/api/signal',{method:'POST',signal:stop.signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({code,type,sdp})})
    if(!res.ok) throw Error('Pairing service unavailable. Try Both stations.')
    return (await res.json()).sdp as string|undefined
  }
  async function publish(type:'offer'|'answer') {
    await pc.setLocalDescription(type==='offer'?await pc.createOffer():await pc.createAnswer())
    // Send all available candidates together, including the local Wi-Fi address.
    for(let i=0;i<25 && pc.iceGatheringState!=='complete';i++) await new Promise(r=>setTimeout(r,100))
    await signal(type,pc.localDescription!.sdp)
  }
  async function start() {
    if(role==='sender'){
      pc.ondatachannel=e=>bind(e.channel)
      const sdp=await signal('offer')
      if(!sdp) throw Error('Receiver code expired or incorrect. Generate a new code.')
      await pc.setRemoteDescription({type:'offer',sdp})
      await publish('answer')
    }else{
      bind(pc.createDataChannel('photo'))
      await publish('offer')
      waiting()
      for(let i=0;i<90;i++){
        await new Promise(r=>setTimeout(r,1200))
        const sdp=await signal('answer')
        if(sdp){
          await pc.setRemoteDescription({type:'answer',sdp})
          return
        }
      }
      failed('Pairing expired. Reconnect to generate a fresh code.')
    }
  }
  start().catch(e=>failed(e.message))
  return close
}
