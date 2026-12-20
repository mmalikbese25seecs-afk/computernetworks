// Publish the static export, pairing and the bounded loopback experiment.
import {mkdirSync,cpSync,writeFileSync,readFileSync,existsSync,mkdtempSync} from 'node:fs'
const linked='../.release/sealink-maritime-live'
mkdirSync('../.release',{recursive:true})
// A fresh candidate avoids uploading old Next.js bundles from earlier builds.
const dir=process.argv.includes('--candidate')?mkdtempSync('../.release/candidate-'):linked
if(dir!==linked && existsSync(linked+'/.vercel/project.json')){
  mkdirSync(dir+'/.vercel')
  cpSync(linked+'/.vercel/project.json',dir+'/.vercel/project.json')
}
console.log(dir)
mkdirSync(dir,{recursive:true})
cpSync('out',dir+'/public',{recursive:true})
for(const name of ['signal.js','udp-demo.py']) cpSync('api/'+name,dir+'/api/'+name)
for(const name of ['udp_lab.py','udp_demo.py']) cpSync('../src/'+name,dir+'/src/'+name)
cpSync('../results/transport/sample.frame',dir+'/results/transport/sample.frame')
const config=JSON.parse(readFileSync('vercel.json','utf8'))
writeFileSync(dir+'/vercel.json',JSON.stringify({...config,framework:null,outputDirectory:'public',
  functions:{'api/udp-demo.py':{excludeFiles:'public/**',maxDuration:20}}}))
writeFileSync(dir+'/package.json',JSON.stringify({name:'sealink-maritime-live',private:true,type:'module',dependencies:{'@vercel/functions':'latest'}}))
