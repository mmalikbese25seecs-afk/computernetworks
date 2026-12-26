import {useEffect,useRef,useState} from 'react'
import {Expand, X, Download, LifeBuoy, Grid3X3, ScanLine, History, Waves} from 'lucide-react'
import type { Box } from '../core/detect'
import type { Result } from '../core/mission'

export const kb = (n:number)=>(n/1000).toFixed(1)+' KB'
export const percent = (n:number)=>Math.round(n*100)+'%'

// Decorative chart, with no simulated detections or locations.
export function Chart(){
  return <svg className="chart" viewBox="0 0 640 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <pattern id="sea-grid" width="42" height="42" patternUnits="userSpaceOnUse">
        <path d="M42 0H0V42" stroke="#8edfea" strokeOpacity=".12" fill="none"/>
        <path d="M0 3V0H3" stroke="#8edfea" strokeOpacity=".35" fill="none"/>
      </pattern>
      <path id="shelf" d="M-68 372Q-22 328 22 322 T66 277 Q73 257 114 257 Q145 256 119 221 T110 180 Q138 157 110 139 Q60 117 97 91 C144 56 126 49 175 34 S204 -10 216 -48 H-68Z"/>
      <g id="land">{Array.from({length:16},(_,i)=><use key={i} href="#shelf" transform={'translate('+(-i*10)+' '+(-i*2)+')'} fill={i===8?'#145553':'none'} stroke="#67c0af" strokeWidth={i===8?1.6:.85} opacity={i===8?.8:.34}/>)}</g>
    </defs>
    <use href="#land"/><use href="#land" transform="rotate(180 320 160)"/>
    <rect width="640" height="320" fill="url(#sea-grid)"/>
    <path d="M-20 260 Q55 145 127 182 T210 95 Q209 66 252 -2 M438 340 C407 265 482 263 484 200 S610 195 630 13" stroke="#93dad5" strokeWidth="1.2" opacity=".48" strokeDasharray="5 6" fill="none"/>
    {[ [131,184],[211,84],[484,202],[598,91],[447,269] ].map(([x,y])=><circle key={x} cx={x} cy={y} r="3.5" fill="#76cdbe" stroke="#073e45" strokeWidth="2"/>)}
  </svg>
}

export function Aircraft(){
  return <svg className="aircraft" viewBox="0 0 156 94" fill="none" aria-hidden="true">
    <g stroke="#8ae9d6" strokeWidth="1.4" fill="#165458">{[30,126].flatMap(x=>[23,69].map(y=>
      <g key={x+y} transform={'translate('+x+' '+y+')'}><circle r="21" fillOpacity=".46"/><circle r="16" fill="none" opacity=".55" strokeDasharray="6 3"/>
      <path d="M-16 1 Q-8 -4 0 0Q13 -5 16 -1Q11 5 0 1Q-12 6 -16 1Z" fill="#c6f7eb" transform={'rotate('+(x===30?y:-y)+')'}/></g>))}</g>
    <path d="M30 23L78 45 126 23 M30 69L78 45 126 69" stroke="#0c313e" strokeWidth="10" strokeLinecap="round"/>
    <path d="M30 23L78 45 126 23 M30 69L78 45 126 69" stroke="#b1d9df" strokeWidth="5" strokeLinecap="round"/>
    <path d="M60 32L69 23H87L96 32L90 63L83 71H73L66 63Z" fill="#eafffc" stroke="#9fe5db" strokeWidth="2"/>
    <path d="M68 33H88L84 57L78 61L72 57Z" fill="#477886"/><path d="M72 39H84M73 44H83M74 49H82" stroke="#123847" strokeWidth="2"/>
    <rect x="71" y="17" width="14" height="8" rx="3" fill="#ffbb62"/>
  </svg>
}

export function Standby(){
  return <div className="standby screen">
    <div className="radar"><div className="sweep"/>
      <svg viewBox="0 0 160 160" aria-hidden="true">
        {Array.from({length:72},(_,i)=><path key={i} transform={'rotate('+i*5+' 80 80)'} d={'M80 2v'+(i%6?3:7)} stroke="currentColor" opacity={i%6?.4:.85} strokeWidth={i%6?1:1.6}/>)}
        <path d="M80 10V150M10 80H150M30 30L130 130M30 130L130 30" stroke="currentColor" strokeWidth=".6" opacity=".4"/>
        <circle cx="80" cy="80" r="4" fill="currentColor"/>
      </svg>
    </div>
    <strong>Waiting for a transmission</strong>
    <span>The receiver will scan each delivered photo.</span>
  </div>
}

