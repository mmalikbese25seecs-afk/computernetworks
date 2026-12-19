'use strict';
const $=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
const cl=(v,a,b)=>Math.min(b,Math.max(a,v)), R=Math.random, sleep=ms=>new Promise(r=>setTimeout(r,ms));
const mk=(w,h)=>Object.assign(document.createElement('canvas'),{width:Math.max(1,Math.round(w)),height:Math.max(1,Math.round(h))});
const icon=name=>'<svg class="ic" aria-hidden="true"><use href="#'+name+'"/></svg>';
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const pad=n=>String(n).padStart(2,'0');
const STG=['Capture','Detect','Compress','Transmit','Reconstruct','Verify'];
const aerial=$('sampleImg'), radio=$('linkImg');
let pausedAt=0,lab=false,stageIndex=-1,started=0,playing=false,playAt=0,chapterMs=8000,lastFrame=-1000,autoMove=0;
let heat=false,lossMode=1,repeat=0,localClock=0;
// Heading scale, range rings and simulated rescue contacts.
function dial(){
 let s='<g fill="none" stroke="currentColor" stroke-width=".65">';
 for(let a=0;a<360;a+=5)s+='<path transform="rotate('+a+')" d="M0 -59V-'+(a%30===0?53:56)+'" opacity="'+(a%30===0?1:.6)+'"/>';
 for(let r of [17,35,53])s+='<circle r="'+r+'" opacity="'+(r===53?.84:.44)+'"/>';
 s+='<path d="M-53 0H53 M0 -53V53 M-37 -37L37 37 M37 -37L-37 37" opacity=".32" stroke-dasharray="2 2"/></g>';
 s+='<g fill="#d9faff" font-family="DM,monospace" font-size="10.5" text-anchor="middle"><text y="-62">N</text><text x="65" y="4">E</text><text y="70">S</text><text x="-65" y="4">W</text></g>';
 s+='<path d="M0 -8 5 6 0 4-5 6Z" fill="#7ff7ff" transform="rotate(23)"/>';
 for(let [x,y,c,d] of [[-20,19,'#ffb06b',1],[25,-21,'#6ffaff',2],[13,31,'#6ffaff',.3]]){
 s+='<g fill="'+c+'" style="animation:blip 3s ease-in-out -'+d+'s infinite"><circle cx="'+x+'" cy="'+y+'" r="5" opacity=".24"/><circle cx="'+x+'" cy="'+y+'" r="2.5"/></g>'}
 $('dial').innerHTML=s;
}
dial();
// World coordinates match the panoramic plate, independent of screen size.
const W=1881,H=836,view=$('view'),scene=$('scene'),ocean=$('bayPhoto');
// Files stay local. A marker plays the original take, while the film uses the edited timeline.
const chaptersFilm=[
 {name:'West bridge',title:'The first call',note:'A witness spots something in the waves below the bridge and calls for help.',play:'Play witness scene',
  file:'Woman_pointing_at_water_4d12fe47.mp4',cues:[[3.05,4.94,'Witness','Someone’s in the water!']]},
 {name:'Harbor control',title:'A position on the water',note:'The dispatcher spots an orange vest on her monitor and radios Rescue One.',play:'Play dispatch scene',
  file:'Rescue_dispatcher_speaking_to_team_5cbed527.mp4',cues:[[5.04,7.06,'Dispatch','Rescue One, I have a position.']]},
 {name:'Rescue helicopter',title:'Over the channel',note:'Join the pilot in the cockpit as he guides the cutter toward the swimmer.',play:'Play cockpit scene',
  file:'Helicopter_flying_over_coastal_city_819ece39.mp4',cues:[[3.68,4.76,'Pilot','I see him.'],[4.82,6.23,'Pilot','Off your bow.']]},
 {name:'Swimmer',title:'Below the surface',note:'Look up at the helicopter through the swimmer’s eyes as a wave breaks over him.',play:'Play swimmer POV',
  file:'Man_in_water_calling_helicopter_fe7132e3.mp4',cues:[[1.05,2.34,'Swimmer','Over here!']]},
 {name:'East lighthouse',title:'Ten degrees to port',note:'From the lantern room, the keeper radios a course change to the cutter.',play:'Play lighthouse scene',
  file:'Lighthouse_keeper_using_radio_19b37f4e.mp4',cues:[[4.31,6.49,'Keeper','Cutter, ten degrees to port.']]},
 {name:'Rescue cutter',title:'In the searchlight',note:'Fly ahead of the cutter as its drone sweeps the waves for a flash of orange.',play:'Play drone search',
  file:'Quadcopter_rescues_swimmer_in_water_df8c60ea.mp4',cues:[[3.05,5.42,'Drone operator','Visual! Two o’clock, orange vest!'],[5.54,6.48,'Swimmer','Here!'],[6.98,8.04,'Cutter','We’ve got him.']]}
];
const filmOrder=[0,1,3,5,4,2];
// 24 fps. Each entry holds the first frame in the edit, source take and source in-point.
const cuts=[[0,0,0],[126,1,22],[278,2,0],[321,3,0],[394,2,43],[507,3,73],[546,4,0],[720,3,144],[766,5,0]];
const chapterTimes=chaptersFilm.map((_,i)=>cuts.find(c=>c[1]===i)[0]/24);
const film=$('cinema'),frame=$('movie'),seek=$('seekFilm');
let reel=0,story=false,wakeUntil=0,ending=false,captions=true,lastCaption=null,playToken=0;
let origin,loadProblem=false;
const stamp=t=>Math.floor(t/60)+':'+pad(Math.floor(t)%60);
const lengthOfFilm=()=>Number.isFinite(frame.duration)&&frame.duration>0?frame.duration:story?976/24:8.043;
function showControls(){film.classList.remove('quiet');wakeUntil=performance.now()+2600}
function soundButton(){
 const off=frame.muted||!frame.volume;
 $('movieSound').innerHTML=icon(off?'soundOff':'soundOn');
 $('movieSound').setAttribute('aria-label',off?'Unmute movie':'Mute movie');
 $('movieSound').setAttribute('aria-pressed',String(!off));
 $('movieVolume').value=off?0:frame.volume;
}
function playbackState(){
 const stopped=frame.paused||ending;
 $('toggleFilm').innerHTML=icon(stopped?'play':'pause');
 $('toggleFilm').setAttribute('aria-label',stopped?'Play':'Pause');
 if(stopped)showControls();
}
function setChapter(n){
 reel=n;
 const ch=chaptersFilm[n];
 $('chapterNo').textContent=story?'SeaLink  /  Rescue One':'Scene '+pad(n+1)+' of 06  ·  '+ch.name;
 $('filmTitle').textContent=story?ch.name:ch.title;
 $('prevFilm').disabled=n===0;
 $('nextFilm').disabled=n===chaptersFilm.length-1;
}
function updateClock(t){
 const limit=lengthOfFilm();
 seek.max=limit;
 seek.value=t;
 seek.style.setProperty('--at',100*t/limit+'%');
 const total=Math.round(limit);
 const label=stamp(t>=limit-.04?total:t)+' / '+stamp(total);
 if($('timeFilm').textContent!==label)$('timeFilm').textContent=label;
}
function setFilmTime(v){
 ending=false;$('finish').hidden=true;lastCaption=null;
 const target=cl(v,0,lengthOfFilm());
 frame.currentTime=target;
 showControls();updateClock(target);tickFilm(performance.now());
}
function movieError(){
 if(!film.open)return;
 loadProblem=true;showControls();
 $('lines').textContent='Cannot open '+frame.getAttribute('src')+'. Check your connection and try again.';
}
function playHere(){
 const token=++playToken;
 frame.play().catch(e=>{
  if(token!==playToken||!film.open||e.name==='AbortError')return;
  if(frame.error){movieError();return}
  showControls();$('toggleFilm').focus({preventScroll:true});
 });
}
function loadReel(n){
 if(!film.open){
  film.showModal();mixAudio();
  $('closeFilm').setAttribute('aria-label',origin===$('watchRescue')?'Back to overview':'Back to bay');
  $('closeFilm').title='Close film (Esc)';
 }
 const file='/films/'+(story?'SeaLink Rescue.mp4':chaptersFilm[n].file);
 loadProblem=false;ending=false;lastCaption=null;
 $('lines').textContent='';$('finish').hidden=true;
 if(frame.getAttribute('src')!==file||frame.error)frame.src=file;
 setChapter(n);
 $('toggleFilm').focus({preventScroll:true});
 setFilmTime(story?chapterTimes[n]:0);playHere();
}
function doneFilm(){
 if(ending||!film.open||!frame.ended)return;
 ending=true;showControls();$('lines').textContent='';updateClock(lengthOfFilm());
 $('endLine').textContent=story||reel===5?'Swimmer located.':chaptersFilm[reel].title;
 $('continueFilm').textContent=story?(origin===$('watchRescue')?'Explore the bay':'Return to bay'):reel===5?'Watch full rescue':'Next · '+chaptersFilm[reel+1].name;
 $('finish').hidden=false;$('continueFilm').focus({preventScroll:true});playbackState();
}
function quitFilm(){
 if(!film.open)return;
 playToken++;frame.pause();film.close();mixAudio();origin.focus({preventScroll:true});
}
function tickFilm(now){
 if(!film.open||ending||loadProblem||!frame.readyState)return;
 if(!frame.paused&&now>wakeUntil)film.classList.add('quiet');
 const t=frame.currentTime;
 let take=reel,local=t;
 if(story){
  const [first,source,offset]=cuts.findLast(c=>c[0]<=t*24+.001);
  take=source;local=t+(offset-first)/24;
  const chapter=chapterTimes.findLastIndex(at=>at<=t+.0001);
  if(chapter!==reel)setChapter(chapter);
  if($('filmTitle').textContent!==chaptersFilm[take].name)$('filmTitle').textContent=chaptersFilm[take].name;
 }
 updateClock(t);
 const cue=captions&&chaptersFilm[take].cues.find(([a,b])=>local>=a&&local<b);
 if(cue!==lastCaption){
  lastCaption=cue;
  $('lines').innerHTML=cue?'<span>'+cue[2]+'</span>'+cue[3]:'';
 }
}
function toggleMovie(){
 if(ending||loadProblem){loadReel(ending&&story?0:reel);return}
 if(frame.paused){showControls();playHere()}else frame.pause();
}
function launchMovie(button,full){
 origin=button;story=full;manual();loadReel(story?0:filmOrder[place]);
}
$('watchRescue').onclick=()=>launchMovie($('watchRescue'),true);
$('startFilm').onclick=()=>launchMovie($('startFilm'),place<0);
$('closeFilm').onclick=quitFilm;
$('prevFilm').onclick=()=>{if(reel>0)loadReel(reel-1)};
$('nextFilm').onclick=()=>{if(reel<5)loadReel(reel+1)};
$('continueFilm').onclick=()=>{
 if(story){quitFilm();if(!exploring)change('#bay')}
 else if(reel===5){story=true;loadReel(0)}
 else loadReel(reel+1)
};
$('replayFilm').onclick=()=>loadReel(story?0:reel);
$('movieSound').onclick=()=>{
 frame.muted=!(frame.muted||!frame.volume);
 if(!frame.muted&&!frame.volume)frame.volume=1;
 soundButton();showControls()
};
$('movieVolume').oninput=e=>{frame.volume=Number(e.target.value);frame.muted=!frame.volume;showControls()};
$('captions').onclick=()=>{
 captions=!captions;$('captions').setAttribute('aria-pressed',captions);
 lastCaption=null;showControls();tickFilm(performance.now());
};
seek.oninput=e=>setFilmTime(+e.target.value);
frame.onplay=frame.onpause=playbackState;
frame.onvolumechange=soundButton;
frame.onended=doneFilm;
frame.onerror=movieError;
frame.onclick=e=>{
 if(e.pointerType==='touch'&&film.classList.contains('quiet'))showControls();
 else toggleMovie()
};
film.oncancel=e=>{e.preventDefault();quitFilm()};
film.onpointermove=film.onfocusin=showControls;
film.onkeydown=e=>{
 if(e.metaKey||e.ctrlKey||e.altKey)return;
 showControls();
 switch(e.key.toLowerCase()){
 case ' ':toggleMovie();break;
 case 'm':$('movieSound').click();break;
 case 'c':$('captions').click();break;
 case 'arrowleft':case 'arrowright':
  if(e.target===$('movieVolume'))return;
  setFilmTime(frame.currentTime+(e.key==='ArrowLeft'?-2:2));break;
 default:return;
 }
 e.preventDefault();
};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&film.open)frame.pause()});
soundButton();playbackState();
const places=[
 ['West bridge',212,378,2.12,'A second aircraft searches the channel while the drone scans the open bay.','See the camera feed',0],
 ['Harbor skyline',649,339,1.9,'City lights and boat wakes fill the frame. The encoder can spend fewer bits on this background.','Explore compression',2],
 ['Swimmer',1111,661,2.15,'The orange life jacket helps the onboard detector mark the swimmer for extra detail.','See detection',1],
 ['Rescue cutter',1442,478,2.28,'The crew receives the drone image in small chunks. A dropped chunk leaves a gap in the picture.','Follow the transmission',3],
 ['East lighthouse',1792,346,2.22,'The lighthouse marks the edge of the search area. On the cutter, a second scan checks who is still visible.','Check the received frame',5],
 ['Rescue helicopter',165,320,2.88,'','See the camera feed',0]
];
const camera={x:0,y:0,sx:1,sy:1},goal={...camera},lock=$('lock');
let exploring=false,w=0,h=0,base=1,place=-1,zoom=1,dirty=true,previous=0;
const pins=places.map(([name],i)=>{
 const pin=document.createElement('button'),stop=document.createElement('button');
 pin.className='pin';pin.innerHTML='<span>'+name+'</span>';
 for(const el of [pin,stop]){
  el.title=name;el.setAttribute('aria-label','View '+name);
  el.onclick=()=>{flyTo(i);if(el===pin)stop.focus({preventScroll:true})};
 }
 $('pins').append(pin);$('stops').append(stop);
 return {pin,stop};
});
function describe(i){
 place=i;
 $('placeName').textContent=i<0?'Free look':places[i][0];
 $('placeIndex').textContent=i<0?'Search area  /  Simulation':'View '+pad(i+1)+' / '+pad(places.length);
 $('placeNote').textContent=i<0?'Drag to look around. Select a marker for a scene, or watch the full rescue.':chaptersFilm[filmOrder[i]].note;
 $('startFilm').innerHTML=icon('play')+(i<0?'Watch full rescue · 0:41':chaptersFilm[filmOrder[i]].play);
 $('placeAction').hidden=i<0;
 if(i>=0)$('placeAction').innerHTML=places[i][5]+icon('next');
 pins.forEach(({stop},j)=>{if(i===j)stop.setAttribute('aria-current','true');else stop.removeAttribute('aria-current')});
}
function bound(){
 goal.x=cl(goal.x,w-W*goal.sx,0);goal.y=cl(goal.y,h-H*goal.sy,0);
 dirty=true;
}
function aim(x,y,m,px=w/2,py=h/2){
 zoom=cl(m,1,3.5);
 goal.sx=goal.sy=base*zoom;
 goal.x=px-x*goal.sx;goal.y=py-y*goal.sy;
 bound();
 $('magnification').textContent=zoom.toFixed(1)+'×';
 $('farther').disabled=zoom<=1;$('nearer').disabled=zoom>=3.5;
}
function flyTo(i){
 describe(i);
 if(i<0){aim(w<h?1442:1050,493,w<h?1.26:1.17,w*.53,h*.48);return}
 const [,x,y,m]=places[i];
 aim(x,y,i===2?2.32:Math.max(1.32,m*Math.min(1,w/h/1.5)),w*.55,h*.44);
}
function stepView(dir){
 flyTo(place<0?(dir>0?0:places.length-1):(place+dir+places.length)%places.length);
}
function zoomBy(factor,x=w/2,y=h/2){
 aim((x-goal.x)/goal.sx,(y-goal.y)/goal.sy,zoom*factor,x,y);
}
function resizeBay(snap=true){
 if(!view.clientWidth||!view.clientHeight)return;
 w=view.clientWidth;h=view.clientHeight;
 base=Math.max(w/W,h/H);
 if(exploring)flyTo(place);
 else{
  const stacked=h<$('overview').clientHeight*.75;
  goal.sy=h/H*1.03;
  goal.sx=Math.max(w/W*1.035,Math.min(goal.sy,w/(stacked?830:1260)));
  goal.x=w*(stacked?.466:.615)-1111*goal.sx;
  goal.y=(h-H*goal.sy)/2;
  bound();
  lock.style.width=137*goal.sx+'px';lock.style.height=100*goal.sy+'px';
 }
 if(snap||reduced.matches)Object.assign(camera,goal);
 project();
}
function project(){
 const {x,y,sx,sy}=camera;
 scene.style.transform='translate3d('+x+'px,'+y+'px,0) scale('+sx+','+sy+')';
 if(!exploring){
  lock.style.left=x+1111*sx+'px';lock.style.top=y+667*sy+'px';
 }else{
  const infoBox=$('location'),bottomEdge=infoBox.offsetTop-20,rightEdge=infoBox.offsetLeft+infoBox.offsetWidth+20;
  pins.forEach(({pin},i)=>{
   const [,u,v]=places[i],px=x+u*sx,py=y+(v-(i===2?69:i===3?110:i===5?24:i===0?12:49))*sy;
   pin.hidden=i===place||(py>bottomEdge&&px<rightEdge)||px<20||px>w-20||py<$('mast').offsetHeight+20||py>h-65;
   pin.style.left=px+'px';pin.style.top=py+'px';
  });
 }
}
function setExploring(active){
 const changed=active!==exploring;
 exploring=active;
 document.body.classList.toggle('roaming',active);
 $('look').hidden=$('pins').hidden=!active;
 if(changed){describe(-1);contacts.clear()}
 if(active)window.scrollTo(0,0);
 resizeBay(!changed||!previous);
 if(active)$('leaveBay').focus({preventScroll:true});
 else if(changed&&location.hash==='#overview')$('enterBay').focus({preventScroll:true});
}
$('west').onclick=()=>stepView(-1);$('east').onclick=()=>stepView(1);
$('resetCam').onclick=()=>flyTo(-1);
$('placeAction').onclick=()=>{if(place>=0)openStage(places[place][6])};
$('nearer').onclick=()=>zoomBy(1.3);$('farther').onclick=()=>zoomBy(1/1.3);
addEventListener('resize',()=>resizeBay());
addEventListener('keydown',e=>{
 if(film.open||!exploring||e.metaKey||e.altKey||e.ctrlKey)return;
 switch(e.key){
  case 'Escape':change('#overview');break;
  case 'ArrowLeft':stepView(-1);break;
  case 'ArrowRight':stepView(1);break;
  case '=':case '+':zoomBy(1.25);break;
  case '-':zoomBy(.8);break;
  case '0':flyTo(-1);break;
  default:return;
 }
 e.preventDefault();
});
const contacts=new Map();
function gesture(){
 const [a,b]=contacts.values();
 return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]))]:[...a,1];
}
view.addEventListener('pointerdown',e=>{
 if(!exploring||e.target.closest('button')||e.button!==0)return;
 view.setPointerCapture(e.pointerId);contacts.set(e.pointerId,[e.clientX,e.clientY]);
});
view.addEventListener('pointermove',e=>{
 if(!contacts.has(e.pointerId))return;
 const [px,py,d]=gesture();
 contacts.set(e.pointerId,[e.clientX,e.clientY]);
 const [x,y,dist]=gesture();
 if(place!==-1)describe(-1);
 if(contacts.size>1)zoomBy(dist/d,px,py);
 goal.x+=x-px;goal.y+=y-py;bound();
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(name,e=>contacts.delete(e.pointerId));
view.addEventListener('wheel',e=>{
 if(!exploring||e.ctrlKey)return;
 e.preventDefault();zoomBy(Math.exp(-cl(e.deltaY,-150,150)*.002),e.clientX,e.clientY);
},{passive:false});

// Add traveling light on the sea. Only the water band needs a fragment pass.
// Coordinates are measured from the top of the panorama.
function seaRenderer(){
 const canvas=$('water'),gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false});
 if(!gl)return;
 canvas.width=W;canvas.height=H-480;canvas.style.top=480+'px';canvas.style.height=canvas.height+'px';
 const program=gl.createProgram();
 function shader(type,code){
  const s=gl.createShader(type);gl.shaderSource(s,code);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
  gl.attachShader(program,s);gl.deleteShader(s);
 }
 shader(gl.VERTEX_SHADER,'attribute vec2 pos;void main(){gl_Position=vec4(pos,0.,1.);}');
 shader(gl.FRAGMENT_SHADER,`
 precision highp float;
 uniform sampler2D photo;
 uniform float t;
 void main(){
  vec2 p=vec2(gl_FragCoord.x,836.-gl_FragCoord.y);
  vec2 uv=p/vec2(1881.,836.);
  float depth=smoothstep(481.,836.,p.y);
  float surf=smoothstep(487.,525.,p.y);
  surf*=smoothstep(42.,78.,length((p-vec2(1110.,663.))*vec2(.86,1.)));
  surf*=smoothstep(110.,155.,length((p-vec2(1440.,495.))*vec2(.82,1.9)));
  surf*=smoothstep(60.,190.,p.x-.97*(p.y-655.));
  surf*=1.-smoothstep(1650.,1750.,p.x)*(1.-smoothstep(499.,534.,p.y));
  vec2 q=vec2((p.x-980.)*.034,400.)/(.68+(p.y-480.)*.003);
  vec4 a=vec4(q.x+q.y,1.8*q.x-q.y*1.3,q.x*.52+q.y*.46,q.x*3.6+q.y*2.25)
      +t*vec4(-1.9,2.63,-1.26,-3.22);
  vec4 waves=sin(a);
  vec4 slope=cos(a);
  float swell=dot(waves,vec4(.46,.17,.31,.06));
  vec3 normal=normalize(vec3(dot(slope,vec4(.26,.12,.18,.055)),1.,dot(slope,vec4(.27,-.15,.23,.16))));
  vec3 ray=normalize(vec3((p.x-1555.)*.0018,.16+depth*.2,1.));
  float flash=pow(max(0.,dot(normal,normalize(vec3(ray.x,.95,ray.y)))),48.);
  vec3 color=texture2D(photo,uv).rgb;
  float foam=smoothstep(.22,.8,color.g);
  float sun=smoothstep(.05,.35,color.r-color.b);
  vec3 light=mix(vec3(.35,.68,.82),vec3(1.,.68,.26),sun);
  color+=surf*(color*(.16*swell+.07*waves.y)+light*(.024*swell+flash*(.065+.28*foam+.15*sun)));
  gl_FragColor=vec4(color,1.);
 }`);
 gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return;
 gl.useProgram(program);
 const pos=gl.getAttribLocation(program,'pos'),time=gl.getUniformLocation(program,'t');
 gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
 gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);gl.enableVertexAttribArray(pos);
 gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,ocean);
 gl.viewport(0,0,W,H-480);
 canvas.addEventListener('webglcontextlost',()=>{renderSea=null;canvas.hidden=true});
 return t=>{gl.uniform1f(time,t);gl.drawArrays(gl.TRIANGLES,0,3)};
}
let renderSea;
const air=$('atmosphere'),mist=air.getContext('2d'),glints=[];
const spray=Array.from({length:96},()=>[R(),R(),R(),R()]);
ocean.decode().then(()=>{
 const probe=mk(W,H),ctx=probe.getContext('2d');ctx.drawImage(ocean,0,0);
 const data=ctx.getImageData(0,0,W,H).data;
 for(let i=0;i<14000;i++){
  const x=Math.floor(R()*W),y=Math.floor(520+R()*316),k=(W*y+x)*4;
  if(data[k]>164&&!(x>1040&&x<1170&&y>615&&y<709)&&!(x>1300&&x<1550&&y<566))
    glints.push([x,y,R()*6.28,1+R()*2.2,data[k]>data[k+2]+40]);
 }
 try{if(!reduced.matches)renderSea=seaRenderer()}catch{renderSea=null}
}).catch(()=>{});
function flare(x,y,size,color,intensity){
 const c=mist,g=c.createRadialGradient(x,y,0,x,y,size);
 g.addColorStop(0,'#fff');g.addColorStop(.16,color);g.addColorStop(1,color+'00');
 c.globalAlpha=intensity;c.fillStyle=g;c.fillRect(x-size,y-size,2*size,2*size);
}
// A rigid inflatable crosses the channel. The wake widens with distance
// behind the stern and breaks into spray as the bow pitches into a swell.
function launch(t){
 const c=mist,x=1288-((t*24+357)%1265),y=522+5*Math.sin(x*.007)+Math.sin(t*3)*1.2;
 const fade=cl(Math.min(1275-x,x-126)/55,0,1);
 if(!fade)return;
 c.save();c.translate(x,y);c.globalAlpha=fade;
 const wake=c.createLinearGradient(0,0,124,0);
 wake.addColorStop(0,'#ffffffe0');wake.addColorStop(.3,'#ddf8ff99');wake.addColorStop(1,'#abddeb00');
 c.fillStyle=wake;
 for(let i=0;i<96;i++){
  const d=(i*9.784+t*24)%124;
  const py=(Math.sin(i*81.7)*.057+.018)*d+Math.cos(t*3-d*.18)*.85;
  c.fillRect(d,py,1.2+2.6*Math.sin(i)**2,1);
 }
 c.rotate(.037*Math.sin(t*3.0+.9));
 c.fillStyle='#141e23';c.beginPath();c.moveTo(-22,-6);c.lineTo(17,-3);c.lineTo(15,1);c.lineTo(-12,0);c.fill();
 c.fillStyle='#ff6e27';c.beginPath();c.moveTo(-22,-6);c.lineTo(14,-5);c.lineTo(14,-3);c.lineTo(-17,-4);c.fill();
 c.fillStyle='#272b30';c.fillRect(14,-6,4,6);c.fillRect(-6,-8,6,3);c.fillRect(3,-10,2,6);
 c.fillStyle='#ffb665';c.fillRect(2,-9,2,4);c.fillRect(-7,-9,6,1);
 c.fillStyle='#fff3d5';c.fillRect(4,-11,1.8,1.6);
 c.fillStyle='#f8ffffbd';
 for(let i=0;i<36;i++){
  const age=(t*1.5+i*.0721)%1;
  c.fillRect(-16+age*22+Math.sin(i)*3,-age*(1-age)*(6+Math.sin(i*3)*7),1.6,1);
 }
 c.restore();
}
function atmosphere(t){
 const c=mist;c.clearRect(0,0,W,H);
 // Gulls glide on staggered paths, banking and folding the outer wing.
 c.globalCompositeOperation='source-over';c.fillStyle='#101c25';
 for(let j=0;j<13;j++){
  const k=j%7,phase=t+j*9.72,far=j>6;
  const x=((t*(far?25:35)+k*36+(far?430:1330))%2300)-190;
  const y=(far?249:340)+29*Math.sin(x*.007)+16*Math.sin(j*2)+6*Math.cos(phase*.72);
  const flap=Math.sin(phase*5.4)*Math.max(0,Math.sin(phase*.92))*.65-.18;
  c.save();c.translate(x,y);c.rotate(.18*Math.sin(phase*.9));
  let size=(far?5:8)+2*Math.sin(j);c.scale(size,size);c.globalAlpha=far?.58:.78;
  for(const side of [-1,1]){
   c.scale(-1,1);c.beginPath();c.moveTo(0,0);
   c.quadraticCurveTo(.48,flap-.28,1,flap*1.24+.02);
   c.quadraticCurveTo(.54,flap-.14,0,.14);c.fill();
  }
  c.restore();
 }
 launch(t);
 c.globalCompositeOperation='screen';
 for(const [x,y,phase,rate,warm] of glints){
  const sz=(Math.sin(t*rate+phase)-.9)*10;if(sz<=0)continue;
  c.globalAlpha=sz*.58;c.fillStyle=warm?'#ffcd81':'#c1f4ff';
  c.beginPath();c.ellipse(x+Math.cos(phase+t)*3,y,2+sz*4,sz*1.5,-.15,0,Math.PI*2);c.fill();
 }
 for(const [a,b,z,s] of spray){
  const age=(a+t*(.49+s*.5))%1;
  c.globalAlpha=.53*Math.sin(Math.PI*age);c.fillStyle='#ffefe0';
  c.beginPath();c.arc(1326-28*b+48*z-64*age,554-(100+s*65)*age*(1-age)+10*b,1.35*z+.28,0,Math.PI*2);c.fill();
 }
 // Moving traffic along the bridge deck and intermittent navigation lights.
 for(let i=0;i<12;i++){
  const u=(i*.137+t*.044)%1,x=70+u*408;
  flare(x,436+u*31,3,i%2?'#ff6e32':'#ffca68',.88)
 }
 for(const [x,y] of [[645,319],[216,371],[165,317],[1444,392]])flare(x,y,5,'#ff2c18',Math.max(0,Math.cos(t*3+x))**10);
 flare(1398,471,19,'#ff8916',.3+.67*Math.max(0,Math.cos(t*5))**6);
 const sweep=Math.sin(t*.91),beam=Math.max(0,Math.cos(t*.91));
 c.save();c.translate(1792,347);c.scale(sweep,1);
 const glow=c.createLinearGradient(0,0,370,0);glow.addColorStop(0,'#ffdb87');glow.addColorStop(1,'#ffe9b300');
 c.fillStyle=glow;c.globalAlpha=.32*beam;c.beginPath();c.moveTo(0,-3);c.lineTo(370,-37);c.lineTo(370,7);c.lineTo(0,3);c.fill();c.restore();
 flare(1792,347,21+38*beam,'#ffb62b',.27+.7*beam**16);c.globalAlpha=1;
}
let mouseX=0,mouseY=0,driftX=0,driftY=0;
$('overview').addEventListener('pointermove',e=>{
 if(e.pointerType==='mouse'){mouseX=e.clientX/w-.5;mouseY=e.clientY/h-.5}
});
$('overview').addEventListener('pointerleave',()=>{mouseX=mouseY=0});
function coastFrame(now){
 const dt=Math.min(.1,(now-previous)*.001),t=now*.001;previous=now;
 if(dirty){
  dirty=false;
  for(const key of ['sx','sy','x','y']){
   const gap=goal[key]-camera[key];
   if(reduced.matches||Math.abs(gap)<(key.length===2?.00002:.05))camera[key]=goal[key];
   else{camera[key]+=gap*(1-Math.exp(-dt*(contacts.size?28:6)));dirty=true}
  }
  project();
 }
 if(reduced.matches)return;
 if(!exploring){
  driftX+=(mouseX-driftX)*.08;driftY+=(mouseY-driftY)*.08;
  if(!dirty){
   const dx=cl(camera.x-13*driftX+2*Math.sin(t*.35),w-W*camera.sx,0);
   const dy=cl(camera.y-6*driftY+1.5*Math.cos(t*.42),h-H*camera.sy,0);
   scene.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+camera.sx+','+camera.sy+')';
   lock.style.transform='translate(-50%,-50%) translate('+(dx-camera.x)+'px,'+(dy-camera.y)+'px)';
  }
  $('aircraft').style.transform='translate(-50%,-50%) translate3d('+(1.7*driftX+.44*Math.sin(t*.76))+'vw,'+(1.9*driftY+.7*Math.sin(t*1.42))+'vh,0) rotate('+(.78*Math.sin(.88*t)+driftX)+'deg)';
 }
 if(renderSea){renderSea(t);if($('water').hidden)$('water').hidden=false}
 atmosphere(t);
}
reduced.addEventListener('change',()=>{
 if(reduced.matches){mist.clearRect(0,0,W,H);$('water').hidden=true;$('aircraft').style.transform='';lock.style.transform='';project()}
});


