// Private service binding. No routes, workers.dev or public preview URLs.
// AgentDeploy's existing purchase gate owns browser authentication.
import edge from './edge.mjs'
export {CallaApprovalWorkflow, CallaEdgeAgent, CallaEventHub, CallaOrchestrator, CallaVoiceAgent} from './edge.mjs'
import assets from './assets.mjs'
import {CALLA_DEV_AGENTS as descriptions} from './metadata.mjs'

const deny = (status=403) => new Response(null,{status})
const json = value => Response.json(value,{headers:{'Cache-Control':'no-store'}})
function staticFile(path, method) {
  const {type,body} = assets[path]
  return new Response(method==='HEAD'?null:body,{headers:{
    'Content-Type':type, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store',
    'Content-Security-Policy':"frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  }})
}
async function brain(req,url,env) {
  const path=url.pathname.slice('/brain'.length)
  if(!path.startsWith('/') || path.startsWith('//') || path.startsWith('/auth'))return deny()
  const target=new URL(env.BRAIN_URL)
  target.pathname=path
  target.search=url.search
  const headers=new Headers({Authorization:'Bearer '+env.BRAIN_SERVICE_TOKEN})
  for(const name of ['Content-Type','Accept','Last-Event-ID'])if(req.headers.has(name))headers.set(name,req.headers.get(name))
  const r=await fetch(target,{method:req.method,headers,body:req.body,redirect:'manual'})
  if(r.status>=300 && r.status<400)return deny(502)
  const out=new Headers({'Cache-Control':'no-store'})
  for(const name of ['Content-Type','Content-Disposition'])if(r.headers.has(name))out.set(name,r.headers.get(name))
  return new Response(r.body,{status:r.status,headers:out})
}
async function engine(req,url,env) {
  const path=url.pathname.replace(/^\/d\/[a-zA-Z0-9_-]+(?=\/cmd\/)/,'')
  if(!path.startsWith('/cmd/'))return deny(404)
  // These reads do not need tenant SQLite or its long-lived loader context.
  if(req.method==='GET' && env.CORE_URL && ['/cmd/crawl-status','/cmd/scrapers'].includes(path)){
    const status=path==='/cmd/crawl-status'
    try {
      const r=await fetch(new URL(status?'/status':'/v1/scrapers',env.CORE_URL),{
        redirect:'manual',signal:AbortSignal.timeout(10000)
      })
      if(!r.ok)return status?json({available:false,error:'core '+r.status}):deny(r.status)
      const data=await r.json()
      return json(status?{...data,available:true}:data)
    } catch {return status?json({available:false,error:'Core unavailable'}):deny(502)}
  }
  url.pathname=path
  const headers=new Headers(req.headers)
  for(const name of ['cookie','authorization','x-calla-token'])headers.delete(name)
  let body=req.body
  if(req.method==='POST' && ['/cmd/data/row','/cmd/data/batch'].includes(path)){
    const value=await req.json().catch(()=>null)
    if(!value || typeof value!=='object')return deny(400)
    const {key,keys,...patch}=value
    body=JSON.stringify(value.patch!==undefined ? value : keys!==undefined ? {keys,patch} : {key,patch})
    headers.delete('content-length')
  }
  return env.ENGINE.fetch(new Request(url,{method:req.method,body,headers,redirect:'manual'}))
}
export default {async fetch(req,env,ctx){
  const u=new URL(req.url)
  const path=u.pathname
  if(path.startsWith('/__ad_callbacks/')){
    if(!env.CALLA_EDGE_TOKEN || req.headers.get('x-calla-token')!==env.CALLA_EDGE_TOKEN)return deny()
    u.pathname=path.slice('/__ad_callbacks'.length)
    if(!(req.method==='GET' && u.pathname==='/fleet') &&
       !(req.method==='POST' && (/^\/steps\/[\w-]+$/.test(u.pathname)||u.pathname==='/events/ingest')))return deny()
    return edge.fetch(new Request(u,req),env,ctx)
  }
  // Defense in depth against accidental publication of the companion.
  if(!env.APP_KEY || req.headers.get('X-AD-App-Key')!==env.APP_KEY)return deny()
  const headers=new Headers(req.headers)
  for(const name of ['X-AD-App-Key','Cookie','Authorization','X-Calla-Token'])headers.delete(name)
  req=new Request(req,{headers})
  const read=req.method==='GET'||req.method==='HEAD'
  if(read && path==='/runtime-config.js' && env.ENGINE_EVENTS==='disabled'){
    return new Response(assets[path].body+'window.__CALLA_CONFIG__.ENGINE_EVENTS=false;',{
      headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}
    })
  }
  if(read && path==='/favicon.ico')return deny(204)
  if(read && Object.hasOwn(assets,path))return staticFile(path,req.method)
  if(read && req.headers.get('Accept')?.includes('text/html') && req.headers.get('Upgrade')===null)
    return staticFile('/index.html',req.method)
  if(path==='/v1/deployments' && read){
    const registered=JSON.parse(env.AGENT_IDS)
    const agents=descriptions.filter(a=>registered.includes(a.id)).map(a=>({...a,port:0}))
    return json({agents})
  }
  if(path.startsWith('/agents/')){
    const registered=JSON.parse(env.AGENT_IDS)
    if(!descriptions.some(a=>a.wsPath===path && registered.includes(a.id)))return deny(404)
  }
  if(path.startsWith('/brain/'))return brain(req,u,env)
  if(path.startsWith('/d/'))return engine(req,u,env)
  if(path.startsWith('/v1/'))return deny(404)
  return edge.fetch(req,env,ctx)
}}
