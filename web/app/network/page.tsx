'use client'
import {useEffect,useState} from 'react'
import {Navigation} from '../Navigation'
import {ArrowRight, Download, Radio, Gauge, Layers, Activity} from 'lucide-react'
import './network.css'

type Row=Record<string,string>
const names:Record<string,string>={plain:'Plain UDP',parity:'XOR parity',selective:'Selective repeat',hybrid:'Hybrid',paced:'Paced hybrid'}
const links:Record<string,[string,string]>={
  clear:['Clear','4 Mbps · 10 ms one way · 48 KB buffer'],
  weak:['Limited','500 Kbps · 35 ms ± 5 ms · 48 KB buffer'],
  random:['5% random loss','500 Kbps · 35 ms ± 5 ms · 48 KB buffer · independent loss'],
  burst:['5% burst loss','500 Kbps · 35 ms ± 5 ms · 48 KB buffer · mean burst of 3 datagrams'],
  congested:['Queue overflow','500 Kbps · 35 ms ± 5 ms · 16 KB buffer · no injected loss']
}
const notes:Record<string,string>={
  clear:'The clean link delivers every frame. Extra protection costs bytes. Fixed pacing can waste capacity here.',
  weak:'At 500 Kbps, a large enough queue absorbs the initial burst. Compare the overhead of parity with plain UDP.',
  random:'Parity repairs isolated gaps without a round trip. A selective retry can recover missing data when parity alone falls short.',
  burst:'Consecutive drops can erase multiple members of a parity group. A request for the missing fragments gives the receiver another chance.',
  congested:'A burst can fill the queue before parity gets through. Spacing datagrams at 500 Kbps avoids the initial overflow on this profile.'
}
const summaries=['transport','preview','quality','paired']
const url=(name:string)=>'/research/'+name+'_summary.csv'
// Read only the saved summary CSVs here. Live runs have their own result below.
async function load(name:string){
  const response=await fetch(url(name))
  if(!response.ok)throw Error(name)
  const [header,...lines]=(await response.text()).trim().split(/\r?\n/)
  const keys=header.split(',')
  return lines.map(line=>Object.fromEntries(line.split(',').map((x,i)=>[keys[i],x])) as Row)
}

type TrialRow={policy:string,complete:number,onTime:number,drops:number,recovered:number,repairs:number,median:number|null,sent:number}
type TrialRun={profile:string,bytes:number,sha256:string,results:TrialRow[]}

/** Count verified, on-time frames in this live batch only. A tie at five
 * frames is common, so report all tied strategies instead of picking one. */
function trialSummary(rows:TrialRow[]){
  const best=Math.max(...rows.map(r=>r.onTime))
  const leaders=rows.filter(r=>r.onTime===best)
  if(leaders.length===rows.length)return 'All five methods delivered '+best+' of 5 frames within 500 ms. Compare their traffic below.'
  return leaders.map(r=>names[r.policy]).join(', ')+' delivered the most frames within 500 ms ('+best+' of 5).'
}

