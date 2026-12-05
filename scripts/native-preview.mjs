import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import '../demo/mlp-rules.js';
const {sortModes}=globalThis.ByteCartoRules;
const exec=promisify(execFile),here=path.dirname(fileURLToPath(import.meta.url)),root=path.join(here,'..');
const token=randomBytes(32).toString('hex');
const assets=new Map([['/','mlp.html'],['/mlp.html','mlp.html'],['/mlp.css','mlp.css'],['/mlp.js','mlp.js'],['/mlp-rules.js','mlp-rules.js'],['/guide.js','guide.js'],['/guide.css','guide.css'],['/p1.2.html','p1.2.html']]);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
const fixtureArg=process.argv.indexOf('--fixture');
const fixture=fixtureArg>=0&&process.argv[fixtureArg+1]?path.resolve(process.argv[fixtureArg+1]):null;
const noOpen=process.argv.includes('--no-open');
const platformScript=path.join(here,'native-platform.ps1');
const powershell=process.platform==='win32'?path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'):null;
let active=null, generation=0, places=new Map(), locationList=null, lastActivity=Date.now();
const dynamicByPath=new Map();
const pending=new Map();let seq=0, shutting=false;
const initialStatus=()=>({state:'idle',seen:0,directories:0,skipped:0,inaccessible:0,totals:{},partial:false});
const norm=s=>process.platform==='win32'?s.toLowerCase():s;
function eq(a,b){return norm(path.resolve(a))===norm(path.resolve(b))}
function within(base,p){const rel=path.relative(base,p);return rel!==''&&rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)}
async function platform(mode){
  if(!powershell)throw Error('Windows only');
  const {stdout}=await exec(powershell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-File',platformScript,mode],{encoding:'utf8',windowsHide:true,maxBuffer:256*1024,timeout:15_000});
  return JSON.parse(stdout.replace(/^\uFEFF/,'').trim());
}
const display=item=>({id:item.id,label:item.label,path:item.path,kind:item.kind,description:item.description||''});
function localRoot(p){return typeof p==='string'&&path.isAbsolute(p)&&p.length<=32760&&(process.platform!=='win32'||/^[A-Za-z]:[\\/]/.test(p))}
async function loadPlaces(){
  if(locationList)return locationList;
  const items=[];
  if(fixture){items.push({id:'fixture',path:fixture,label:'Тестовая папка',kind:'disk',description:'Синтетическая область проверки'})}
  else if(process.platform==='win32'){
    const rows=await platform('places');
    const names={
      UserProfile:['Папка пользователя','Все личные данные, включая AppData'],
      LocalApplicationData:['AppData · Local','Кэши, модели, данные приложений'],
      ApplicationData:['AppData · Roaming','Настройки и данные приложений'],
      UserTemp:['Временные файлы пользователя','Временные данные текущей учётной записи'],
      WindowsTemp:['Временные файлы Windows','Возможны ограничения доступа']
    };
    for(const row of rows||[]){
      if(!localRoot(row.path))continue;
      const name=names[row.id]||['Диск '+row.id.replace(/[\\/]+$/,''),'Проверить весь диск'];
      items.push({id:row.id,path:path.resolve(row.path),label:name[0],kind:row.kind==='disk'?'disk':'quick',description:name[1]});
    }
  }
  // Existing browse IDs stay valid; only initial places are refreshed at session start.
  for(const item of items)places.set(item.id,item);
  locationList=items.map(display);return locationList;
}
function registerFolder(abs){
  const k=norm(path.resolve(abs));if(dynamicByPath.has(k))return places.get(dynamicByPath.get(k));
  // Limit navigation registry to avoid unbounded session RAM.
  if(dynamicByPath.size>=10000)throw Error('Достигнут лимит выбора папок. Перезапусти локальный сеанс.');
  const item={id:'folder-'+randomBytes(12).toString('hex'),path:abs,label:path.basename(abs),kind:'folder'};
  dynamicByPath.set(k,item.id);places.set(item.id,item);return item;
}
async function browseFolder(id,offset=0){
  await loadPlaces();const item=places.get(id);if(!item)throw Error('Место не найдено.');
  if(!Number.isInteger(offset)||offset<0||offset>10000)throw Error('Некорректная страница папок.');
  const st=await fs.lstat(item.path);
  if(!st.isDirectory()||st.isSymbolicLink()||!eq(await fs.realpath(item.path),item.path))throw Error('Папка недоступна или является ссылкой.');
  const dir=await fs.opendir(item.path),rows=[];let visited=0,matched=0,more=false,capped=false;
  try{
    for await(const entry of dir){
      if(++visited>100000){capped=true;break}
      if(!entry.isDirectory()||entry.isSymbolicLink())continue;
      if(matched++<offset)continue;
      if(rows.length===100){more=true;break}
      const abs=path.join(item.path,entry.name);if(!within(item.path,abs))continue;
      rows.push(display(registerFolder(abs)));
    }
  }finally{try{await dir.close()}catch{}}
  return {location:display(item),folders:rows,more,nextOffset:offset+rows.length,capped};
}
async function scopeRoots(ids){
  if(!Array.isArray(ids)||ids.length===0||ids.length>64||ids.some(x=>typeof x!=='string'))throw Error('Выбери от 1 до 64 папок или дисков.');
  await loadPlaces();
  const items=ids.map(id=>{const p=places.get(id);if(!p||!localRoot(p.path))throw Error('Место не найдено.');return p});
  const sorted=[...new Map(items.map(p=>[norm(path.resolve(p.path)),p])).values()].sort((a,b)=>a.path.length-b.path.length);
  const roots=[];for(const p of sorted)if(!roots.some(r=>eq(r.path,p.path)||within(r.path,p.path)))roots.push(p);
  return roots;
}
function stopJob(){
  generation++;
  const previous=active;active=null;
  if(previous){for(const [id,p] of pending){if(p.job===previous.id){pending.delete(id);p.reject(Error('Проверка отменена'))}}void previous.worker.terminate().catch(()=>{})}
}
function startJob(items){
  stopJob();
  const id=++generation, roots=items.map(x=>path.resolve(x.path)), labels=items.map(display);
  const title=items.length===1?items[0].label:items.length+' места';
  const worker=new Worker(new URL('./native-worker.mjs',import.meta.url),{workerData:{roots}});
  const job={id,roots,worker,planFolders:new Map(),status:{...initialStatus(),state:'collecting',id,root:title,roots,locations:labels}};
  active=job;
  worker.on('message',m=>{
    if(active!==job)return;
    if(m.type==='progress'||m.type==='done'){const {type,...data}=m;job.status={...data,state:type==='done'?'ready':'collecting',id,root:title,roots,locations:labels}}
    else if(m.type==='failed'){job.status={...job.status,state:'error',message:m.message};void worker.terminate().catch(()=>{})}
    else if(m.type==='response'){const p=pending.get(m.request);if(p&&p.job===id){pending.delete(m.request);m.error?p.reject(Error('Неверный запрос')):p.resolve(m.value)}}
  });
  worker.on('error',()=>{if(active===job)job.status={...job.status,state:'error',message:'Сканер остановился. Выбери область ещё раз.'}});
  worker.on('exit',()=>{if(active===job&&job.status.state==='collecting')job.status={...job.status,state:'error',message:'Сбор файлов прерван.'}});
  return job.status;
}
async function ask(job,data){
  if(!job||job.status.state!=='ready'||job!==active)throw Error('Сначала дождись завершения сбора.');
  const request=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(request);reject(Error('Сканер не ответил'))},5000);timer.unref();
    pending.set(request,{job:job.id,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});
    job.worker.postMessage({...data,request});
  });
}
function getJob(id){if(!active||active.id!==id)throw Error('Этот снимок больше не актуален.');return active}
async function reveal(job,id){
  const row=await ask(job,{type:'lookup',id});
  if(!row)throw Error('Файл не найден в выбранном снимке.');
  const root=job.roots[row.rootIndex];if(!root)throw Error('Неизвестный источник файла.');
  const abs=path.resolve(root,row.path);
  if(!within(root,abs)||!eq(await fs.realpath(root),root))throw Error('Путь больше не принадлежит выбранной папке.');
  const file=await fs.lstat(abs);
  if(!file.isFile()||file.isSymbolicLink()||!eq(await fs.realpath(abs),abs)||active!==job)throw Error('Файл перемещён, недоступен или является ссылкой.');
  if(fixture)return {checked:true,opened:false}; // test verifies target resolution, no Explorer launched
  if(process.platform!=='win32')throw Error('Открытие Проводника доступно на Windows.');
  // Fixed executable and argument; never execute the discovered file.
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  const child=spawn(exe,['/select,'+abs],{detached:true,stdio:'ignore',windowsHide:false});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  child.unref();return {opened:true};
}
async function revealPlanFolder(job,entry){
  const root=job.roots[entry.target.rootIndex];
  if(!root)throw Error('Неизвестный источник папки.');
  const abs=path.resolve(root,entry.target.folder);
  if((!eq(root,abs)&&!within(root,abs))||!eq(await fs.realpath(root),root))throw Error('Путь больше не принадлежит выбранной области.');
  const st=await fs.lstat(abs);
  if(!st.isDirectory()||st.isSymbolicLink()||!eq(await fs.realpath(abs),abs)||active!==job)throw Error('Папка перемещена, недоступна или является ссылкой.');
  if(fixture)return {checked:true,opened:false};
  if(process.platform!=='win32')throw Error('Открытие Проводника доступно на Windows.');
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  const child=spawn(exe,[abs],{detached:true,stdio:'ignore',windowsHide:false});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)});
  child.unref();return {opened:true};
}
function planFolder(job,id){
  const entry=typeof id==='string'?job.planFolders.get(id):null;
  if(!entry)throw Error('Группа больше не актуальна. Составь план заново.');
  return entry;
}
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
const json=(res,code,data)=>{res.writeHead(code,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
function authentic(s){return typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)&&s.length===token.length&&timingSafeEqual(Buffer.from(s),Buffer.from(token))}
async function readBody(req){let s='';for await(const chunk of req){s+=chunk.toString('utf8');if(s.length>8192)throw Error('Слишком большой запрос')}return s?JSON.parse(s):{}}
let origin;
const server=http.createServer(async(req,res)=>{
  try{
    if(req.headers.host!==origin.slice('http://'.length)||req.headers.origin&&req.headers.origin!==origin)return json(res,403,{error:'Локальный доступ только из ByteCarto.'});
    const url=new URL(req.url,origin);
    if(req.method==='GET'&&assets.has(url.pathname)){
      const file=assets.get(url.pathname);res.writeHead(200,{...headers,'Content-Type':mime[path.extname(file)]});return res.end(await fs.readFile(path.join(root,'demo',file)));
    }
    if(req.method!=='POST'||!url.pathname.startsWith('/api/')||!authentic(req.headers['x-bytecarto-token']))return json(res,403,{error:'Нет доступа.'});
    if(req.headers.origin!==origin&&!fixture)return json(res,403,{error:'Запрос должен исходить из ByteCarto.'});
    lastActivity=Date.now();
    const body=await readBody(req);
    let value;
    switch(url.pathname){
      case '/api/places': value=await loadPlaces();break;
      case '/api/status': value=active?.status||initialStatus();break;
      case '/api/browse': value=await browseFolder(body.id,body.offset??0);break;
      case '/api/scope': value=startJob(await scopeRoots(body.ids));break;
      case '/api/cancel':{if(active&&active.id===body.id)stopJob();value={cancelled:true};break;}
      case '/api/page':{const job=getJob(body.id),sort=body.sort||'size-desc';if(!['cache','large','projects'].includes(body.cat)||!Number.isInteger(body.offset)||body.offset<0||!sortModes.includes(sort))throw Error('Некорректная страница');value=await ask(job,{type:'page',cat:body.cat,offset:body.offset,sort});break;}
      case '/api/plan':{
        const job=getJob(body.id),spec=body.spec;
        if(!Array.isArray(spec)||!spec.length||spec.length>3||new Set(spec.map(x=>x?.cat)).size!==spec.length||spec.some(x=>!x||!['cache','large','projects'].includes(x.cat)||typeof x.all!=='boolean'||!Array.isArray(x.ids)||x.ids.some(id=>!Number.isSafeInteger(id)||id<0))||spec.reduce((n,x)=>n+x.ids.length,0)>500)throw Error('Некорректное описание выбора.');
        value=await ask(job,{type:'plan',spec});
        if(active!==job)throw Error('Этот снимок больше не актуален.');
        job.planFolders.clear();
        for(const target of value.top){
          const folderId=randomBytes(16).toString('hex');
          job.planFolders.set(folderId,{target:{rootIndex:target.rootIndex,folder:target.folder},spec,count:target.count,size:target.size});target.folderId=folderId;
        }
        break;
      }
      case '/api/plan-inspect':{const job=getJob(body.id),entry=planFolder(job,body.folderId);value=await ask(job,{type:'inspect-folder',spec:entry.spec,target:entry.target});if(value.count!==entry.count||value.size!==entry.size)throw Error('Группа изменилась. Составь план заново.');break;}
      case '/api/plan-reveal':{const job=getJob(body.id),entry=planFolder(job,body.folderId);value=await revealPlanFolder(job,entry);break;}
      case '/api/reveal':{if(!Number.isSafeInteger(body.fileId))throw Error('Некорректный файл');value=await reveal(getJob(body.id),body.fileId);break;}
      case '/api/stop':{value={stopped:true};setTimeout(shutdown,100);break;}
      default:return json(res,404,{error:'Неизвестный запрос.'});
    }
    json(res,200,{value});
  }catch(e){if(!res.headersSent)json(res,400,{error:typeof e.message==='string'&&/^[А-Яа-яЁё]/u.test(e.message)?e.message:'Операция недоступна. Проверь папку и повтори.'});else res.end()}
});
function shutdown(){if(shutting)return;shutting=true;stopJob();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),1000).unref()}
server.listen(0,'127.0.0.1',()=>{
  origin='http://127.0.0.1:'+server.address().port;
  const url=origin+'/#'+token;
  // Test/launcher receives only an ephemeral capability; never logged into repository.
  console.log('BYTECARTO_PREVIEW '+url);
  if(!noOpen&&process.platform==='win32'){
    const explorer=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
    const child=spawn(explorer,[url],{detached:true,stdio:'ignore'});child.on('error',()=>console.log('Open the preview URL manually.'));child.unref();
  }
});
const timer=setInterval(()=>{if(Date.now()-lastActivity>10*60_000)shutdown()},60_000);timer.unref();
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
