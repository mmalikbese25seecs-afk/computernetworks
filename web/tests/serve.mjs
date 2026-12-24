import http from 'node:http'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'

// Opt-in local demonstration only. The packaged site never opens a public listener.
const script=fileURLToPath(new URL('../../src/udp_demo.py',import.meta.url))
const profiles=new Set(['clear','weak','random','burst','congested'])
let testing=false
function experiment(req,res,url){
  const origin='http://127.0.0.1:'+req.socket.localPort
  const profile=url.searchParams.get('profile')
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-sealink']!=='test'||
     !profiles.has(profile)||req.socket.remoteAddress!=='127.0.0.1')return res.writeHead(403).end()
  if(testing)return res.writeHead(409).end()
  testing=true
  const win=process.platform==='win32'
  // An explicit executable also works on Windows installs without the py launcher.
  const python=process.env.SEALINK_PYTHON || (win?'py':'python3')
  execFile(python,[...(win && python==='py'?['-3.12']:[]),'-B',script,profile],
    {timeout:12000,windowsHide:true},(error,stdout)=>{
      testing=false
      if(error)return res.writeHead(503).end()
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(stdout)
    })
}
import signal from '../api/signal.js'
import {createReadStream,existsSync} from 'node:fs'
import path from 'node:path'
const types={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.csv':'text/csv','.woff2':'font/woff2','.ttf':'font/ttf','.webp':'image/webp'}
export function server(directory='out') {
  return http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost')
    if(url.pathname==='/api/udp-demo')return experiment(req,res,url)
    if(url.pathname==='/api/signal'){
      let data=''
      req.on('data',b=>{if(data.length<16000)data+=b})
      req.on('end',()=>{
        try{req.body=JSON.parse(data)}catch{return res.writeHead(400).end()}
        res.status=n=>{res.statusCode=n;return res}
        res.json=v=>res.end(JSON.stringify(v))
        signal(req,res)
      })
      return
    }
    let pathname
    try{pathname=decodeURIComponent(url.pathname)}catch{return res.writeHead(400).end()}
    const file=path.resolve(directory,'.'+pathname+(url.pathname.endsWith('/')?'index.html':''))
    if(!file.startsWith(path.resolve(directory)+path.sep)||!existsSync(file)){res.writeHead(404);res.end();return}
    res.writeHead(200,{'Content-Type':path.extname(file)==='.mp4'?'video/mp4':types[path.extname(file)]||'application/octet-stream',
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'})
    createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  })
}
if(process.argv.includes('--start')){
  const site=server()
  site.on('error',err=>{console.error(err.message);process.exitCode=1})
  site.listen(4411,'127.0.0.1',()=>console.log('SeaLink ready at http://127.0.0.1:4411/   Press Ctrl+C to stop.'))
}
