// YOLOv8 inference, always on the user's device.
importScripts('/runtime/ort.wasm.min.js')
ort.env.wasm.wasmPaths = self.location.origin + '/runtime/'
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
const sessions = {}
const side = 640
const ctx = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })

function overlap(a,b) {
  const w = Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))
  const h = Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
  return w*h / (a.w*a.h + b.w*b.h - w*h)
}

async function findSwimmers(model, image, threshold, size=side) {
  // Fit the image into a square without stretching it.
  const scale = size / Math.max(image.width,image.height)
  const left = (side-image.width*scale)/2, top = (side-image.height*scale)/2
  ctx.fillStyle = 'rgb(114,114,114)'
  ctx.fillRect(0,0,side,side)
  ctx.drawImage(image,left,top,image.width*scale,image.height*scale)
  const rgba = ctx.getImageData(0,0,side,side).data
  const pixels = side*side
  // Canvas stores RGBA per pixel. The detector needs all the red values, then green, then blue.
  const rgb = new Float32Array(pixels*3)
  for (let i=0; i<pixels; i++) {
    rgb[i] = rgba[4*i]/255
    rgb[pixels+i] = rgba[4*i+1]/255
    rgb[2*pixels+i] = rgba[4*i+2]/255
  }
  const input = new ort.Tensor('float32',rgb,[1,3,side,side])
  const result = await model.run({ images:input })
  const output = result[model.outputNames[0]]
  const n = output.dims[2], values = output.data
  const candidates = []
  // The first four rows give box coordinates. Class zero is swimmer.
  for (let i=0;i<n;i++) {
    const score = values[4*n+i]
    if (score < threshold || score < Math.max(values[5*n+i],values[6*n+i],values[7*n+i],values[8*n+i])) continue
    const w = values[2*n+i]/scale, h = values[3*n+i]/scale
    // Undo the square padding and scale before drawing boxes on the original photo.
    const x = (values[i]-left)/scale-w/2, y = (values[n+i]-top)/scale-h/2
    const x1 = Math.max(0,x), y1 = Math.max(0,y)
    const x2 = Math.min(image.width,x+w), y2 = Math.min(image.height,y+h)
    if (x2>x1 && y2>y1) candidates.push({x:x1,y:y1,w:x2-x1,h:y2-y1,score})
  }
  // Suppress duplicate predictions of the same swimmer.
  const boxes = []
  for (const box of candidates.sort((a,b)=>b.score-a.score)) {
    if (!boxes.some(other=>overlap(box,other)>.5)) boxes.push(box)
    if (boxes.length === 300) break
  }
  return boxes
}

// Count the inference runtime as well as the two models. On a slow link
// reporting only the model bytes leaves a long wait at apparent completion.
async function download(role,url) {
  const response=await fetch(url)
  if(!response.ok) throw Error('Download failed')
  const reader=response.body.getReader()
  const chunks=[]
  let received=0, last=0
  while(true){
    const {done,value}=await reader.read()
    if(done) break
    chunks.push(value)
    received+=value.length
    if(received-last>250000){
      self.postMessage({role,received})
      last=received
    }
  }
  self.postMessage({role,received})
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

// Both sessions share one WebAssembly runtime. A failed network request
// clears the promise so the user can retry without refreshing the page.
let runtime

// Some browsers evict large HTTP responses between the Lab and Mission
// control. Cache only validated public model bytes for up to a day. Storage
// can be unavailable in private sessions, so it must never block inference.
async function readModel(role) {
  const url='/models/'+role+'.onnx?v=2'
  let cache
  try {
    cache=await caches.open('sealink-models')
    const entry=await cache.match(url)
    if(entry && Date.now()-Number(entry.headers.get('x-saved-at'))<86400000){
      const bytes=new Uint8Array(await entry.arrayBuffer())
      self.postMessage({role,received:bytes.byteLength})
      return {bytes,url,cache,cached:true}
    }
  } catch { /* Fall back to a normal download. */ }
  return {bytes:await download(role,url),url,cache,cached:false}
}

async function loadModel(role) {
  runtime ??= download('runtime','/runtime/ort-wasm-simd-threaded.wasm')
    .then(bytes=>{ort.env.wasm.wasmBinary=bytes})
    .catch(error=>{runtime=undefined;throw error})
  const [{bytes,url,cache,cached}]=await Promise.all([readModel(role),runtime])
  try {
    const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
    if(cache && !cached){
      const entry=new Response(bytes,{headers:{'x-saved-at':String(Date.now())}})
      void cache.put(url,entry).catch(()=>{})
    }
    return session
  } catch(error) {
    if(cached) await cache.delete(url).catch(()=>{})
    throw error
  }
}

self.onmessage = async ({data:{id,role,image,deep}}) => {
  try {
    sessions[role] ??= loadModel(role)
      .catch(error => { delete sessions[role]; throw error })
    const model = await sessions[role]
    const threshold = role==='scout' ? .10 : .25
    let boxes = image ? await findSwimmers(model,image,threshold) : []
    // A second view at a different scale can reveal swimmers in closer drone shots.
    if (image && deep) {
      const extra = await findSwimmers(model,image,threshold,288)
      // Each view has already passed NMS. Only apply the stricter overlap
      // rule across views, with highest confidence winning regardless of order.
      const primary = new Set(boxes)
      const ranked = boxes.concat(extra).sort((a,b)=>b.score-a.score)
      boxes = []
      for (const b of ranked) {
        if (!boxes.some(a=>primary.has(a)!==primary.has(b) && overlap(a,b)>.25)) boxes.push(b)
        if (boxes.length===300) break
      }
    }
    self.postMessage({id,boxes})
  } catch (err) {
    self.postMessage({id,error:role+' model failed. '+String(err).slice(0,180)})
  } finally { image?.close() }
}
