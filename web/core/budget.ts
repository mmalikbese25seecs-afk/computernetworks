// Sender-side feedback controller. No link presets or ground truth enter the decision.
export const deadlineMs = 1500
export const chunkBytes = 12000
export type Observation = {
  bytes:number, ackMs:number, totalMs:number, dropped:number, packets:number
}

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
