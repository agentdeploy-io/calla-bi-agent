import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const [ui,edge,metadata,dir]=process.argv.slice(2).map(p=>resolve(p))
mkdirSync(dir,{recursive:true})
const assets={}
for(const path of ['index.html',...readdirSync(join(ui,'assets')).map(f=>'assets/'+f)]){
 const type=({'js':'text/javascript','css':'text/css','html':'text/html'})[path.split('.').pop()]
 if(!type)throw Error('Unsupported asset: '+path)
 assets['/'+path]={type:type+'; charset=utf-8',body:readFileSync(join(ui,path),'utf8')}
}
if(!assets['/index.html'].body.includes('runtime-config.js'))throw Error('Missing original runtime config')
assets['/runtime-config.js']={type:'text/javascript',body:'window.__CALLA_CONFIG__={AUTH_MODE:"purchase",BRAIN_URL:"/brain",DEPLOYMENT_API_URL:""};'}
writeFileSync(join(dir,'assets.mjs'),'export default '+JSON.stringify(assets))
copyFileSync(edge,join(dir,'edge.mjs'))
copyFileSync(metadata,join(dir,'metadata.mjs'))
copyFileSync(join(here,'application.mjs'),join(dir,'application.mjs'))
