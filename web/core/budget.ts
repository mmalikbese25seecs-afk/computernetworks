// Sender-side feedback controller. No link presets or ground truth enter the decision.
export const deadlineMs = 1500
export const chunkBytes = 12000
export type Observation = {
  bytes:number, ackMs:number, totalMs:number, dropped:number, packets:number
}

// Permit a speculative receiver scan only if it has a plausible head start.
// Unknown unpaced paths wait for a measured sample before enabling speculation.
export function canScanEarly(detailBytes:number,paceMbps:number,last?:{bytes:number,ackMs:number,decodeMs:number,detectMs:number,failed:boolean,dropped:number}){
  // Bits divided by milliseconds give kilobits per second. Divide by 1000 for Mbps.
  const observed=last&&!last.failed&&!last.dropped&&last.ackMs>last.decodeMs
    ?8*last.bytes/(last.ackMs-last.decodeMs)/1000:0
  const rate=paceMbps||observed
  const needed=Math.max(400,last?.detectMs||0)
  return rate>0&&8*detailBytes/(rate*1000)>needed
}

/** One controller per connection. Observe the last eight sends for loss,
 * reduce the cap immediately on a drop or missed deadline, and wait for
 * two good observations after cooldown before raising it. ACK throughput
 * includes decode time and is an estimate of effective application rate. */
export function controller(){
  let rate=0, budget=25, good=0, cooldown=0
  const history:{lost:number, packets:number}[]=[]
  function observe(sample:Observation){
    history.push({lost:sample.dropped, packets:sample.packets})
    if(history.length>8) history.shift()
    const loss=history.reduce((n,x)=>n+x.lost,0)/history.reduce((n,x)=>n+x.packets,0)
    if(!sample.dropped){
      const current=8*sample.bytes/Math.max(1,sample.ackMs)/1000
      // Follow a collapse quickly and smooth the recovery.
      rate=rate ? Math.min(current,.55*current+.45*rate) : current
    }
    // Pick one of the four tested caps. A recent loss or a late reply can still lower it.
    const target=rate>=1.7?60:rate>=.68?25:rate>=.32?15:10
    if(sample.dropped || loss>.0284 || sample.totalMs>deadlineMs){
      budget=10
      good=0
      cooldown=2
    } else if(target<=budget){
      budget=target
      good=0
      cooldown=Math.max(0,cooldown-1)
    } else if(cooldown) cooldown--
    else if(++good>=2){
      budget=target
      good=0
    }
    return {budget,rate,loss}
  }
  return {observe, next:()=>budget}
}
