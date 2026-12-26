export type Box = { x: number, y: number, w: number, h: number, score: number }
export type Role = 'scout' | 'receiver'

// One worker keeps both models in memory without blocking the interface.
let worker: Worker | undefined
let sequence = 0
// Two models share the worker. Each reply carries the number of the job that asked for it.
const pending = new Map<number, {resolve:(boxes:Box[])=>void, reject:(e:Error)=>void}>()

function request(role:Role, image?: ImageBitmap, deep=false) {
  if (!worker) {
    worker = new Worker('/detect.js')
    worker.onmessage = ({data}) => {
      if (data.received) {
        window.dispatchEvent(new CustomEvent('model-progress',{detail:data}))
        return
      }
      const job = pending.get(data.id)
      pending.delete(data.id)
      if (data.error) job?.reject(Error(data.error))
      else job?.resolve(data.boxes)
    }
    worker.onerror = () => {
      pending.forEach(job=>job.reject(Error('Could not start the detector. Reload in a recent browser.')))
      pending.clear()
      worker?.terminate()
      worker=undefined
    }
  }
  const id = ++sequence
  return new Promise<Box[]>((resolve,reject)=>{
    pending.set(id,{resolve,reject})
    // Pass the bitmap to the worker without making a second copy of all its pixels.
    worker!.postMessage({id,role,image,deep},image?[image]:[])
  })
}

export const preload = (role:Role) => request(role)
export async function detect(role:Role, frame:HTMLCanvasElement, deep=false) {
  return request(role, await createImageBitmap(frame),deep)
}
