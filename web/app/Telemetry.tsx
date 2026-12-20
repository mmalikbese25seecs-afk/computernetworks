import {deadlineMs} from '../core/budget'

export type Sample={
  method:string,budget:number,bytes:number,ackMs:number,scoutMs:number,encMs:number,decodeMs:number,
  detectMs:number,totalMs:number,failed:boolean,fallback:boolean,dropped:number,packets:number
}

export function Telemetry({rows}:{rows:Sample[]}){
  const last=rows.at(-1)
  if(!last) return null
  const delivered=rows.filter(r=>!r.failed)
  const onTime=delivered.filter(r=>r.totalMs<=deadlineMs)
  const ceiling=Math.max(deadlineMs*1.2,...rows.map(r=>r.totalMs))
  const rate=last.ackMs&&!last.dropped?(8*last.bytes/last.ackMs/1000).toFixed(2):'—'
  const y=(ms:number)=>110-100*ms/ceiling
  function download(){
    const csv=[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(row=>row.join(',')).join('\n')
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
    const a=document.createElement('a')
    a.href=url
    a.download='sealink-session.csv'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="telemetry panel">
    <header>Live link <small>{last.method} · {last.budget} KB cap</small><button onClick={download}>Save CSV</button></header>
    <div className="timing">
      <div>Last attempt<b>{last.totalMs} ms</b>{last.failed?'Dropped':last.fallback?'Preview only':'Result returned'}</div>
      <div>Delivery ACK<b>{last.ackMs||'—'} ms</b>{rate} Mbps effective</div>
      <div>Results in 1.5 s<b>{onTime.length} / {rows.length}</b>{rows.length-delivered.length} dropped</div>
    </div>
    <svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="Elapsed time per attempt, with the delivery acknowledgement in blue and a dashed 1.5 second target">
      {rows.map((row,i)=>{
        const width=600/Math.max(12,rows.length)
        return <g key={i}><title>{row.method+' · '+row.totalMs+' ms'}</title>
          <rect x={width*(i+.15)} width={width*.7} y={y(row.totalMs)} height={110-y(row.totalMs)} fill={row.failed?'#ef826d':'var(--aqua)'}/>
          <rect x={width*(i+.15)} width={width*.7} y={y(row.ackMs)} height={110-y(row.ackMs)} fill="#538ed9"/>
        </g>
      })}
      <path d={'M0 '+y(deadlineMs)+'H600'} stroke="currentColor" strokeDasharray="5 5"/>
    </svg>
    <p>Latest {rows.length} attempts · Blue shows send to ACK within total time. Dashed line marks 1.5 s. Red means dropped.</p>
    <p>Scout {last.scoutMs} ms · Encode {last.encMs} ms · Decode {last.decodeMs} ms inside ACK · Receiver {last.detectMs} ms</p>
  </section>
}