// Draw the boxes on a separate canvas so toggling them never changes the photo sent.
export function Preview({frame,boxes,caption,tiles=[]}:{frame:HTMLCanvasElement,boxes:Box[],caption:string,tiles?:number[]}){
  const view=useRef<HTMLCanvasElement>(null)
  const [zoom,setZoom]=useState(false)
  const [marks,setMarks]=useState(true)
  const [mesh,setMesh]=useState(false)
  useEffect(()=>{
    const el=view.current!
    el.width=frame.width
    el.height=frame.height
    const ctx=el.getContext('2d')!
    ctx.drawImage(frame,0,0)
    if(mesh){
      const cols=Math.ceil(el.width/64)
      for(const id of tiles) {
        const x=id%cols*64,y=Math.floor(id/cols)*64
        ctx.fillStyle='#ffbe4238'
        ctx.strokeStyle='#ffc856'
        ctx.fillRect(x,y,64,64)
        ctx.strokeRect(x,y,64,64)
      }
    }
    if (!marks) return
    const unit=Math.max(.65,frame.width/820)
    ctx.lineWidth=2*unit
    ctx.font='bold '+(15*unit)+'px monospace'
    for(const b of boxes){
      const label=percent(b.score)
      const x=Math.min(b.x,frame.width-unit*49), y=b.y>22*unit?b.y-21*unit:b.y
      ctx.fillStyle=ctx.strokeStyle='#69ffcd'
      ctx.strokeRect(b.x,b.y,b.w,b.h)
      ctx.fillRect(x,y,49*unit,21*unit)
      ctx.fillStyle='#05201f'
      ctx.fillText(label,x+4*unit,y+16*unit)
    }
  },[frame,boxes,marks,mesh,tiles])
  useEffect(()=>{
    if(!zoom) return
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape') setZoom(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[zoom])
  return <div className={'screen preview '+(zoom?'zoom':'')}>
    <canvas ref={view} aria-label={caption}/>
    <div className="overlay"><span>{caption}</span><div>
      {!!tiles.length&&<button title="Show high-quality tiles" aria-label="Show high-quality tiles" aria-pressed={mesh} onClick={()=>setMesh(!mesh)}><Grid3X3/></button>}
      <button title="Toggle detection boxes" aria-label="Toggle detection boxes" aria-pressed={marks} onClick={()=>setMarks(!marks)}><ScanLine/></button>
      <button title="Save reconstructed view" aria-label="Save view" onClick={()=>{
        const link=document.createElement('a')
        link.href=view.current!.toDataURL()
        link.download='sealink.png'
        link.click()
      }}><Download/></button>
      <button title="Expand or close" aria-label="Expand or close" onClick={()=>setZoom(!zoom)}>{zoom?<X/>:<Expand/>}</button>
    </div></div>
  </div>
}

export function ResultView({result:r}:{result:Result}) {
  return <div className="result">
    <Preview frame={r.picture} boxes={r.boxes} tiles={r.header.tiles} caption={(r.fallback?'Preview only · ':'')+'#'+r.header.id+' · '+r.header.method+' · '+kb(r.bytes)}/>
    <div className={'alert '+(r.boxes.length?'found':'')}>
      <LifeBuoy/>
      <div><strong>{r.boxes.length ? 'Swimmer alert · '+r.boxes.length+' detected' : 'No swimmer detected'}</strong>
      <small>{r.boxes.length ? percent(r.boxes[0].score)+' top confidence · ' : ''}{r.ms} ms inference</small></div>
      <span>{r.header.tiles.length ? r.header.tiles.length+' detail tiles' : 'Whole frame'}<small>{'Q'+r.header.quality+(r.header.detail?' / Q'+r.header.detail:'')}</small></span>
    </div>
    <div className="payload">
      <div><b>{kb(r.bytes)}</b> of {kb(r.header.budget)} <span>{r.header.tiles.length ? 'Gold · detail + header' : 'Whole frame'}</span></div>
        <div className="bar"><i style={{width:100*(r.header.tiles.length?r.header.background:r.bytes)/r.header.budget+'%'}}/>{!!r.header.tiles.length&&<i style={{width:100*(r.bytes-r.header.background)/r.header.budget+'%'}}/>}</div>
    </div>
  </div>
}

// Read the same numeric summary visitors can download. No source photos or
// individual labels are included in the published research files.
// These tables come from the labeled study. A personal upload has no labels to check against.
function Benchmark(){
  const [rows,setRows]=useState<Record<string,string>[]>([])
  useEffect(()=>{
    const controller=new AbortController()
    fetch('/research/proposal_val_fast.csv',{signal:controller.signal})
      .then(response=>response.ok?response.text():'')
      .then(csv=>{
        const [header,...lines]=csv.trim().split(/\r?\n/)
        const keys=header.split(',')
        setRows(lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],v]))))
      }).catch(()=>setRows([]))
    return ()=>controller.abort()
  },[])
  const clean=rows.find(r=>r.method==='Clean')
  return <>
    <h2>Swimmer detection study</h2>
    <p>SeaLink Live · Fast scan in Edge. We processed every validation image with no packet loss. Each label can match one detection at 50% intersection over union or higher. ABR-fit targets the actual ROI-v3 payload. Standard ABR uses the full budget as its limit.</p>
    {clean&&<>
      <p>The {clean.frames} input JPEGs averaged {clean.meanKB} KB. Before compression, the receiver found {clean.tp} of {Number(clean.tp)+Number(clean.fn)} labeled swimmers ({clean.recall}% recall).</p>
      <div className="metrics"><table><thead><tr><th>Limit</th><th>Method</th><th>Mean KB</th><th>Saved</th><th>Recall</th><th>Precision</th></tr></thead>
        <tbody>{rows.filter(r=>Number(r.budget)>0).map(r=><tr key={r.budget+r.method}>
          <td>{r.budget} KB</td><td>{r.method}</td><td>{r.meanKB}</td><td>{r.savedPct}%</td><td>{r.recall}%</td><td>{r.precision}%</td>
        </tr>)}</tbody></table></div>
      <p>Savings compare total encoded bytes with the input files. The default scout rule held {clean.held} photos in this sample. Choose Every photo to include those frames. Results on this small sample do not establish reliability in rescue operations.</p>
    </>}
    <p><a href="/research/proposal_val_fast.csv" download>ROI-v3 and matched ABR</a> · <a href="/research/browser_val_fast.csv" download>ROI-v2 Fast</a> · <a href="/research/browser_val_deep.csv" download>ROI-v2 Deep</a> · <a href="/research/browser_val_before.csv" download>Earlier encoder</a></p>
  </>
}