function Trial({profile,busy,setBusy}:{profile:string,busy:boolean,setBusy:(value:boolean)=>void}){
  const local=location.hostname==='127.0.0.1'
  const [result,setResult]=useState<TrialRun>()
  const [error,setError]=useState('')
  async function run(){
    setBusy(true);setError('');setResult(undefined)
    try{
      const response=await fetch('/api/udp-demo?profile='+profile,{method:'POST',headers:{'X-SeaLink':'test'}})
      if(response.status===409)throw Error('Another trial is running. Retry shortly.')
      if(!response.ok)throw Error(local?'Start the local Node server with Python 3.12 available, then retry.':'Live server trial unavailable. The saved study below is still available.')
      setResult(await response.json())
    }catch(e){setError(String(e))}finally{setBusy(false)}
  }
  return <section className="panel experiment" aria-busy={busy}>
    <div className="trialHead"><div><b>Live UDP trial · {links[profile][0]}</b>
      <p>Send the same photo five times per method over loopback {local?'on this computer':'inside the server, separate from your internet connection'}.</p></div>
      <button className="primary" disabled={busy} onClick={run}>{busy?'Sending 25 frames…':'Run UDP trial'}</button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {result?.profile===profile&&<div aria-live="polite">
      <p className="trialSummary">{trialSummary(result.results)}</p>
      <div className="metrics"><table aria-label="Live UDP trial results"><thead><tr>{['Method','Verified','≤500 ms','Median','Lost packets','Rebuilt','Resent','Total traffic'].map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{result.results.map(r=><tr key={r.policy}><td>{names[r.policy]}</td><td>{r.complete} / 5</td><td>{r.onTime} / 5</td><td>{r.median===null?'—':r.median+' ms'}</td><td>{r.drops}</td><td>{r.recovered}</td><td>{r.repairs}</td><td>{(r.sent/1000).toFixed(1)} KB</td></tr>)}</tbody></table></div>
      <p>Just measured {local?'on this PC':'on the server'} · {result.bytes.toLocaleString('en-US')} bytes per frame. Fixed seeds make loss repeatable. Traffic includes estimated headers. The larger study below stays unchanged.</p>
    </div>}
  </section>
}

export default function Network(){
  const [data,setData]=useState<Row[][]>()
  const [failed,error]=useState(false)
  const [busy,setBusy]=useState(false)
  const [profile,select]=useState('random')
  const [method,choose]=useState('hybrid')
  const [cap,setCap]=useState('10')
  const [group,setGroup]=useState('pilot')
  const [speed,setSpeed]=useState('0.25')
  useEffect(()=>{Promise.all(summaries.map(load)).then(setData).catch(()=>error(true))},[])
  if(!data)return <main className="wrap" role="status">{failed?'Measurements unavailable. Reload the page or check the local server.':'Loading measured results…'}</main>
  const [runs,preview,quality,paired]=data
  const rows=runs.filter(r=>r.profile===profile)
  const current=rows.find(r=>r.policy===method)!
  // Look up the gain over plain UDP on this exact link. Plain UDP itself has no gain row.
  const diff=paired.find(r=>r.policy===method&&r.profile===profile)
  const fast=preview.find(r=>r.mbps===speed&&r.early==='1')!
  const base=preview.find(r=>r.mbps===speed&&r.early==='0')!
  return <div className="shell net">
    <Navigation active="network"><a href="#measurements"><Download/> CSV files</a></Navigation>
    <main className="wrap">
      <div className="netIntro">
        <div><div className="chapter">03 / 03 &nbsp; Network experiments</div><h1>What survives a weak link?</h1>
        <p>Choose a link and run a trial. Compare how many photos arrive within half a second when packets go missing.</p></div>
      </div>
      <div className="profiles" role="group" aria-label="UDP link profile">
        {Object.entries(links).map(([key,[label]])=><button disabled={busy} key={key} aria-pressed={profile===key} onClick={()=>select(key)}>{label}</button>)}
      </div>
      {/* Changing profiles clears the live batch. The historical rows below
          always come from the saved CSVs, never from the demo endpoint. */}
      <Trial key={profile} profile={profile} busy={busy} setBusy={setBusy}/>
      <div className="savedHeading">
        <h2>Saved study · {links[profile][0]}</h2>
        <p>16,000 transfers across five links. Select a method below to see how it performed on this link.</p>
      </div>
      <div className="netGrid">
        <section className="panel">
          <header><Activity/>Frame delivery</header>
          <div className="inset">
            <p>{links[profile][1]}</p>
            <div className="keys"><span>Within 500 ms</span><span>Late</span><span>Missing</span></div>
            {rows.map(r=><button key={r.policy} aria-pressed={method===r.policy} className="delivery" onClick={()=>choose(r.policy)}>
              <span>{names[r.policy]}<strong>{r.success}% complete</strong></span>
              <span className="track" aria-hidden="true"><i style={{width:r.delivered500Pct+'%'}}/><i style={{width:(+r.success- +r.delivered500Pct)+'%'}}/></span>
              <small>{r.delivered500Pct}% on time · {+r.n- +r.delivered} missing</small>
            </button>)}
          </div>
        </section>
        <section className="panel" aria-live="polite">
          <header><Gauge/>{names[method]}</header>
          <div className="inset">
            <strong className="heroMetric">{current.delivered}<small> / {current.n}</small></strong>
            <p>Verified frames at the receiver</p>
            <dl>{[
              ['Median delivery',current.p50+' ms'],['95th percentile',current.p95+' ms'],
              ['Extra traffic',current.overhead+'%'],['Queue drops',current.queueDrops],
              ['Loss model drops',current.randomDrops],['Fragments rebuilt',current.reconstructed],
              ['Fragments resent',current.repairs],['ACKs received',current.ack]
            ].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <p>{diff?'Delivery gain over plain UDP: '+diff.deltaPP+' percentage points. Paired 95% interval from '+diff.lowPP+' to '+diff.highPP+' points.':'Reference strategy. Every fragment is required. A missing fragment costs the frame.'}</p>
          </div>
        </section>
      </div>
      <aside>{notes[profile]}</aside>
      <details><summary>How the UDP test works</summary>
        <p>Each method sends the same 32 images, two encoders and two byte limits over five seeded repeats. Every transfer has a separate finite queue in each direction. Missing frames count as failures. Timing ends at verified reassembly, before detection. Delivery percentiles cover successful frames only.</p>
        <p>Parity adds one XOR packet per interleaved group of up to six fragments. Selective repeat allows one request for missing fragments. Hybrid combines them. Paced hybrid spaces the initial packets at 500 Kbps. Extra traffic includes feedback, retries, parity and assumed 28-byte UDP/IPv4 headers relative to encoded bytes. Intervals resample photos with repeats kept together.</p>
        <p>These are loopback experiments. Mission Control uses a separate reliable WebRTC data channel. The channel does not use this UDP repair protocol.</p>
      </details>
      <details className="moreStudies"><summary>Explore preview timing and image quality</summary>
      <div className="netGrid lower">
        <section className="panel">
          <header><Radio/>Preview recognition</header>
          <div className="inset">
            <label>WebRTC pacing <select value={speed} onChange={e=>setSpeed(e.target.value)}><option value="0.25">250 Kbps</option><option value="2">2 Mbps</option></select></label>
            <dl><div><dt>Early replies</dt><dd>{fast.replies} / {fast.n}</dd></div>
            <div><dt>With a correct match</dt><dd>{fast.matchedFrames} / {fast.n}</dd></div>
            <div><dt>Median lead on those frames</dt><dd>{fast.medianLead?fast.medianLead+' ms':'—'}</dd></div>
            <div><dt>Early false positives</dt><dd>{fast.earlyFP}</dd></div>
            <div><dt>Final median · scan off / on</dt><dd>{base.medianFinal} / {fast.medianFinal} ms</dd></div></dl>
            <p>Eight photos, three repeats per setting. Both methods send the same preview and detail bytes. Times start at send. A provisional scan can delay the final result on fast links.</p>
          </div>
        </section>
        <section className="panel">
          <header><Layers/>Detection and image quality</header>
          <div className="inset">
            <div className="pick"><label>Set <select value={group} onChange={e=>setGroup(e.target.value)}><option value="pilot">40 pilot</option><option value="extra">23 extra</option></select></label>
              <label>Cap <select value={cap} onChange={e=>setCap(e.target.value)}><option value="10">10 KB</option><option value="25">25 KB</option></select></label></div>
            <div className="metrics"><table><thead><tr><th>Method</th><th>AP50</th><th>AP50–95</th><th>PSNR</th><th>SSIM</th></tr></thead>
              <tbody>{quality.filter(r=>r.group===group&&r.cap===cap).map(r=><tr key={r.method}><td>{r.method}</td><td>{r.AP50}%</td><td>{r.AP50_95}%</td><td>{r.psnr} dB</td><td>{r.ssim}</td></tr>)}</tbody>
            </table></div>
            <p>AP measures swimmer detection across confidence thresholds. PSNR and block SSIM measure full-frame luma fidelity. Higher is better. JPEG uses the actual ROI payload as its ceiling. One of four extra videos accounts for the entire net gain at 10 KB.</p>
          </div>
        </section>
      </div>
      </details>
      <div className="nextTrial">
        <div><strong>Run another comparison</strong><p>Go back to the photo lab and try a smaller frame budget.</p></div>
        <a href="/#lab">Open photo lab <ArrowRight/></a>
      </div>
      <footer id="measurements"><strong>Download measurements</strong>{summaries.map(n=><a key={n} href={url(n)} download><Download/>{n} CSV</a>)}</footer>
    </main>
  </div>
}
