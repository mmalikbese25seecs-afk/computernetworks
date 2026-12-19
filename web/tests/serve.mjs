import http from 'node:http'
import signal from '../api/signal.js'
import {createReadStream,existsSync} from 'node:fs'
import path from 'node:path'
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.csv':'text/csv','.woff2':'font/woff2','.ttf':'font/ttf','.webp':'image/webp'}
export function server(directory='out') {
  return http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost')
    if(url.pathname==='/api/signal'){
      let data=''
      req.on('data',b=>data+=b)
      req.on('end',()=>{
        req.body=JSON.parse(data)
        res.status=n=>{res.statusCode=n;return res}
        res.json=v=>res.end(JSON.stringify(v))
        signal(req,res)
      })
      return
    }
    const file=path.resolve(directory,'.'+decodeURIComponent(url.pathname)+(url.pathname.endsWith('/')?'index.html':''))
    if(!file.startsWith(path.resolve(directory)+path.sep)||!existsSync(file)){res.writeHead(404);res.end();return}
    res.writeHead(200,{'Content-Type':path.extname(file)==='.mp4'?'video/mp4':types[path.extname(file)]||'application/octet-stream',
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'})
    createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  })
}
if(process.argv.includes('--start')) server().listen(4411,'127.0.0.1')
