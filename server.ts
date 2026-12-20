import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { verify } from './scripts/setup.ts'
import { search } from './lib/engine.ts'
import { initialPanel } from './lib/panel.ts'
import { Invalid } from './lib/config.ts'
import { loadEquipment } from './lib/equipment.ts'

verify()
const {catalog,images}=loadEquipment()
const catalogBody=Buffer.from(JSON.stringify(catalog))
const sets=catalog.sets.map(({id,rarities,bonuses})=>({id,rarities,bonuses}))
const host='127.0.0.1'
const port=Number(process.env.PORT || 4371)
const mime={html:'text/html',css:'text/css',mjs:'text/javascript',json:'application/json',svg:'image/svg+xml'}
const jobs=new Map<string, { run: (input: any, signal?: AbortSignal) => Promise<any>; active: number }>([
  ['/simulate',{run:search,active:0}],
  ['/panel',{run:initialPanel,active:0}]
])
const server=createServer(async (req,res)=>{
  function respond(status,body,type='application/json') {
    const image=type.startsWith('image/')
    res.writeHead(status,{'Content-Type':image?type:type+'; charset=utf-8',
      'Cache-Control':image?'private, max-age=86400':'no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
    res.end(Buffer.isBuffer(body)?body:JSON.stringify(body))
  }
  const authority=host+':'+port
  if(req.headers.host!==authority || (req.headers.origin && req.headers.origin!=='http://'+authority))
    return respond(403,{error:'仅允许从本机页面访问'})
  const path=req.url.split('?')[0]
  if(req.method==='GET') {
    const clip=path.match(/^\/recording-(team\.txt|calibrated\.txt|revised\.txt|frames\.tsv|equipment\.md|checks\.json|(?:reactions|clock|combat-log|element-log|pulse|unseal-comparison|unseal-tail)\.jpg)$/)
    if(clip){
      try{
        const data=await readFile(new URL('./examples/validation/recording/'+clip[1],import.meta.url))
        if(clip[1].endsWith('.jpg'))return respond(200,data,'image/jpeg')
        if(clip[1]==='checks.json')return respond(200,data)
        res.setHeader('Content-Disposition','attachment; filename="'+clip[1]+'"')
        return respond(200,data,'text/plain')
      }catch{return respond(404,{error:'未找到录像核验文件。'})}
    }
    if(path==='/video-policy.json'||path==='/video-ice-adaptive.txt'){
      try{
        const data=await readFile(new URL('./examples/validation/policy.json',import.meta.url))
        if(path==='/video-policy.json')return respond(200,data)
        const {adaptive}=JSON.parse(data.toString('utf8'))
        res.setHeader('Content-Disposition','attachment; filename="video-ice-adaptive.txt"')
        return respond(200,Buffer.from(adaptive.config),'text/plain')
      }catch{return respond(404,{error:'请运行 bun run validate:policy 生成动态轴对照。'})}
    }
    if(path==='/video-audit.json'){
      try{return respond(200,await readFile(new URL('./examples/validation/audit.json',import.meta.url)))}
      catch{return respond(404,{error:'请运行 bun run validate:hits 生成原片逐击核验。'})}
    }
    if(path==='/video-energy.json'){
      try{return respond(200,await readFile(new URL('./examples/validation/energy.json',import.meta.url)))}
      catch{return respond(404,{error:'请运行 bun run validate:energy 生成充能对照。'})}
    }
    if(path==='/video-results.json'){
      try{return respond(200,await readFile(new URL('./examples/validation/results.json',import.meta.url)))}
      catch{return respond(404,{error:'请运行 bun run validate:video 生成实机对照。'})}
    }
    const replay=path.match(/^\/video-(ice|danica|swirl)\.txt$/)
    if(replay){
      const {cases}=await import('./scripts/validation/'+replay[1]+'.ts')
      res.setHeader('Content-Disposition','attachment; filename="video-'+replay[1]+'.txt"')
      return respond(200,Buffer.from(cases[0].config),'text/plain')
    }
    if(path==='/catalog.json')return respond(200,catalogBody)
    if(path==='/sets.json')return respond(200,sets)
    if(images.has(path)){
      try{return respond(200,await readFile(images.get(path)),'image/png')}
      catch{return respond(404,{error:'图标不存在'})}
    }
    const file=path==='/'?'index.html':path.slice(1)
    if(/^[a-z0-9_-]+\.(html|css|mjs|json|svg)$/.test(file)) {
      try {
        const data=await readFile(new URL('./public/'+file,import.meta.url))
        return respond(200,data,mime[file.split('.')[1]])
      } catch { /* No static directory listing. */ }
    }
  }
  const job=jobs.get(path)
  if(req.method!=='POST' || !job) return respond(404,{error:'地址无效'})
  if(req.headers['content-type']?.split(';')[0]!=='application/json') return respond(415,{error:'请提交 JSON'})
  if(job.active>=2) return respond(429,{error:'计算繁忙，请稍后重试。'})
  job.active++
  const ctrl=new AbortController()
  res.on('close',()=>ctrl.abort())
  try {
    let body=''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body+=chunk
      if (body.length>48000) return respond(413,{error:'提交配置过大'})
    }
    const result=await job.run(JSON.parse(body),ctrl.signal)
    respond(200,result)
  } catch(e) {
    if(!ctrl.signal.aborted) respond(e instanceof Invalid || e instanceof SyntaxError?400:422,{error:e.message})
  } finally {
    job.active--
  }
})
server.listen(port,host,()=>console.log('提瓦特演算室 http://'+host+':'+port))
