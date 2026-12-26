'use strict';
// Local frame experiment. Both modes receive exactly the same loss pattern.
let src=null,boxes=[],busy=false,loadId=0;
const S={alg:'cmp',deep:false};
const fields=['fb','bw','dl','ls'];
const statusText=t=>$('msg').textContent=t;
$('steps').innerHTML=STG.map((name,i)=>'<div class="step"><i>'+pad(i+1)+'</i><span>'+name+'</span></div>').join('');
const steps=all('#steps .step');
function progress(index,value=0,text=''){
 steps.forEach((elem,i)=>{elem.className='step'+(i<index?' done':i===index?' current':'');elem.firstChild.textContent=i<index?'✓':pad(i+1)});
 $('bar').firstChild.style.width=Math.max(0,(index+value)/6*100)+'%';
 if(text)statusText(text)
}
// Any input change invalidates the entire result, including the suggested next step.
function clearTest(message){
 $('pipelineStatus').hidden=true
 $('continue').hidden=true
 $('savings').hidden=true;$('out').replaceChildren();$('out').classList.remove('compare');progress(-1,0,message||'Ready to run with the current settings.')
}
function runLabel(){
 return {cmp:'Run comparison',roi:'Run ROI-v3',abr:'Run ABR'}[S.alg]
}
function sync(reset=true){
 fields.forEach((k,i)=>{
 const input=$(k);$('v'+(i+1)).textContent=input.value+[' KB',' Mbps',' ms','%'][i];
 input.style.setProperty('--val',100*(+input.value-input.min)/(input.max-input.min)+'%')
 });
 $('linkInfo').textContent=$('bw').value+' Mbps · '+$('dl').value+' ms delay · '+$('ls').value+'% loss'
 $('run').innerHTML=icon('play')+runLabel()
 const key=fields.slice(1).map(k=>$(k).value).join(',');
 all('#pre button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.p===key));
 all('#alg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.a===S.alg));
 $('deep').setAttribute('aria-checked',S.deep);
 $('matchRow').hidden=S.alg!=='cmp';if(reset)clearTest()
}
fields.forEach(k=>$(k).oninput=()=>sync());
all('#pre button').forEach(b=>b.onclick=()=>{b.dataset.p.split(',').forEach((v,i)=>$(fields[i+1]).value=v);sync()});
all('#alg button').forEach(b=>b.onclick=()=>{S.alg=b.dataset.a;sync()});
$('deep').onclick=()=>{S.deep=!S.deep;sync()};
$('reset').onclick=()=>{S.alg='cmp';$('match').checked=true;S.deep=false;fields.forEach(k=>$(k).value=$(k).defaultValue);sync()};
sync(false);
$('drop').onclick=$('browse').onclick=()=>$('file').click();
$('file').onchange=e=>{loadFile(e.target.files[0]);e.target.value=''};
$('smp').onclick=()=>loadInitial(true);
$('drop').ondragover=e=>{e.preventDefault();if(!busy)$('drop').classList.add('h')};
$('drop').ondragleave=()=>$('drop').classList.remove('h');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('h');loadFile(e.dataTransfer.files[0])};

function annotated(cv,detections,color){
 const out=mk(cv.width,cv.height),ctx=out.getContext('2d');
 ctx.drawImage(cv,0,0);
 const fs=cl(cv.width/42,10,22);
 ctx.font='bold '+fs+'px monospace';ctx.lineWidth=Math.max(1,fs/7);
 detections.forEach(b=>{
 const offset=fs*.55;
 ctx.fillStyle=ctx.strokeStyle=color;
 ctx.strokeRect(b.x-offset,b.y-offset,b.w+offset*2,b.h+offset*2);
 const label=Math.round(b.score*100)+'%',width=ctx.measureText(label).width+10;
 const x=cl(b.x-offset,0,out.width-width),y=b.y>offset+fs+9?b.y-offset-fs-7:b.y+b.h+offset;
 ctx.fillRect(x,y,width,fs+7);ctx.fillStyle='#052033';ctx.fillText(label,x+5,y+fs+2)
 });
 return out
}
function addPanel(title,tag,cv,rows){
 const panel=document.createElement('section');panel.className='panel';
 const head=document.createElement('div');head.className='panelHead';
 head.innerHTML='<h2>'+title+'</h2><span class="meta">'+tag+'</span>';panel.append(head);
 const zoom=document.createElement('button');zoom.className='picture';zoom.setAttribute('aria-label','Enlarge '+title);
 zoom.innerHTML=icon('expand');zoom.prepend(cv);panel.append(zoom);
 zoom.onclick=()=>{const copy=mk(cv.width,cv.height);copy.getContext('2d').drawImage(cv,0,0);$('large').replaceChildren(copy);$('zoomTitle').textContent=title+' · '+tag;$('zoom').showModal()};
 const dl=document.createElement('dl');for(const [key,value,tone] of rows){
 const label=document.createElement('dt'),val=document.createElement('dd');label.textContent=key;val.textContent=value;val.className=tone||'';dl.append(label,val)
 }
 panel.append(dl);$('out').append(panel)
 return panel
}

// Count the header as well as both JPEGs. Highlighting a tile only changes this preview.
function showAllocation(panel,bytes,header,canvas){
 const total=bytes.byteLength
 const metadata=new Uint8Array(bytes).indexOf(10)+1
 const detail=total-header.background-metadata
 const bar=document.createElement('div'),key=document.createElement('p')
 bar.className='byteBar';key.className='byteKey'
 const segments=[['Background',header.background],['Detail',detail],['Header',metadata]]
 for(const [name,size] of segments){
   const segment=document.createElement('i')
   segment.style.width=100*size/total+'%'
   segment.title=name+' · '+size+' bytes'
   bar.append(segment)
 }
 key.textContent=segments.map(([name,size])=>name+' '+labKB(size)).join(' · ')
 panel.append(bar,key)
 if(!detail)return
 const toggle=document.createElement('button')
 toggle.className='textButton tileToggle'
 const view=panel.querySelector('.picture canvas')
 const ctx=view.getContext('2d'),copy=mk(view.width,view.height)
 copy.getContext('2d').drawImage(view,0,0)
 function mark(active){
   toggle.textContent=active?'Hide priority tiles':'Show priority tiles'
   toggle.setAttribute('aria-pressed',active)
   ctx.drawImage(copy,0,0)
   if(!active)return
   const across=Math.ceil(canvas.width/64)
   ctx.fillStyle='#ffbc4729';ctx.strokeStyle='#ffcb68';ctx.lineWidth=2
   for(const index of header.tiles){
     const x=index%across*64,y=Math.floor(index/across)*64
     ctx.fillRect(x,y,64,64);ctx.strokeRect(x,y,64,64)
   }
 }
 mark(false)
 toggle.onclick=()=>mark(toggle.getAttribute('aria-pressed')!=='true')
 panel.append(toggle)
}
$('dismiss').onclick=()=>$('zoom').close();$('zoom').onclick=e=>{if(e.target===$('zoom'))$('zoom').close()};
function block(running){
 busy=running;for(const el of all('.panels button,.panels input'))el.disabled=running;
 $('run').innerHTML=running?'Running…':icon('play')+runLabel()
 $('adjust').hidden=running
}
function nearestScroll(){
 if(!lab)return
 $('pipelineStatus').focus({preventScroll:true})
 $('pipelineStatus').scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'})
}

let originalBytes=0,loading=false,studyLoaded=false
const labKB=n=>(n/1000).toFixed(2)+' KB'
const compressionLabel=bytes=>{
 const saved=100*(1-bytes/originalBytes)
 return Math.abs(saved).toFixed(2)+'% '+(saved<0?'larger':'smaller')
}
$('match').onchange=()=>clearTest()
async function loadInitial(force=false){
 if(!studyLoaded) void showStudy()
 if(busy||(!force&&(src||loading)))return
 await loadFile(null,true)
}
async function loadFile(file,sample=false){
 if(busy||(!sample&&!file))return
 if(!sample&&!/^image\/(jpeg|png|webp)$/i.test(file.type)){
   $('sourceNote').textContent='Choose a JPG, PNG or WebP photo.';return
 }
 // A slow earlier upload must not replace a newer photo when it finally opens.
 const id=++loadId
 loading=true
 $('run').disabled=true
 try{
   const input=sample?await (await fetch(aerial.src)).blob():file
   const [bitmap,codec]=await Promise.all([createImageBitmap(input),import('/engine/codec.js')])
   try{
     if(id!==loadId)return
     src=codec.snapshot(bitmap)
     originalBytes=input.size
     $('dims').textContent=src.width+' × '+src.height
     $('drop').replaceChildren(src)
     $('sourceNote').textContent=(sample?'Illustrative sample':'Input photo')+' · '+labKB(input.size)+
       (bitmap.width!==src.width||bitmap.height!==src.height?' · Resized for encoding':'')+' · Drop a photo to replace.'
     clearTest('Ready to compress. The first scan downloads the models to this device.')
   }finally{bitmap.close()}
 }catch{
   if(id===loadId)$('sourceNote').textContent='Could not open this image. Try another photo.'
 }finally{if(id===loadId){loading=false;$('run').disabled=!src}}
}

function summary(frames){
 const root=$('savings')
 root.replaceChildren()
 for(const {bytes,header} of frames){
   const size=bytes.byteLength
   const row=document.createElement('div')
   const name=document.createElement('span'),amount=document.createElement('strong'),ratio=document.createElement('span')
   name.textContent=header.method+' · '+labKB(originalBytes)+' → '+labKB(size)
   amount.textContent=compressionLabel(size)
   ratio.textContent=(originalBytes/size).toFixed(2)+'× compression'
   row.append(name,amount,ratio)
   root.append(row)
 }
 root.hidden=false
}

async function run(){
 if(busy||loading||!src)return
 block(true)
 clearTest()
 $('pipelineStatus').hidden=false
 $('resultTitle').textContent='Processing photo'
 const downloads={scout:0,receiver:0,runtime:0}
 function update({detail}){
   downloads[detail.role]=detail.received
   const mb=(downloads.scout+downloads.receiver+downloads.runtime)/1e6
   const fraction=Math.min(1,mb/40.77)
   progress(1,.1+.55*fraction,mb>=40.76?'Starting the detectors…':
     'Loading detectors · '+mb.toFixed(1)+' of 40.8 MB. Keep this tab open. The first run can take a few minutes.')
 }
 window.addEventListener('model-progress',update)
 try{
   progress(0,.5,'Preparing the frame…');nearestScroll()
   const [codec,detector]=await Promise.all([import('/engine/codec.js'),import('/engine/detect.js')])
   progress(1,.1,'Loading the scout and receiver models…')
   await Promise.all(['scout','receiver'].map(role=>detector.preload(role)))
   progress(1,.7,'Finding swimmer candidates with YOLOv8n…')
   boxes=await detector.detect('scout',src,S.deep)
   progress(2,.2,'Encoding JPEG data and counting the header and tile map…')
   const cap=+$('fb').value*1000,rate=+$('bw').value,delay=+$('dl').value
   // Byte matching uses the measured ROI frame, including its header. The
   // nominal slider budget is only an upper bound on that first encode.
   const matched=S.alg==='cmp'&&$('match').checked
   const frames=[]
   if(S.alg!=='abr')frames.push(await codec.encode(src,boxes,'ROI-v3',cap,1,0,S.deep))
   if(S.alg!=='roi')frames.push(matched?await codec.uniformFit(src,frames[0].bytes.byteLength,1,S.deep):
     await codec.encode(src,boxes,'ABR',cap,1,0,S.deep))
   summary(frames)
   $('out').classList.toggle('compare',frames.length===2)
   // Link time in ms is the added delay plus the time needed to send all the bits.
   const eta=n=>Math.round(delay+8*n/(1000*rate))
   const longest=Math.max(...frames.map(f=>eta(f.bytes.byteLength)))
   progress(3,.5,'Simulating each method independently at '+rate+' Mbps…')
   await sleep(longest)
   // Share the same sequence of chunk losses. A shorter frame only sees
   // the prefix it needs, and a single missing chunk prevents decoding.
   const lost=Array.from({length:Math.ceil(cap/12000)},()=>Math.random()*100<+$('ls').value)
   addPanel('Drone view','Scout',annotated(src,boxes,'#ffc078'),[
     ['Original size',labKB(originalBytes)],['Working frame',src.width+' × '+src.height],
     ['Detector','YOLOv8n'],['Candidates',boxes.length],['Frame limit',labKB(cap)],
     ['Original link time',eta(originalBytes)+' ms']])
   const findings=[]
   let dropped=0
   for(const {bytes,header} of frames){
     const n=bytes.byteLength,chunks=Math.ceil(n/12000)
     const missing=lost.slice(0,chunks).filter(Boolean).length
     const rows=[['Encoded payload',n.toLocaleString('en-US')+' bytes','good'],['Link time',eta(n)+' ms'],
       ['Chunks lost',missing+' / '+chunks,missing?'warn':''],['Priority tiles',header.tiles.length],
       ['JPEG quality',header.quality+(header.detail?' / '+header.detail:'')]]
     if(missing){
       dropped++
       const blank=mk(src.width,src.height),context=blank.getContext('2d')
       context.font='bold '+Math.round(src.width/22)+'px Inter';context.fillStyle='#ffc277';context.textAlign='center'
       context.fillText('Frame dropped',src.width/2,src.height/2)
       addPanel(header.method,'Incomplete',blank,[...rows,['Receiver','Skipped','warn']])
       continue
     }
     progress(4,.5,'Reconstructing '+header.method+' from the encoded bytes…')
     const {picture}=await codec.decode(bytes)
     progress(5,.3,'Scanning the '+header.method+' reconstruction with YOLOv8s…')
     const rx=await detector.detect('receiver',picture,S.deep)
     findings.push(header.method+' flagged '+rx.length)
     const tag=header.tiles.length?'Priority tiles':header.method==='ROI-v3'?'Fallback':matched?'Byte matched':'Whole frame'
     const panel=addPanel(header.method,tag,annotated(picture,rx,'#7affda'),[...rows,['Detections',rx.length]])
     const explanation=document.createElement('p')
     explanation.className='resultCopy'
     explanation.textContent=header.tiles.length?'ROI-v3 used more detail around likely swimmers. Reveal the tiles to see where.':
       header.method==='ABR'?'ABR applies one JPEG quality to the whole photo.':'No priority tiles fit or were selected. ROI-v3 used a whole-frame JPEG.'
     panel.append(explanation)
     showAllocation(panel,bytes,header,picture)
   }
   $('resultTitle').textContent=dropped?'Incomplete delivery':'Receiver detections'
   const takeaway=dropped
     ? dropped+' of '+frames.length+' frames dropped. Choose Edit settings, then Clear to retry without loss.'
     : findings.join(' · ')+'. '+(matched?'The ROI-v3 file size set the limit for ABR. ':'')+
       'Select a photo to zoom in. Boxes can include false alarms or miss swimmers.'
   progress(6,0,takeaway)
   $('continue').hidden=!!dropped
   nearestScroll()
 }catch(error){
   $('resultTitle').textContent='Run interrupted'
   $('savings').hidden=true
   $('out').replaceChildren()
   progress(-1,0,'Unable to finish. '+error.message+' Check your connection and retry.')
 }finally{window.removeEventListener('model-progress',update);block(false)}
}

// Only the saved study has labels. Keep its recall separate from the current photo.
async function showStudy(){
 studyLoaded=true
 const root=$('study')
 try{
   const response=await fetch('/research/proposal_val_fast.csv')
   if(!response.ok) throw Error()
   const [head,...lines]=(await response.text()).trim().split(/\r?\n/)
   const keys=head.split(',')
   const data=lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[keys[i],v])))
   const clean=data.find(r=>r.method==='Clean')
   const caption=document.createElement('p')
   caption.textContent=clean.frames+' labeled images · '+(Number(clean.tp)+Number(clean.fn))+' swimmers · '+clean.small+' small swimmers. Clean receiver recall was '+clean.recall+'%.'
   const table=document.createElement('table')
   const add=cells=>{
     const row=table.insertRow()
     for(const value of cells)row.insertCell().textContent=value
   }
   add(['Limit','Method','Mean KB','Saved','Recall','Small recall','Precision'])
   for(const r of data.filter(r=>['ROI-v3','ABR-fit'].includes(r.method))){
     add([r.budget+' KB',r.method==='ABR-fit'?'Matched ABR':r.method,r.meanKB,r.savedPct+'%',r.recall+'%',r.smallRecall+'%',r.precision+'%'])
   }
   const scroll=document.createElement('div');scroll.append(table)
   const note=document.createElement('p')
   note.textContent='Every photo, Fast scan, zero loss. Small means the longest box side is at most 3.5% of the longest image side. Matched ABR uses the actual ROI payload as a ceiling. Savings include frame headers and exclude network overhead. The CSV also estimates delivery at 0.5 Mbps, 250 ms delay and 10% independent chunk loss. This selected sample does not establish rescue reliability.'
   root.replaceChildren(caption,scroll,note)
 }catch{studyLoaded=false;root.textContent='Study unavailable. Try reloading the page.'}
}
$('adjust').onclick=()=>{
 $('fb').focus({preventScroll:true})
 document.querySelector('.config').scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'})
}
$('run').onclick=run
if('scrollRestoration' in history)history.scrollRestoration='manual'
route()
requestAnimationFrame(tick)
