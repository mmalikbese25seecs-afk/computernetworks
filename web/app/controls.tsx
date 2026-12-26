import { SlidersHorizontal, ChevronDown, Radio, Info } from 'lucide-react'
import type {Settings} from '../core/mission'

// Each preset changes the cap, rate, delay and loss together. Rate 0 means no extra speed limit.
const profiles=[
  {title:'Clear',budget:60,rate:0,delay:0,loss:0},
  {title:'Constrained',budget:25,rate:.5,delay:250,loss:0},
  {title:'Severe',budget:10,rate:.25,delay:500,loss:15}
]

export function Controls({value:v,onChange,disabled}:{value:Settings,onChange:(s:Settings)=>void,disabled:boolean}) {
  // Merge just the edited fields so one change does not reset the other controls.
  const set=(values:Partial<Settings>)=>onChange({...v,...values})
  return <fieldset className="controls panel" disabled={disabled}>
    <div className="control-heading"><SlidersHorizontal/> Transmission settings
      <div className="presets"><span>Link presets</span>{profiles.map(({title,...p})=>
        <button key={title} aria-pressed={v.budget===p.budget&&v.rate===p.rate&&v.delay===p.delay&&v.loss===p.loss} onClick={()=>set({...p,auto:false})}>
          <i/>{title}</button>)}
      </div>
    </div>
    <div className="control-row">
      <div><label>Encoding method</label><div className="toggle">{(['ROI-v3','ROI-v2','ABR','Compare'] as const).map(method=>
        <button key={method} aria-pressed={v.method===method} onClick={()=>set({method})}>{method}</button>)}</div></div>
      <div><label htmlFor="budget">Frame budget <b>{v.auto?'Automatic':v.budget+' KB'}</b></label>
        <input type="range" id="budget" disabled={v.auto} min="5" max="250" step="5" value={v.budget} onChange={e=>set({budget:+e.target.value})}/></div>
      <div><label htmlFor="scan">Detection</label><select id="scan" value={v.deep?'deep':'fast'} onChange={e=>set({deep:e.target.value==='deep'})}>
        <option value="fast">Fast · 1 pass</option><option value="deep">Deep scan · 2 passes</option></select></div>
      <div><label htmlFor="trigger">Send photos</label><select id="trigger" value={v.events?'events':'all'} onChange={e=>set({events:e.target.value==='events'})}>
        <option value="events">On swimmer detection</option><option value="all">Every photo</option></select></div>
    </div>
    <div className="options">
      <label><input id="automatic" type="checkbox" checked={!!v.auto} onChange={e=>set({auto:e.target.checked})}/> Auto budget · 10–60 KB</label>
      <label><input id="progressive" type="checkbox" checked={!!v.progressive} onChange={e=>set({progressive:e.target.checked})}/> Preview first · tiled frames from 10 KB</label>
      {v.progressive&&v.method!=='ABR'&&<label><input id="early" type="checkbox" checked={!!v.early} onChange={e=>set({early:e.target.checked})}/> Scan preview on slow links</label>}
    </div>
    {v.progressive&&v.early&&v.method!=='ABR'&&<p className="early-note">Preview detections are provisional. The scan is skipped when the remaining transfer looks too short or the rate is unknown.</p>}
    <div className="advice"><Info/>{v.method==='Compare'?'ABR fits within the bytes used by ROI-v3, including any preview.':v.method==='ROI-v3'?'ROI-v3 prioritizes context around small and uncertain swimmer candidates.':v.method==='ROI-v2'?'ROI-v2 keeps more detail around likely swimmers and compresses the background.':'ABR adjusts JPEG quality for the entire photo to fit the frame budget.'}
    {v.deep?' Deep scan checks a second scale and takes longer.':''}</div>
    <details><summary><Radio/>Simulate network conditions <ChevronDown/><span>{v.rate?v.rate+' Mbps':'No cap'} · {v.delay} ms · {v.loss}% loss</span></summary>
      <div className="control-row">
        <div><label htmlFor="rate">Bandwidth</label><select id="rate" value={v.rate} onChange={e=>set({rate:+e.target.value})}>
          <option value="0">No cap</option>{[.25,.3,.5,1,2,4,5,8,10].map(n=><option key={n} value={n}>{n} Mbps</option>)}</select></div>
        <div><label htmlFor="delay">Added delay <b>{v.delay} ms</b></label><input type="range" id="delay" min="0" max="1000" step="25" value={v.delay} onChange={e=>set({delay:+e.target.value})}/></div>
        <div><label htmlFor="loss">Chunk loss <b>{v.loss}%</b></label><input type="range" id="loss" min="0" max="100" value={v.loss} onChange={e=>set({loss:+e.target.value})}/></div>
      </div>
      <p>12 KB chunks · A missing chunk invalidates its layer. An intact preview can still be scanned. Use 0% loss to isolate compression effects.</p>
    </details>
  </fieldset>
}
