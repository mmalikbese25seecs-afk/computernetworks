import {deadlineMs} from '../core/budget'

// One record per method tried. budget is in KB, limit and bytes are in bytes, times are in ms.
export type Sample={
  id:number,method:string,budget:number,limit:number,bytes:number,ackMs:number,scoutMs:number,encMs:number,decodeMs:number,
  detectMs:number,totalMs:number,failed:boolean,fallback:boolean,dropped:number,packets:number,
  appBytes:number,earlyMs:number,earlyCount:number,held:boolean,reason:string,clock:string,
  rate:number,delay:number,loss:number,route:string,rttMs:number|null,auto:boolean,preview:boolean,
  earlyScan:boolean,reused:boolean,sent?:number,received?:number,sendMs?:number
}

export function Telemetry({rows}:{rows:Sample[]}){
  const last=rows.at(-1)
  if(!last) return null
  // A photo held by the scout never reached the link. Keep it out of the delivery rate.
  const attempts=rows.filter(r=>!r.held)
  const delivered=attempts.filter(r=>!r.failed)
  const sorted=delivered.map(r=>r.totalMs).sort((a,b)=>a-b)
  // Sort finished replies, then take the first time that covers 95% of them.
  const p95=sorted[Math.ceil(sorted.length*.95)-1]
  const offered=attempts.reduce((n,r)=>n+r.appBytes,0)
  const onTime=delivered.filter(r=>r.totalMs<=deadlineMs)
  const ceiling=Math.max(deadlineMs*1.2,...rows.map(r=>r.totalMs))
  const rate=last.ackMs&&!last.dropped?(8*last.bytes/last.ackMs/1000).toFixed(2):'—'
  const y=(ms:number)=>110-100*ms/ceiling
  // Export the same records shown in the chart. Empty fields mean a measurement was unavailable.
  function download(){
    const keys:(keyof Sample)[]=['id','method','reason','clock','budget','limit','bytes','appBytes','packets',
      'dropped','held','failed','auto','preview','earlyScan','fallback','reused','rate','delay','loss','route','rttMs','sent',
      'received','scoutMs','encMs','earlyMs','earlyCount','ackMs','decodeMs','detectMs','sendMs','totalMs']
    const csv=[keys,...rows.map(r=>keys.map(k=>r[k]??''))].map(row=>row.join(',')).join('\n')
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'}))
    const a=document.createElement('a')
    a.href=url
    a.download='sealink-session.csv'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="telemetry panel">
    <header>Live link <small>{last.method} · {(last.limit/1000).toFixed(2)} KB cap</small><button onClick={download}>Save CSV</button></header>
    <div className="timing">
      <div>Last attempt<b>{last.totalMs} ms</b>{last.held?'Held':last.failed?'Failed':last.fallback?'Preview only':'Result returned'}</div>
      <div>Delivery ACK<b>{last.ackMs||'—'} ms</b>{rate} Mbps effective</div>
      <div>Results in 1.5 s<b>{onTime.length} / {attempts.length}</b>{attempts.length-delivered.length} failed</div>
    </div>
    <div className="pathstats">
      <div><span>WebRTC path</span><b>{last.route||'Unavailable'}</b></div>
      <div><span>ICE round trip</span><b>{last.rttMs===null?'—':last.rttMs+' ms'}</b></div>
      <div><span>p95 result</span><b>{p95===undefined?'—':p95+' ms'}</b></div>
      <div><span>App data sent</span><b>{(offered/1000).toFixed(1)} KB</b></div>
    </div>
    {last.earlyMs>0&&<p role="status">Preview reply in {last.earlyMs} ms from send · {last.earlyCount} provisional candidate(s). The final scan takes priority.</p>}
    <svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="Elapsed time per attempt, with the delivery acknowledgement in blue and a dashed 1.5 second target">
      {rows.map((row,i)=>{
        const width=600/Math.max(12,rows.length)
        return <g key={i}><title>{row.method+' · '+row.totalMs+' ms'}</title>
          <rect x={width*(i+.15)} width={width*.7} y={y(row.totalMs)} height={110-y(row.totalMs)} fill={row.held?'#94a3b8':row.failed?'#ef826d':'var(--aqua)'}/>
          <rect x={width*(i+.15)} width={width*.7} y={y(row.ackMs)} height={110-y(row.ackMs)} fill="#538ed9"/>
        </g>
      })}
      <path d={'M0 '+y(deadlineMs)+'H600'} stroke="currentColor" strokeDasharray="5 5"/>
    </svg>
    <p>Latest {rows.length} records · {rows.length-attempts.length} held in grey. Red indicates failure. Blue shows send to ACK. The dashed line marks 1.5 s.</p>
    <p>ICE measures the peer connection. Added delay and chunk loss happen in the app. p95 covers completed replies. Sent data includes forward control messages and excludes transport overhead.</p>
    <p>Scout {last.scoutMs} ms · Encode {last.encMs} ms · Decode {last.decodeMs} ms inside ACK · Receiver {last.detectMs} ms</p>
  </section>
}