export function Research({close}:{close:()=>void}){
  useEffect(()=>{
    const dismiss=(e:KeyboardEvent)=>{if(e.key==='Escape')close()}
    window.addEventListener('keydown',dismiss)
    return ()=>window.removeEventListener('keydown',dismiss)
  },[close])
  return <div className="modal" onClick={close}><article className="paper panel" role="dialog" aria-label="Saved research" onClick={e=>e.stopPropagation()}>
    <header><History/> Saved research <button onClick={close} aria-label="Close research"><X/></button></header>
    <div className="copy">
    <a href="/network/">Explore UDP recovery, WebRTC preview timing and detection quality ↗</a>
    <Benchmark/>
    <h2>Network trials and additional videos</h2>
    <p>At 10 KB, ROI-v3 found 37 of 68 swimmer instances from four additional videos. Matched JPEG found 8 and progressive JPEG found 15. At 25 KB, matched JPEG led by two detections. One video accounts for the net gain at 10 KB. Without that video the comparison is 3 of 26 versus 4 of 26. The same person can appear in many frames.</p>
    <img src="/research/codec_comparison.png" alt="Recall for SeaLink and two uniform JPEG methods across the original and additional samples"/>
    <p>Local WebRTC carried real frames. The sender added the selected delay and paced delivery. Result time includes the scout for ROI, encoding, transmission, decoding, inference and the reply. A delivery acknowledgement arrives before inference finishes.</p>
    <img src="/research/timing.png" alt="Median result time and recall by 1.5 seconds for seven paced link profiles"/>
    <p>Auto budget responds to delivery feedback. These simulations reuse measured frame sizes and detections. Random loss omits application chunks before WebRTC.</p>
    <img src="/research/adaptation.png" alt="Selected budgets as bandwidth falls and recovers"/>
    <img src="/research/loss_curve.png" alt="Expected small-swimmer recall versus independent chunk loss"/>
    <p><a href="/research/codec_summary.csv" download>Detector results</a> · <a href="/research/live_summary.csv" download>Timed trials</a> · <a href="/research/replay_summary.csv" download>Simulated links</a></p>
    <h2>Detector training pilot</h2>
    <p>We fine-tuned both detectors on 80 SeaDronesSee photos, selected checkpoints on 16 more and evaluated on a separate sample of 40 images containing 196 labeled swimmers. Each photo was also tested at JPEG quality 30.</p>
    <table><thead><tr><th>Receiver</th><th>Recall</th><th>Precision</th></tr></thead>
      <tbody><tr><td>Original · live</td><td>79.1%</td><td>82.5%</td></tr><tr><td>Fine-tuned</td><td>70.9%</td><td>79.9%</td></tr></tbody></table>
    <p>Python evaluation on clean images, one pass, 25% receiver confidence. The original receiver found 16 more labeled swimmers. The fine-tuned scout found two more at 10% confidence but added 26 false alarms. The live demo keeps both original models.</p>
    <p><a href="/research/demo_validation.csv" download>Download original and fine-tuned detector metrics</a></p>
    <h2>Stage 3 experiments</h2>
    <p>These historical results use 150 validation frames and 10 simulated bandwidth traces. Live uploads have no ground-truth labels, so their detection scores cannot measure recall.</p>
    <table><thead><tr><th>Method</th><th>Recall</th><th>Mean KB</th></tr></thead>
      <tbody><tr><td>ABR</td><td>71.9%</td><td>68.4</td></tr><tr><td>ROI-v2</td><td>78.7%</td><td>57.5</td></tr></tbody></table>
    <img src="/research/fig_s3_traces.png" alt="Mean recall and precision with confidence intervals"/>
    <img src="/research/fig_s3_network.png" alt="Saved packet loss experiments"/>
    <p><a href="/research/s3_summary.csv" download>Download results</a> · <a href="/research/s3_budget_sweep.csv" download>Budget sweep</a></p>
    <p><Waves/> EE-353 · Muhammad Ali Hassan and Muhammad Salman Ali Malik</p>
    </div></article></div>
}
