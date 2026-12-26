'use client'
import {useEffect,useRef,useState} from 'react'
import {Activity, ArrowRight, BookOpen, Camera, Check, CircleAlert, Copy, Drone, FileImage, Sun, Moon, CircleHelp, ArrowRightLeft, LoaderCircle, Monitor, Radio, RadioTower, Send, Square, Upload, Video, X} from 'lucide-react'
import {detect,preload,type Box} from '../core/detect'
import {snapshot,type Method} from '../core/codec'
import {local,pair, type Message, type Wire} from '../core/link'
import {controller,canScanEarly} from '../core/budget'
import {Telemetry,type Sample} from './Telemetry'
import {payloadSize,prepare,receiver,sender,pause,type Result,type Settings} from '../core/mission'
import {Standby, Aircraft, Chart, Preview, Research, ResultView, kb, percent} from './visuals'
import {Navigation} from './Navigation'
import {Controls} from './controls'

type Mode = 'local'|'sender'|'receiver'
const modes = [['local','Both stations', Monitor],['sender','Sender',Drone],['receiver','Receiver',RadioTower]] as const
const initial:Settings={method:'ROI-v3',budget:25,delay:0,rate:0,loss:0,events:true,deep:false}
const explain = (e:unknown)=>e instanceof Error ? e.message : String(e)
const valid = /^[a-f0-9]{10}$/
function sizeChange(bytes:number,reference:number) {
  if(bytes===reference) return 'Same size'
  const change=100*Math.abs(bytes-reference)/reference
  return (change<.1?'<0.1':change.toFixed(1))+'% '+(bytes<reference?'smaller':'larger')
}

// A QR link opens Sender. A normal visit starts both stations in this tab.
export default function Home(){
  const [mode,setMode] = useState<Mode>('local')
  const [join,setJoin] = useState('')
  const [day,setDay]=useState(false)
  const [help,setHelp]=useState(false)
  const [research,setResearch] = useState(false)
  const [mounted,setMounted] = useState(false)
  useEffect(()=>{
    setDay(localStorage.getItem('theme')==='day')
    const code=location.hash.slice(1)
    if(valid.test(code)){setJoin(code);setMode('sender')}
    setMounted(true)
  },[])
  return <div className={'shell '+(day?'day':'night')}>
    <Navigation active="mission">
        <button aria-label="How it works" aria-expanded={help} className={help?'selected':''} onClick={()=>setHelp(!help)}><CircleHelp/><span>Guide</span></button>
        <button onClick={()=>setResearch(true)}><BookOpen/>Research</button>
        <button className="theme" aria-label="Toggle light mode" title="Switch display theme" onClick={()=>{localStorage.setItem('theme',day?'night':'day');setDay(!day)}}>{day?<Moon/>:<Sun/>}</button>
    </Navigation>
    <main className="wrap">
      <div className="heading"><div><div className="chapter">02 / 03 &nbsp; WebRTC</div><h1>Mission control</h1></div>
        <div className="toggle modes">{modes.map(([key,title,Icon])=><button key={key} aria-pressed={key===mode} onClick={()=>{
          if(key!==mode){history.replaceState(null,'',location.pathname);setJoin('');setMode(key)}
        }}><Icon/> {title}</button>)}</div>
      </div>
      <p className="modeHelp">{mode==='local'
        ? 'Send a sample between two stations in this tab. To pair a phone, choose Receiver.'
        : mode==='receiver'?'Keep this screen open. On the sending device, scan the QR code or enter the code in Sender.'
        : 'Open Receiver on the other device first. Once connected, any photo you send goes to that device.'}</p>
      {help&&<aside className="help panel">
        <button aria-label="Close guide" onClick={()=>setHelp(false)}><X/></button>
        <div><b>01 / Detect</b><p>Choose a drone photo. The scout looks for swimmers. Deep scan tries a second scale for closer shots.</p></div>
        <div><b>02 / Encode</b><p>ROI-v3 gives smaller, less certain detections extra context. ABR gives the whole frame one JPEG quality. Compare limits ABR to the total bytes used by ROI-v3.</p></div>
        <div><b>03 / Verify</b><p>The receiver scans the reconstructed photo. Tap the grid to see priority tiles in gold. Detections can include false positives.</p></div>
      </aside>}
      {mounted&&<Station key={mode+join} mode={mode} join={join} connect={setJoin}/>}
      <footer>SeaLink · EE-353 Computer Networks <a href="/source.zip" download>Source code · AGPL-3.0</a></footer>
    </main>
    {research && <Research close={()=>setResearch(false)}/>}
  </div>
}

