import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Worker} from 'node:worker_threads';
const here=path.dirname(fileURLToPath(import.meta.url));
const script=path.join(here,'..','scripts','native-preview.mjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,timeout=20000){const t=Date.now();while(Date.now()-t<timeout){const r=await fn();if(r)return r;await sleep(50)}throw Error('Timed out')}
test('native local preview: explicit browse, multi-root, overlap, progress, pagination, selection target, cancellation and reset',async()=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'bytecarto-native-test-'));
  const owned=path.join(tmp,'owned'),outside=path.join(tmp,'outside');
  let child;
  try{
    await fs.mkdir(path.join(owned,'cache'),{recursive:true});await fs.mkdir(path.join(owned,'node_modules'));await fs.mkdir(outside);
    await fs.writeFile(path.join(owned,'node_modules','keep.bin'),'project');await fs.writeFile(path.join(owned,'ordinary.txt'),'ordinary');await fs.writeFile(path.join(outside,'secret.txt'),'outside');
    await Promise.all(Array.from({length:121},(_,i)=>fs.writeFile(path.join(owned,'cache','cache-'+i+'.bin'),Buffer.alloc(i+1))));
    for(let i=0;i<121;i++){const t=new Date(Date.UTC(2024,0,i+1));await fs.utimes(path.join(owned,'cache','cache-'+i+'.bin'),t,t)}
    let link=false;try{await fs.symlink(outside,path.join(owned,'cache','linked'),process.platform==='win32'?'junction':'dir');link=true}catch{}
    child=spawn(process.execPath,[script,'--fixture',owned,'--no-open'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='',err='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>err+=d);
    const raw=await waitFor(()=>stdout.match(/BYTECARTO_PREVIEW (http:\/\/127\.0\.0\.1:\d+\/#\w+)/)?.[1]);
    const url=new URL(raw),origin=url.origin,token=url.hash.slice(1);
    const request=(endpoint,body={},headers={})=>fetch(origin+'/api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-ByteCarto-Token':token,Origin:origin,...headers},body:JSON.stringify(body)});
    const invoke=async(endpoint,body={})=>{const r=await request(endpoint,body);assert.equal(r.status,200,await r.clone().text());return (await r.json()).value};
    assert.equal((await request('status',{}, {'X-ByteCarto-Token':'wrong'})).status,403);
    assert.equal((await request('status',{}, {Origin:'https://example.test'})).status,403);
    assert.equal((await fetch(origin+'/../package.json')).status,403);
    assert.equal((await request('scope',{ids:['not-authorized'],path:outside})).status,400);
    const places=await invoke('places');assert.equal(places.length,1);assert.equal((await invoke('status')).state,'idle');
    const listing=await invoke('browse',{id:'fixture'});assert.equal((await invoke('status')).state,'idle');
    const cache=listing.folders.find(x=>x.label==='cache'),project=listing.folders.find(x=>x.label==='node_modules');
    assert.ok(cache&&project);assert.ok(!listing.folders.some(x=>x.label==='ordinary.txt'));
    assert.equal((await request('browse',{id:'not-authorized',path:outside})).status,400);
    const nested=await invoke('browse',{id:cache.id});assert.ok(!nested.folders.some(x=>x.label==='linked'));
    assert.equal((await invoke('status')).state,'idle');assert.equal((await request('scope',{ids:[]})).status,400);
    let status=await invoke('scope',{ids:[cache.id,project.id]});
    const multiId=status.id;const multi=await waitFor(async()=>{const j=await invoke('status');return j.id===multiId&&j.state==='ready'?j:null});
    assert.equal(multi.roots.length,2);assert.equal(multi.seen,122);assert.equal(multi.totals.cache.count,121);assert.equal(multi.totals.projects.count,1);
    const projectRows=await invoke('page',{id:multiId,cat:'projects',offset:0});assert.equal(projectRows[0].rootIndex,1);assert.equal((await invoke('reveal',{id:multiId,fileId:projectRows[0].id})).checked,true);
    await invoke('cancel',{id:multiId});
    status=await invoke('scope',{ids:['fixture',cache.id,project.id,'fixture']});
    assert.equal(status.state,'collecting');const first=status.id;
    await invoke('cancel',{id:first});assert.equal((await invoke('status')).state,'idle');
    status=await invoke('scope',{ids:['fixture',cache.id,project.id,'fixture']});assert.equal(status.roots.length,1);assert.notEqual(status.id,first);
    await invoke('cancel',{id:first}); // old cancellation cannot cancel replacement
    const id=status.id;status=await waitFor(async()=>{const j=await invoke('status');assert.equal(j.id,id);return j.state==='ready'?j:null});
    assert.equal(status.seen,123);assert.equal(status.totals.cache.count,121);assert.equal(status.totals.cache.size,121*122/2);assert.equal(status.totals.projects.count,1);assert.equal(status.totals.large.count,0);
    if(link){assert.ok(status.partial);assert.ok(status.skipped>=1)}
    const pages=await Promise.all([0,50,100].map(offset=>invoke('page',{id,cat:'cache',offset})));assert.deepEqual(pages.map(p=>p.length),[50,50,21]);assert.equal(new Set(pages.flat().map(x=>x.id)).size,121);
    assert.equal(pages[0][0].size,121);
    for(const mode of ['size-asc','modified-asc','modified-desc','path-asc','path-desc']){
      const rows=(await Promise.all([0,50,100].map(offset=>invoke('page',{id,cat:'cache',offset,sort:mode})))).flat();
      assert.equal(new Set(rows.map(r=>r.id)).size,121);
      assert.equal(rows[0].size,mode.endsWith('asc')?1:121);
      assert.equal(rows[0].mtime,mode.endsWith('asc')?Date.UTC(2024,0,1):Date.UTC(2024,0,121));
    }
    const stats=await invoke('plan',{id,spec:[{cat:'cache',all:true,ids:[pages[0][0].id]},{cat:'projects',all:true,ids:[]}]});
    assert.equal(stats.count,121);assert.equal(stats.size,121*122/2-121+7);assert.equal(stats.folderCount,2);assert.equal(stats.top[0].folder,'cache');assert.equal(stats.top[0].count,120);
    const folderId=stats.top[0].folderId;
    assert.ok(folderId);assert.equal((await invoke('plan-reveal',{id,folderId})).checked,true);
    const facts=await invoke('plan-inspect',{id,folderId});assert.equal(facts.count,120);assert.equal(facts.size,121*122/2-121);
    assert.equal(facts.age.old.count,120);assert.equal(facts.categories.cache.count,120);assert.equal(facts.types[0].name,'.bin');
    assert.equal((await request('plan-reveal',{id,folderId:'fake',path:outside})).status,400);
    assert.equal((await request('plan-inspect',{id,folderId:'fake',path:outside})).status,400);
    const one=await invoke('plan',{id,spec:[{cat:'cache',all:false,ids:[pages[0][0].id]}]});assert.equal(one.count,1);assert.equal(one.size,121);assert.equal((await request('plan-inspect',{id,folderId})).status,400);
    assert.equal((await request('page',{id,cat:'cache',offset:0,sort:'unknown'})).status,400);
    assert.equal((await request('plan',{id,spec:[{cat:'cache',all:true,ids:[-1]}]})).status,400);
    assert.equal((await invoke('reveal',{id,fileId:pages[0][0].id})).checked,true);
    assert.equal((await request('reveal',{id,fileId:999999,path:outside})).status,400);
    assert.equal((await request('page',{id:first,cat:'cache',offset:0})).status,400);
    assert.equal(await fs.readFile(path.join(outside,'secret.txt'),'utf8'),'outside');
    assert.equal(await fs.readFile(path.join(owned,'node_modules','keep.bin'),'utf8'),'project');
    await invoke('stop');await waitFor(()=>child.exitCode!==null);
  }finally{if(child&&child.exitCode===null){child.kill();await sleep(300)}await fs.rm(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
});
test('native worker reports cap as partial, never complete',async()=>{
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'bytecarto-cap-'));let w;
  try{await fs.mkdir(path.join(tmp,'cache'));for(let i=0;i<20;i++)await fs.writeFile(path.join(tmp,'cache',i+'.bin'),'x');
    w=new Worker(new URL('../scripts/native-worker.mjs',import.meta.url),{workerData:{root:tmp,maxEntries:5}});
    const result=await new Promise((resolve,reject)=>{w.on('message',m=>{if(m.type==='done')resolve(m);if(m.type==='failed')reject(Error(m.message))});w.on('error',reject)});
    assert.equal(result.partial,true);assert.equal(result.capped,true);assert.ok(result.seen<20);
  }finally{if(w)await w.terminate();await fs.rm(tmp,{recursive:true,force:true})}
});
