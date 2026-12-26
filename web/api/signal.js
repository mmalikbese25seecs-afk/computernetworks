// Vercel function. Never accept a photo or retain a session permanently.
const local = new Map()
export default async function signal(req,res){
  res.setHeader('Cache-Control','no-store')
  const {code,type,sdp} = req.body || {}
  if(req.method!=='POST' || typeof code!=='string' || !/^[a-f0-9]{10}$/.test(code) ||
     !['offer','answer'].includes(type)) return res.status(400).end()
  const key = 'sealink-v1-'+code+'-'+type
  // Use a short-lived map on localhost. Both tabs must talk to this same server.
  const cache = process.env.VERCEL ? (await import('@vercel/functions')).getCache() : local
  if(sdp!==undefined){
    if(typeof sdp!=='string'||sdp.length>12000||!sdp.startsWith('v=0')||
       !sdp.includes('m=application')||!sdp.includes('webrtc-datachannel')) return res.status(400).end()
    await cache.set(key,{sdp,expires:Date.now()+180000},{ttl:180})
    if(cache===local) setTimeout(()=>local.delete(key),180000).unref()
    return res.json({ok:true})
  }
  const entry=await cache.get(key)
  return res.json(entry && entry.expires>Date.now()?{sdp:entry.sdp}:{})
}