function Station({mode,join,connect}:{mode:Mode,join:string,connect:(code:string)=>void}){
  const drone=mode!=='receiver', ground=mode!=='sender'
  const [settings,setSettings]=useState(initial)
  const adaptive=useRef(controller())
  const [series,setSeries]=useState<Sample[]>([])

  const [code,setCode]=useState(join)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{adaptive.current=controller();setSeries([])},[retry,settings.auto])
  const [qr,setQr]=useState('')
  const [copied,setCopied]=useState(false)
  const [link,setLink]=useState('Connecting')
  const [model,setModel]=useState('Loading models')
  const [busy,setBusy]=useState('')
  const [preview,setPreview]=useState<HTMLCanvasElement|null>(null)
  const [loaded,setLoaded]=useState(0)
  const [error,setError]=useState('')
  const [notes,setNotes]=useState<string[]>([])
  const [source,setSource]=useState<{photo:HTMLCanvasElement,boxes:Box[],ms:number,original:number,deep:boolean}>()
  const [sizes,setSizes]=useState<{method:Method,bytes:number}[]>([])
  const [results,setResults]=useState<Result[]>([])
  const [history,setHistory]=useState<string[]>([])
  const [summary,setSummary]=useState('Select a photo to begin')
  const [counts,setCounts]=useState({sent:0,bytes:0,drops:0,packets:0})
  const [movie,setMovie]=useState('')
  const [streaming,setStreaming]=useState(false)
  const [drag,setDrag]=useState(false)
  const file=useRef<HTMLInputElement>(null), video=useRef<HTMLVideoElement>(null)
  const tx=useRef<ReturnType<typeof sender>|null>(null)
  const serial=useRef(0), running=useRef(false), lock=useRef(false)
  const [modelRetry,reload]=useState(0)
  const ready = link==='Connected'
  function log(text:string){
    const time = new Date().toTimeString().slice(0,8)
    setNotes(prev=>[time+'  '+text,...prev].slice(0,60))
  }
  function fail(e:unknown){setError(explain(e));log(explain(e))}
  // Keep two pictures only when they belong to the same comparison. An old result can mislead here.
  function show(r:Result){
    setResults(prev=>[r,...prev.filter(p=>r.header.comparison && p.header.comparison===r.header.comparison && p.header.method!==r.header.method)].slice(0,2))
    const line = '#'+r.header.id+' · '+r.header.method+' · '+r.boxes.length+' detected'+(r.boxes.length?' · '+percent(r.boxes[0].score):'')+' · '+kb(r.bytes)
    log(line)
    setHistory(prev=>[new Date().toTimeString().slice(0,8)+'  '+line,...prev].slice(0,30))
  }

  useEffect(()=>{
    let active=true
    setModel('Loading models')
    const progress={scout:0,receiver:0,runtime:0}
    const update=(event:Event)=>{
      const {role,received}=(event as CustomEvent).detail
      if(role==='scout'&&drone) progress.scout=received
      if(role==='receiver'&&ground) progress.receiver=received
      if(role==='runtime') progress.runtime=received
      setLoaded((progress.scout+progress.receiver+progress.runtime)/1e6)
    }
    window.addEventListener('model-progress',update)
    // Give signaling priority on a slow first connection.
    const delay=mode==='local'?600:0
    const timer=setTimeout(()=>{
      if(mode==='sender' && join && !ready) return
      Promise.all([drone&&preload('scout'),ground&&preload('receiver')]).then(()=>{
        if(active) setModel(mode==='local'?'Models ready':'Model ready')
      }).catch(e=>{if(active){setModel('Retry models');fail(e)}})
    },delay)
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('model-progress',update)}
  },[modelRetry,mode==='sender'&&ready])

  useEffect(()=>{
    let active=true
    let close:(()=>void)|undefined
    let receive:((msg:Message)=>void)|undefined
    let opened=false
    const timeout=setTimeout(()=>{if(!opened && (mode!=='sender'||join)) failed('Connection timed out. Try reconnecting.')},90000)
    function failed(s:string){
      if(!active) return
      active=false
      tx.current?.cancel()
      tx.current=null
      running.current=false
      setLink('Disconnected')
      fail(s)
      close?.()
    }
    function ready(wire:Wire){
      if (!active) {wire.close();return}
      opened=true
      clearTimeout(timeout)
      setLink('Connected')
      log(mode==='local'?'Local WebRTC channel open':'Peer connected via WebRTC')
      if(ground) receive=receiver(wire,show,log,setPreview)
      else tx.current=sender(wire,log,setBusy)
    }
    const hooks={ready,receive:(msg:Message)=>ground?receive?.(msg):tx.current?.reply(msg),failed}
    async function start(){
      if (mode==='local') {
        const wire=await local(hooks,data=>tx.current?.reply(data))
        if(!active){wire.close();return}
        tx.current=sender(wire,log,setBusy)
        close=wire.close
      } else if (mode==='receiver'||join) {
        const key=join||crypto.randomUUID().replaceAll('-','').slice(0,10)
        setCode(key)
        close=await pair(mode,key,hooks,()=>{
          if(!active) return
          clearTimeout(timeout)
          setLink('Waiting for sender')
          import('qrcode').then(q=>q.toDataURL(location.origin+'/mission/#'+key,{width:184,margin:2})).then(setQr)
        })
        if(!active) close()
      } else setLink('Enter code')
    }
    start().catch(e=>failed(explain(e)))
    return ()=>{active=false;clearTimeout(timeout);running.current=false;tx.current?.cancel();tx.current=null;close?.()}
  },[retry])

  useEffect(()=>()=>{if(movie) URL.revokeObjectURL(movie)},[movie])

  // Only one frame can be in flight. A slow receiver never builds up a queue.
  async function run(photo:HTMLCanvasElement,original=0,previous?:Box[],manual=false,captured=performance.now()){
    if(lock.current) return
    lock.current=true
    setSizes([])
    setError('')
    // Freeze settings for this frame. Both comparison attempts use the same
    // source and conditions, while only ROI feeds the next automatic budget.
    const chosen=settings.auto?adaptive.current.next():settings.budget
    const config={...settings,budget:chosen}
    let attempt:Sample['method']=settings.method==='Compare'?'ROI-v3':settings.method
    let frameId=0, limit=chosen*1000, began=captured
    let phase='scout'
    const record=(sample:Sample)=>setSeries(prev=>[...prev.slice(-39),sample])
    function skipped(reason:string,held=false){
      record({id:frameId,method:attempt,budget:chosen,limit,bytes:0,scoutMs:0,encMs:0,ackMs:0,
        decodeMs:0,detectMs:0,totalMs:Math.round(performance.now()-began),failed:true,fallback:false,
        dropped:0,packets:0,appBytes:0,earlyMs:0,earlyCount:0,held,reason,clock:'capture',rate:config.rate,
        delay:config.delay,loss:config.loss,route:'',rttMs:null,auto:!!settings.auto,preview:false,reused:false,earlyScan:false})
    }
    try{
      if(previous && settings.deep!==source?.deep) previous=undefined
      setBusy('Scanning photo')
      setSummary('Scanning for swimmers…')
      if(mode==='local') setResults([])
      // Plain JPEG can skip the scout if every photo is sent anyway.
      const needScout=settings.method!=='ABR'||settings.events
      if(!needScout) previous=undefined
      if(!previous) {
        setSource({photo,boxes:[],ms:0,original,deep:settings.deep})
        if(needScout&&!model.endsWith('ready')) {
          setBusy('Loading scout')
          await preload('scout')
          setBusy('Scanning photo')
        }
      }
      const start=performance.now()
      const boxes=needScout?(previous??await detect('scout',photo,settings.deep)):[]
      const ms=needScout?(previous ? source!.ms : Math.round(performance.now()-start)):0
      setSource({photo,boxes,ms,original,deep:settings.deep})
      if(needScout) log('Scout found '+boxes.length+' swimmer(s) · '+ms+' ms'+(previous?' (reused)':''))
      if(!manual && settings.events && !boxes.length) {
        setSummary('No swimmer detected · held at sender. The scout can miss swimmers. Use Send photo to verify.')
        skipped('no scout detection',true)
        log('Photo held by detection rule')
        return
      }
      if(!tx.current || !ready){skipped('not connected',true);setSummary('Connect, then press Send photo');return}
      const methods = settings.method==='Compare' ? ['ROI-v3','ABR'] as const : [settings.method] as const
      const reports=[]
      const comparison=methods.length===2 ? serial.current+1 : 0
      let matched:number|undefined
      for (const method of methods){
        attempt=method
        frameId=++serial.current
        limit=matched??chosen*1000
        phase='encode'
        const encoding=performance.now()
        began=matched!==undefined&&method==='ABR'?encoding:captured
        setBusy('Encoding '+method)
        const frame=await prepare(photo,boxes,config,method,frameId,comparison,matched)
        const encMs=Math.round(performance.now()-encoding)
        const bytes=payloadSize(frame)
        if(comparison&&method==='ROI-v3') matched=bytes
        if(original) setSizes(prev=>[...prev,{method,bytes}])
        if(!tx.current) throw Error('Reconnect before sending.')
        setBusy('Sending '+method)
        phase='transfer'
        const channel:ReturnType<typeof sender>=tx.current
        const last=series.filter(r=>!r.held&&!r.failed&&!r.dropped).at(-1)
        const early=!!(frame.preview&&config.early&&canScanEarly(frame.bytes.byteLength,config.rate,last))
        if(frame.preview&&config.early&&!early) log('Preview scan skipped · short or unknown delivery window')
        const stats=await channel.send(frame,{...config,early})
        const totalMs=Math.round(performance.now()-began)
        const path=await channel.stats?.()
        if(channel!==tx.current) return
        const scoutMs=previous||(comparison&&method==='ABR')?0:ms
        const {packets,dropped,failed,fallback}=stats
        const row:Sample={method,budget:chosen,limit,id:frameId,bytes,scoutMs,encMs,...stats,totalMs,
          held:false,reason:failed?'missing chunks':fallback?'preview only':'complete',
          clock:comparison&&method==='ABR'?'encoding':manual?'resend':'capture',
          rate:config.rate,delay:config.delay,loss:config.loss,route:path?.route??'',rttMs:path?.rttMs??null,
          auto:!!settings.auto,preview:!!frame.preview,earlyScan:early,reused:!!previous&&method!=='ABR',
          sent:path?.sent,received:path?.received}
        record(row)
        if(settings.auto&&(!comparison||method==='ROI-v3')){
          const next=adaptive.current.observe(row)
          log('Auto · next '+next.budget+' KB · '+next.rate.toFixed(2)+' Mbps · '+(100*next.loss).toFixed(1)+'% recent chunk loss')
        }
        log(method+' · '+totalMs+' ms to '+(failed?'drop':'result')+' · '+encMs+' ms encoding')
        setCounts(c=>({sent:c.sent+1,bytes:c.bytes+bytes,drops:c.drops+dropped,packets:c.packets+packets}))
        reports.push(method+' · '+(failed?'frame dropped':fallback?'preview only':kb(bytes)))
        if(dropped) log(dropped+' of '+packets+' chunks lost')
      }
      setSummary(reports.join('  /  '))
    }catch(e){skipped(phase+' error');fail(e);setSummary('Transfer incomplete');running.current=false}
    finally{setBusy('');lock.current=false}
  }

  async function choose(f?:File){
    if(!f || lock.current || running.current) return
    setError('');setSource(undefined)
    if(mode==='local') setResults([])
    if(f.type.startsWith('video/')){
      setMovie(URL.createObjectURL(f));setSummary('Choose a frame or start live sampling');return
    }
    setMovie('')
    try {
      // Start the clock before decoding the chosen file. A resend can reuse the loaded image.
      const captured=performance.now()
      const bitmap=await createImageBitmap(f)
      const photo=snapshot(bitmap)
      bitmap.close()
      await run(photo,f.size,undefined,false,captured)
    } catch {fail('Choose a browser-readable JPG, PNG, WebP or video.')}
  }
  // Use the normal file path so the sample exercises the same detector,
  // byte cap, send rule and WebRTC connection as a user-selected photo.
  async function sendSample(){
    if(lock.current || !ready) return
    lock.current=true
    setBusy('Loading sample')
    let sample:File
    try{
      const response=await fetch('/art/sample.webp')
      if(!response.ok) throw Error()
      sample=new File([await response.blob()],'sample.webp',{type:'image/webp'})
    }catch{
      fail('Sample unavailable. Try again or choose a file.')
      return
    }finally{
      lock.current=false
      setBusy('')
    }
    await choose(sample)
  }

  // Wait for one reply before taking the next video frame. Slow links skip frames instead of building a queue.
  async function stream(){
    const player=video.current
    if(!player) return
    if(running.current){running.current=false;player.pause();setStreaming(false);return}
    running.current=true
    setStreaming(true)
    try {
      await player.play()
      while(running.current&&!player.ended&&!player.paused){
        const captured=performance.now()
        await run(snapshot(player),0,undefined,false,captured)
        await pause(120)
      }
    } catch(e){fail(e)}
    finally{running.current=false;setStreaming(false);player.pause()}
  }

  const blocked=!!busy||streaming
  const compare=results.length===2 && !preview
  const ack=notes.find(n=>n.includes('Delivery acknowledged'))?.match(/\d+ ms/)?.[0]
  const sorted=[...results].sort((a,b)=>b.header.method.localeCompare(a.header.method))
  const reset=()=>{
    setSource(undefined);setMovie('');setError('');setSummary('Select a photo to begin')
    if(mode==='local') setResults([])
  }
  return <>
    <div className="status">
      <div><i className={ready?'on':''}/>{mode==='local'?'Local WebRTC':'WebRTC'} · {link}</div>
      <button disabled={model!=='Retry models'} onClick={()=>{setError('');reload(modelRetry+1)}}>
        {model==='Loading models'?<LoaderCircle className="spin"/>:model==='Retry models'?<CircleAlert/>:<Check/>}{model}{model==='Loading models'&&loaded>0?' · '+loaded.toFixed(1)+' / '+(mode==='local'?'40.8':drone?'18.3':'34.3')+' MB':''}</button>
      {busy&&<span className="job"><LoaderCircle className="spin"/>{busy}</span>}
      {link==='Disconnected'&&<button onClick={()=>{setError('');setLink('Connecting');setQr('');setCopied(false);setRetry(retry+1)}}>Reconnect</button>}
    </div>
    {error&&<div className="error" role="alert"><CircleAlert/>{error}<button onClick={()=>setError('')}><X/></button></div>}
    {!ready&&mode==='receiver'&&qr&&<div className="pair panel"><img alt="Scan to join the receiver" src={qr}/>
      <div><h2>Pair the sender</h2><p>Scan with your phone or enter this code in Sender. Keep this tab open.</p>
      <button onClick={async()=>{await navigator.clipboard.writeText(location.origin+'/mission/#'+code);setCopied(true)}}><b>{code}</b>{copied?<Check/>:<Copy/>} {copied?'Copied':'Copy link'}</button></div></div>}
    {!ready&&mode==='sender'&&<form className="pair panel" onSubmit={e=>{e.preventDefault();if(valid.test(code)){if(code===join){setError('');setRetry(retry+1)}else connect(code)}}}>
      <label htmlFor="code">Enter the code shown on the receiver</label>
      <input id="code" placeholder="Receiver code" autoComplete="off" maxLength={10} value={code} onChange={e=>setCode(e.target.value.toLowerCase().trim())}/>
      <button className="primary" disabled={!valid.test(code)}>Connect <ArrowRight/></button></form>}

    <div className={'stations '+mode+(compare?' compare':'')}>
      {drone&&ground&&!compare&&<div className={'bridge '+(busy?'active':'')}><ArrowRight/></div>}
      {drone&&<section className="panel">
        <header><Drone/> Drone sender <em>YOLOv8n</em></header>
        <input type="file" ref={file} hidden accept="image/*,video/*" onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/>
        <input type="file" id="camera" hidden capture="environment" accept="image/*" disabled={blocked} onChange={e=>{void choose(e.target.files?.[0]);e.target.value=''}}/>
        <div onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);void choose(e.dataTransfer.files[0])}}>
        {movie&&<video controls playsInline muted ref={video} src={movie} onError={()=>fail('Video unavailable. Try an MP4 with H.264 video.')}/>}
        {!movie&&!source&&<div className={'screen drop '+(drag?'drag':'')}>
          <Chart/><Aircraft/>
          <strong>{busy||'Try a drone photo'}</strong><span>Or drop a JPG, PNG, WebP or short video here</span>
          <div className="fileActions">
            <button className="primary" disabled={blocked||!ready} onClick={sendSample}><Send/>Send sample</button>
            <button disabled={blocked} onClick={()=>file.current?.click()}><Upload/>Choose file</button>
          </div>
        </div>}
        {!movie&&source&&<Preview frame={source.photo} boxes={source.boxes} caption={source.ms?'Scout · '+source.boxes.length+' detected · '+source.ms+' ms':busy||'Photo loaded'}/>}
        </div>
        <div className="actionbar">
          {!movie&&!source&&<div className="hint"><FileImage/> {settings.events?'Auto-send on detection':'Auto-send every photo'}</div>}
          {(source||movie)&&<button disabled={blocked} onClick={()=>file.current?.click()}><Upload/>Replace</button>}
          {!movie&&<label htmlFor="camera" className="btn"><Camera/>Camera</label>}
          {movie&&<><button disabled={blocked} onClick={()=>{try{const captured=performance.now();void run(snapshot(video.current!),0,undefined,false,captured)}catch(e){fail(e)}}}>Scan frame</button>
            <button onClick={stream}>{streaming?<Square/>:<Video/>}{streaming?'Stop':'Sample video'}</button></>}
          {source&&!movie&&<button className="clear" aria-label="Clear photo" title="Clear photo" disabled={blocked} onClick={reset}><X/></button>}
          {source&&!movie&&<button disabled={!ready||blocked} className="primary" onClick={()=>run(source.photo,source.original,source.ms?source.boxes:undefined,true)}><Send/>Send photo</button>}
        </div>
        {(source||movie)&&<div className="report" aria-live="polite">{busy||summary}</div>}
        {source && !movie && sizes.length>0 && <div className="savings">
          <div>Original file <b>{kb(source.original)}</b></div>
          {sizes.map(({method,bytes})=><div key={method}>
            <span>{method} · {kb(bytes)}</span>
            <b>{sizeChange(bytes,source.original)}</b>
          </div>)}
          <small>Encoded size includes resizing and frame headers. Network overhead is excluded.</small>
        </div>}
      </section>}
      {ground&&compare&&sorted.map(r=><section key={r.header.id} className="panel station">
        <header><RadioTower/>{r.header.method}<em>{r.header.tiles.length?'Priority tiles':r.header.method!=='ABR'?'Whole-frame fallback':'Whole frame'}</em></header>
        <ResultView result={r}/>
      </section>)}
      {ground&&!compare&&<section className="panel station">
        <header><RadioTower/> Ground station <em>YOLOv8s</em></header>
        {preview ? <><Preview frame={preview} boxes={[]} caption="Receiving · awaiting result"/><div className="actionbar"><LoaderCircle className="spin"/>{model.endsWith('ready')?'Running detector':'Waiting for receiver model'}</div></> : !results.length ? <><Standby/><div className="actionbar"><div className="hint"><Radio/> {ready?'Listening for frames':'Awaiting connection'}</div></div></> :
          results.map(r=><ResultView result={r} key={r.header.id}/>)}
      </section>}
    </div>
    {compare&&<div className="comparison panel"><ArrowRightLeft/>
        <strong>Same frame · matched ABR limit</strong>
        {sorted.map(r=><span key={r.header.id}>{r.header.method} <b>{r.boxes.length} detected</b> · {kb(r.bytes)}</span>)}
        <small>{sorted[0].header.method} vs ABR · {sizeChange(sorted[0].bytes,sorted[1].bytes)}</small>
    </div>}
    {ground&&results.length>0&&!busy&&!preview&&<div className="nextTrial">
      <div><strong>What if packets go missing?</strong>
        <p>Try a separate UDP trial to see how often a complete photo arrives.</p></div>
      <a href="/network/">Test packet loss <ArrowRight/></a>
    </div>}
    {drone&&<Controls value={settings} onChange={setSettings} disabled={blocked}/>}
    {drone&&<Telemetry rows={series}/>}
    <details className="panel log"><summary><Activity/>Transmission log
      {drone&&<small>{ack?'Last ACK '+ack+' · ':''}{counts.sent} attempted · {kb(counts.bytes)} encoded · {counts.drops}/{counts.packets} chunks lost</small>}</summary>
      <div>{notes.map((n,i)=><div key={i}>{n}</div>)}</div>
    </details>
    {ground&&history.length>0&&<details className="panel history"><summary>Detection history · {history.length} latest frames</summary>
      {history.map((n,i)=><div key={i}>{n}</div>)}</details>}
  </>
}