// Local stereo surf. No audio is loaded or played until the user opts in.
let soundCtx,master,soundEnabled=false;
function setupSound(){
 const AC=window.AudioContext||window.webkitAudioContext;
 soundCtx=new AC();master=soundCtx.createGain();master.gain.value=0;master.connect(soundCtx.destination);
 for(let n=0;n<3;n++){
 const sr=soundCtx.sampleRate,buf=soundCtx.createBuffer(2,sr*7,sr);
 for(let k=0;k<2;k++){let p=buf.getChannelData(k);for(let i=0;i<p.length;i++)p[i]=2*R()-1}
 const src=soundCtx.createBufferSource(),f=soundCtx.createBiquadFilter(),vol=soundCtx.createGain(),wave=soundCtx.createOscillator(),depth=soundCtx.createGain();
 src.buffer=buf;src.loop=true;f.type=n===0?'lowpass':'bandpass';f.frequency.value=[290,920,3700][n];f.Q.value=[.6,.68,.85][n];
 vol.gain.value=[.45,.14,.035][n];wave.frequency.value=[.106,.163,.177][n];depth.gain.value=vol.gain.value*.74;
 wave.connect(depth);depth.connect(vol.gain);src.connect(f);f.connect(vol);vol.connect(master);wave.start();src.start()
 }
}
function mixAudio(){if(master)master.gain.setTargetAtTime(soundEnabled&&!film.open&&!document.hidden?(lab?.16:.35):0,soundCtx.currentTime,.17)}
$('audio').onclick=async()=>{
 try{if(!soundCtx)setupSound();await soundCtx.resume();soundEnabled=!soundEnabled;mixAudio();
 $('audio').innerHTML=icon(soundEnabled?'soundOn':'soundOff')+'<span>Sound '+(soundEnabled?'on':'off')+'</span>';
 $('audio').setAttribute('aria-pressed',soundEnabled)}
 catch{$('audio').innerHTML='Sound unavailable';$('audio').disabled=true}
}
if(!document.fullscreenEnabled){$('full').hidden=true;document.querySelector('.utility i').hidden=true}
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{$('full').title='Fullscreen unavailable in this view'}};
document.addEventListener('fullscreenchange',()=>{
 const active=!!document.fullscreenElement,b=$('full');b.innerHTML=icon(active?'shrink':'expand');b.title=active?'Exit fullscreen':'Enter fullscreen';b.setAttribute('aria-label',b.title)
});
const chapters=[
 ['A wide view of the search area.','The drone captures a stretch of open water. A swimmer occupies only a small part of the frame, so every detail in that patch matters.','Drone camera','UAV 01','Altitude 32.0 m','Capturing','drone','Aerial sample · 16:9'],
 ['Locate the swimmers.','These boxes illustrate possible detections. In the Lab, a YOLOv8n model finds swimmer candidates before encoding.','Onboard detection','Sender','Illustration','3 regions','focus','Deep scan · two scales'],
 ['Spend bits where they matter.','ROI-v3 preserves detail around likely swimmers and reduces it across the water. ABR spreads the budget across the entire frame. Switch views to see which areas get the most data.','Bit allocation','ROI-v3','Region priority','3 regions'],
 ['Send the frame to the vessel.','The drone sends the frame in chunks. Change the simulated link to see how bandwidth, delay and packet loss affect the crossing.','Radio link','Simulation','4 Mbps · 300 ms','12% loss'],
 ['Piece the image back together.','Dark tiles illustrate data loss. In the live codec a missing chunk causes the entire incomplete frame to be discarded.','Ground station','Receiver','Rebuilding','64 chunks'],
 ['Check the swimmers again.','These example boxes illustrate verification. In the Lab, YOLOv8s scans the reconstructed image independently of the drone.','Verification','Receiver','Illustration','3 / 3']
];
const presets=[['Clear',12,40,2,1],['Constrained',4,300,12,8],['Severe',1,700,35,22]];
const lostOrder=[7,16,50,39,45,10,1,62,27,42,22,11,56,61,37,13,33,35,32,6,57,4];
const people=[[470,265,138,116],[835,374,143,112],[603,526,156,115]];
const centers=[[.359,.368],[.656,.516],[.469,.72]];
const fx=$('fx'),cx=fx.getContext('2d',{alpha:false}),thumb=mk(112,63),pixels=thumb.getContext('2d');
const stages=$('stageNav');
stages.innerHTML=STG.map((n,i)=>'<button class="stage" aria-label="'+n+'"><i></i><span data-num="'+pad(i+1)+'">'+n+'</span></button>').join('');
function linkLabels(){
 const p=presets[lossMode];
 $('frameNote').textContent=p[1]+' Mbps · '+p[2]+' ms';$('readout').textContent=p[3]+'% loss';
 all('[data-link]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.link===lossMode));
}
function showChapter(i){
 if(i===stageIndex)return;
 stageIndex=i;pausedAt=0;started=performance.now();playAt=started;repeat=0;localClock=0;
 const data=chapters[i];$('pinned').dataset.stage=i;
 $('stepNum').textContent=pad(i+1)+' / 06  ·  '+STG[i];
 ['stepTitle','stepText','cameraTitle','cameraId','frameNote','readout'].forEach((id,j)=>$(id).textContent=data[j]);
 $('fx').setAttribute('aria-label',data[0]+' '+data[1]);
 const area=$('context');
 if(i<2) area.innerHTML='<span class="meta">'+icon(data[6])+data[7]+'</span>';
 if(i===2){
 area.innerHTML='<button class="btn" id="zones">Priority view</button><button class="btn" id="mapView">3D heatmap</button>';
 function setMap(v){heat=v;$('mapView').setAttribute('aria-pressed',v);$('zones').setAttribute('aria-pressed',!v);$('frameNote').textContent=v?'Peak = more detail':'Region priority';drawCamera(localClock)}
 $('zones').onclick=()=>setMap(false);$('mapView').onclick=()=>setMap(true);setMap(heat)
 }
 if(i===3){
 area.innerHTML=presets.map((p,k)=>'<button class="btn" data-link="'+k+'">'+p[0]+'</button>').join('');
 all('[data-link]').forEach(b=>b.onclick=()=>{lossMode=+b.dataset.link;linkLabels()});linkLabels()
 }
 if(i===4){area.innerHTML='<button class="btn" id="replay">'+icon('play')+'Replay frame</button>';
 $('replay').onclick=()=>{started=playAt=performance.now();repeat++;localClock=0}}
 if(i===5){area.innerHTML='<a href="#lab" class="btn primary">'+icon('labicon')+'Open the Lab</a>';area.firstChild.onclick=e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();change('#lab')}}}
 all('.stage').forEach((b,k)=>{b.classList.toggle('past',k<i);if(i===k)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');b.firstChild.style.width=k===i&&!playing?'100%':'0%'});
 $('nextBtn').disabled=i===5;
 if(!reduced.matches)document.querySelector('.narrative').animate([{opacity:.3,transform:'translateY(9px)'},{opacity:1,transform:'none'}],{duration:400,easing:'ease-out'});
 drawCamera(0);
}

// Perspective projection of a raised ROI surface.
function mesh(t){
 const c=cx,w=48,h=28,f=.11*Math.sin(.52*t),cs=Math.cos(f),sn=Math.sin(f);
 c.fillStyle='#03151f';c.fillRect(0,0,1280,720);
 let prev=[];
 for(let j=0;j<=h;j++){
 const row=[];
 for(let i=0;i<=w;i++){
 const u=i/w,v=j/h,px=(u-.5)*1010,pz=(v-.5)*710;
 const height=Math.max(...centers.map(([x,y])=>Math.exp(-(((x-u)*13)**2+((y-v)*8)**2))));
 const depth=pz*cs-px*sn,zoom=1400/(1480-depth*.7);
 row.push([640+zoom*(px*cs+pz*sn),362+zoom*(depth*.7-height*183),height]);
 if(i&&j){
 const poly=[prev[i-1],prev[i],row[i],row[i-1]];
 let a=poly.reduce((n,q)=>n+q[2],0)*.25;
 c.beginPath();for(let q of poly)c.lineTo(q[0],q[1]);c.closePath();
 c.fillStyle='hsl('+(197-175*a)+' 86% '+(13+50*a)+'%)';c.fill();
 c.lineWidth=1;c.strokeStyle='rgba(103,229,245,'+(.27+a*.46)+')';c.stroke()
 }
 }
 prev=row
 }
}
function boxAt(p,color,label){
 const [x,y,w,h]=p,l=x-w/2,r=x+w/2,u=y-h/2,d=y+h/2,c=cx;
 c.save();c.strokeStyle=color;c.lineWidth=2;c.globalAlpha=.55;c.strokeRect(l,u,w,h);c.globalAlpha=1;c.lineWidth=5;
 for(let [a,b,f,g] of [[l,u,1,1],[r,u,-1,1],[r,d,-1,-1],[l,d,1,-1]]){
 c.beginPath();c.moveTo(a+f*22,b);c.lineTo(a,b);c.lineTo(a,b+g*22);c.stroke()
 }
 c.font='25px DM,monospace';c.fillStyle=color;c.fillRect(l-2,u-41,c.measureText(label).width+22,36);c.fillStyle='#04202a';c.fillText(label,l+9,u-15);c.restore()
}
function transmission(t){
 const c=cx,p=presets[lossMode],point=a=>[259+a*772,237+a*206-465*a*(1-a)];
 if(!radio.naturalWidth)return;
 c.drawImage(radio,0,0,1280,720);
 c.fillStyle=['#00000009','#00121d24','#07182764'][lossMode];c.fillRect(0,0,1280,720);
 c.save();c.beginPath();for(let i=0;i<=100;i++)c.lineTo(...point(i*.01));c.setLineDash([12,10]);c.lineWidth=2;c.strokeStyle='#83f8ff9c';c.stroke();c.setLineDash([]);
 for(let [x,y] of [point(0),point(1)]){
 for(let j=0;j<3;j++){
 const a=(t*.6+j/3)%1;c.beginPath();c.arc(x,y,18+a*80,0,Math.PI*2);c.lineWidth=3;c.strokeStyle='rgba(90,245,255,'+(1-a)*.9+')';c.stroke()
 }}
 const count=4+Math.round(p[1]*1.4),time=t/(1.15+p[2]*.0036);
 for(let i=0;i<count;i++){
 const a=time+i/count,z=a%1,seed=(((i+Math.floor(a)*count)*71+7)%100);
 const fail=seed<p[3],where=.25+(seed%15)*.03;
 if(fail&&z>where+.13)continue;
 let [x,y]=point(Math.min(z,fail?where:1));c.shadowBlur=18;
 if(fail&&z>=where){
 c.shadowColor=c.fillStyle='#ff8251';const d=(z-where)*300;
 for(let j=0;j<7;j++){c.fillRect(x+Math.cos(j*5)*d,y+Math.sin(j*5)*d,7-d*.15,7-d*.15)}
 }else{c.shadowColor='#3ff0ff';c.fillStyle='#93fbff';c.beginPath();c.arc(x,y,7,0,Math.PI*2);c.fill()}
 }
 c.restore()
}
function drawCamera(t){
 if(!aerial.naturalWidth||stageIndex===-1)return;
 const c=cx,i=stageIndex;
 if(reduced.matches&&!repeat)t=6;
 if(i===3){transmission(t);return}
 if(i===2&&heat){mesh(t);return}
 c.drawImage(aerial,0,0,1280,720);
 if(i===0||i===1){
 const y=(t*.25%1)*900;
 const g=c.createLinearGradient(0,y-160,0,y);
 g.addColorStop(0,'#31dcea00');g.addColorStop(1,'#59edfb4a');
 c.fillStyle=g;c.fillRect(0,y-160,1280,160);c.fillStyle='#70f7ff';c.fillRect(0,y,1280,2);
 if(!i){
 c.strokeStyle='#e4feff8a';c.lineWidth=2;c.beginPath();c.moveTo(619,360);c.lineTo(661,360);c.moveTo(640,339);c.lineTo(640,381);c.stroke();
 c.strokeStyle='#e4feff2b';c.lineWidth=1;
 for(let j=1;j<3;j++){c.beginPath();c.moveTo(j*1280/3,0);c.lineTo(j*1280/3,720);c.moveTo(0,240*j);c.lineTo(1280,240*j);c.stroke()}
 }else{
 let count=0;
 people.forEach((q,k)=>{if(t>q[1]/225){boxAt(q,'#63eaff','ROI 0'+(k+1));count++}});
 $('readout').textContent=count+' / 3 regions'
 }}
 if(i===2||i>3){
 pixels.drawImage(aerial,0,0,112,63);c.imageSmoothingEnabled=false;c.drawImage(thumb,0,0,1280,720);c.imageSmoothingEnabled=true;
 for(let q of people){
 const [x,y,w,h]=q;c.save();c.beginPath();c.rect(x-w*.6,y-h*.63,w*1.2,h*1.26);c.clip();c.drawImage(aerial,0,0,1280,720);c.restore()
 }
 if(i===2){
 c.fillStyle='#0624355a';c.fillRect(0,0,1280,720);
 for(const [x,y,w,h] of people){
 c.save();c.beginPath();c.rect(x-w*.6,y-h*.63,w*1.2,h*1.26);c.clip();c.drawImage(aerial,0,0,1280,720);c.restore();
 c.lineWidth=4;c.strokeStyle='#68e7f9';c.strokeRect(x-w*.6,y-h*.63,w*1.2,h*1.26)
 }
 }else{
 const holes=lostOrder.slice(0,presets[lossMode][4]);let got=0;
 for(let j=0;j<64;j++){
 const lost=holes.includes(j),pending=i===4&&t<((j*37)%64)*.049+.12;
 if(pending||lost){
 const x=(j%8)*160,y=Math.floor(j/8)*90;c.fillStyle=pending?'#091f2b':'#020e17';c.fillRect(x,y,160,90);c.strokeStyle='#203f50';c.lineWidth=1;c.strokeRect(x,y,160,90);
 if(!pending){c.lineWidth=2;c.strokeStyle='#ff965ca8';c.beginPath();c.moveTo(x+72,y+37);c.lineTo(x+88,y+53);c.moveTo(x+88,y+37);c.lineTo(x+72,y+53);c.stroke()}
 }else got++
 }
 if(i===4){$('frameNote').textContent=t<3.28?'Rebuilding':holes.length+' lost';$('readout').textContent=got+' / 64 chunks'}
 else{
 let hits=0;
 people.forEach((q,k)=>{if(t<.32+k*.52)return;
 const lost=holes.includes(Math.floor(q[1]/90)*8+Math.floor(q[0]/160));if(!lost)hits++;
 boxAt(q,lost?'#ffae67':'#77f6cf',lost?'Gap':'Match')
 });
 $('readout').textContent=hits+' / 3'
 }
 }
 }
}
function setPlaying(yes){
 const now=performance.now();
 if(playing&&!yes)pausedAt=cl(now-playAt,0,chapterMs);
 if(yes){playAt=now-pausedAt;pausedAt=0}
 playing=yes;const b=$('playBtn');b.innerHTML=icon(yes?'pause':'play');b.title=yes?'Pause walkthrough':'Play walkthrough';b.setAttribute('aria-label',b.title);
 if(stageIndex>=0)stages.children[stageIndex].firstChild.style.width=yes?'0%':'100%'
}
function jump(i,smooth=false){
 const y=i<0?0:$('pipeline').offsetTop+i*($('pipeline').offsetHeight-$('pinned').offsetHeight)/5;
 const animated=smooth&&!reduced.matches;autoMove=performance.now()+(animated?1150:130);
 window.scrollTo({top:y,behavior:animated?'smooth':'instant'});
 if(i>=0){showChapter(i);pausedAt=0;playAt=started=performance.now()}
}
function route(){
 if(film.open)quitFilm();
 const hash=location.hash;lab=hash==='#lab';$('tour').hidden=lab;$('lab').hidden=!lab;setExploring(hash==='#bay');
 document.body.classList.toggle('lab',lab);setPlaying(false);mixAudio();
 if(lab){scrollTo(0,0);$('lab').style.setProperty('--backdrop','url("'+$('bridge').src+'")');loadInitial()}
 else if(hash==='#pipeline')jump(0);else jump(-1);
 trackScroll()
}
function pushHash(hash){if(location.hash===hash)return;try{history.pushState(null,'',hash)}catch{location.hash=hash}}
function change(hash){
 pushHash(hash);route();
}
function trackScroll(){
 const d=$('pipeline').offsetTop,sy=scrollY;
 const onStory=!lab&&sy>d*.55;
 document.body.classList.toggle('away',lab||sy>60);
 const active=lab?'nLab':onStory?'nStory':'nHome';
 for(const a of all('nav a')){if(active===a.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')}
 if(!lab&&sy>d*.1&&performance.now()>=autoMove){
 const gap=($('pipeline').offsetHeight-$('pinned').offsetHeight)/5;
 showChapter(cl(Math.round((sy-d)/gap),0,5))
 }
}
function manual(){autoMove=0;if(playing)setPlaying(false)}
function openStage(i,play=false){
 if(lab||exploring){change('#pipeline')}
 pushHash('#pipeline');
 setPlaying(false);jump(i,true);setPlaying(play)
}
for(const el of all('a[href^="#"]'))el.addEventListener('click',e=>{
 if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 e.preventDefault();const hash=el.getAttribute('href');
 if(exploring||hash==='#bay')change(hash);
 else if(hash==='#pipeline'&&!lab)openStage(0);
 else if(hash==='#overview'&&!lab){pushHash(hash);manual();jump(-1,true)}
 else change(hash)
});
$('watch').onclick=()=>openStage(0,true);$('lock').onclick=()=>openStage(1);
$('playBtn').onclick=()=>{if(!playing&&stageIndex===5)jump(0);setPlaying(!playing)};
$('back').onclick=()=>{manual();jump(stageIndex-1,stageIndex===0)};
$('nextBtn').onclick=()=>{manual();jump(Math.min(5,stageIndex+1))};
all('.stage').forEach((el,i)=>el.onclick=()=>{manual();jump(i)});
addEventListener('hashchange',route);addEventListener('scroll',trackScroll,{passive:true});
addEventListener('resize',trackScroll);addEventListener('wheel',manual,{passive:true});
addEventListener('touchmove',manual,{passive:true});
addEventListener('keydown',e=>{
 if(film.open||lab||exploring||e.altKey||e.metaKey||e.ctrlKey)return;
 if(['ArrowDown','ArrowUp','PageUp','PageDown','Home','End',' '].includes(e.key))manual();
 if(scrollY>=$('pipeline').offsetTop*.9&&['ArrowLeft','ArrowRight'].includes(e.key)){
 manual();jump(cl(stageIndex+(e.key==='ArrowLeft'?-1:1),-1,5))
 }
});
document.addEventListener('visibilitychange',()=>{mixAudio();if(document.hidden)setPlaying(false)});
function tick(now){
 requestAnimationFrame(tick);
 if(film.open){tickFilm(now);return}
 if(lab||document.hidden||now-lastFrame<1000/30)return;
 lastFrame=now;
 const h=$('pipeline').offsetTop;
 if(autoMove&&now>autoMove){autoMove=0;trackScroll()}
 if(exploring||scrollY<h)coastFrame(now);
 if(exploring)return;
 if(scrollY>h*.12){
 if(stageIndex<0)showChapter(0);
 if(playing){
 const pct=Math.min(1,(now-playAt)/chapterMs);
 stages.children[stageIndex].firstChild.style.width=pct*100+'%';
 if(pct===1){if(stageIndex===5)setPlaying(false);else jump(stageIndex+1)}
 }
 localClock=(now-started)/1000;
 if(stageIndex<2||stageIndex===3||(stageIndex===2&&heat&&!reduced.matches)||localClock<4||!$('fx').dataset.loaded){
 drawCamera(localClock);if(aerial.naturalWidth)$('fx').dataset.loaded='1'
 }
 }
}
