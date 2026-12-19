// Publish only the static export and the minimal pairing function.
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
cpSync('api',dir+'/api',{recursive:true})
const config=JSON.parse(readFileSync('vercel.json','utf8'))
writeFileSync(dir+'/vercel.json',JSON.stringify({...config,framework:null,outputDirectory:'public'}))
writeFileSync(dir+'/package.json',JSON.stringify({name:'sealink-maritime-live',private:true,type:'module',dependencies:{'@vercel/functions':'latest'}}))
