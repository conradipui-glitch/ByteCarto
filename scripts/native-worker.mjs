import {parentPort,workerData} from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import '../demo/mlp-rules.js';
const {classify,sortModes,compareRows,validDate,summarizeSelection,inspectSelectedFolder}=globalThis.ByteCartoRules;
const keys=['cache','large','projects'];
const roots=(workerData.roots||[workerData.root]).map(p=>path.resolve(p)), start=Date.now();
let currentRoot=null, completedRoots=0;
const maxEntries=workerData.maxEntries||1_000_000, maxBytes=workerData.maxBytes||96*1024**2;
let seen=0, directories=0, inaccessible=0, skipped=0, budget=0, entries=0, partial=false, capped=false, last=0;
const groups=Object.fromEntries(keys.map(k=>[k,[]]));
const totals=Object.fromEntries(keys.map(k=>[k,{count:0,size:0}]));
const indexed=new Map(), groupSort=Object.fromEntries(keys.map(k=>[k,'size-desc']));
const norm=s=>process.platform==='win32'?s.toLowerCase():s;
const eq=(a,b)=>norm(path.resolve(a))===norm(path.resolve(b));
const contains=(base,child)=>{const rel=path.relative(base,child);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)};
function report(force=false){if(force||Date.now()-last>=120){last=Date.now();parentPort.postMessage({type:'progress',seen,directories,inaccessible,skipped,partial,totals,currentRoot,completedRoots,elapsed:Date.now()-start})}}
async function directorySafe(dir){
  try{
    const st=await fs.lstat(dir);
    if(!st.isDirectory()||st.isSymbolicLink()||!eq(await fs.realpath(dir),dir)){skipped++;partial=true;return false}
    return true;
  }catch{inaccessible++;partial=true;return false}
}
async function scan(){
  // No elevated handles or file content reads; do not follow link/junction directories.
  // Refuse roots whose lexical path resolves through an ancestor link.
  let validRoots=0;
  for(let rootIndex=0;rootIndex<roots.length&&!capped;rootIndex++){
  const root=roots[rootIndex];currentRoot=rootIndex;
  if(!await directorySafe(root)){report(true);continue}
  validRoots++;report(true);
  const stack=[root];
  while(stack.length&&!capped){
    const dir=stack.pop();
    if(dir!==root&&!await directorySafe(dir)){report();continue}
    let handle;
    try{handle=await fs.opendir(dir);directories++}catch{inaccessible++;partial=true;report();continue}
    try {
      let batch=[];
      const consume=async list=>{
        // 12 outstanding metadata calls maximum; directory walk lives in this worker.
        const checked=await Promise.all(list.map(async entry=>{
          const abs=path.join(dir,entry.name);
          if(!contains(root,abs))return {skip:true};
          try{
            const st=await fs.lstat(abs);
            if(st.isSymbolicLink())return {skip:true};
            if(st.isDirectory())return {dir:abs};
            if(!st.isFile()||!Number.isSafeInteger(st.size)||st.size<0)return {skip:true};
            return {rel:path.relative(root,abs),size:st.size,mtime:validDate(st.mtimeMs)?st.mtimeMs:null};
          }catch{return {denied:true}}
        }));
        for(const item of checked) {
          if(item.denied){inaccessible++;partial=true;continue}
          if(item.skip){skipped++;partial=true;continue}
          if(item.dir){if(stack.length>=20_000){partial=true;capped=true;break}stack.push(item.dir);continue}
          seen++;
          const relative=path.basename(root)?path.join(path.basename(root),item.rel):item.rel;
          const cat=classify({path:relative,size:item.size});
          if(!cat)continue;
          const cost=item.rel.length*2+192;
          if(budget+cost>maxBytes){partial=true;capped=true;break}
          budget+=cost;
          const row={id:seen,rootIndex,path:item.rel,size:item.size,mtime:item.mtime,cat};
          groups[cat].push(row);indexed.set(row.id,row);totals[cat].count++;totals[cat].size+=row.size;
        }
        report();
      };
      for await(const entry of handle){
        entries++;
        if(entries>maxEntries){partial=true;capped=true;break}
        batch.push(entry);
        if(batch.length>=12){await consume(batch);batch=[]}
        if(capped)break;
      }
      if(batch.length&&!capped)await consume(batch);
    }catch{inaccessible++;partial=true}
    finally{try{await handle.close()}catch{}}
    report();
  }
  if(!capped)completedRoots++;report(true);
  }
  if(!validRoots)throw Error('Папка недоступна или ведёт через ссылку.');
  for(const key of keys)groups[key].sort(compareRows('size-desc'));
  report(true);parentPort.postMessage({type:'done',seen,directories,totals,inaccessible,skipped,partial,capped,currentRoot,completedRoots,elapsed:Date.now()-start});
}
let ready=false;
parentPort.on('message',m=>{
  if(!ready)return;
  if(m.type==='page'){
    const rows=groups[m.cat];
    if(!rows||!Number.isInteger(m.offset)||m.offset<0)return parentPort.postMessage({type:'response',request:m.request,error:true});
    const sort=m.sort||'size-desc';
    if(!sortModes.includes(sort))return parentPort.postMessage({type:'response',request:m.request,error:true});
    if(groupSort[m.cat]!==sort){rows.sort(compareRows(sort,roots));groupSort[m.cat]=sort}
    parentPort.postMessage({type:'response',request:m.request,value:rows.slice(m.offset,m.offset+50)});
  }else if(m.type==='plan'){
    parentPort.postMessage({type:'response',request:m.request,value:summarizeSelection(groups,m.spec)});
  }else if(m.type==='inspect-folder'){
    parentPort.postMessage({type:'response',request:m.request,value:inspectSelectedFolder(groups,m.spec,m.target)});
  }else if(m.type==='lookup'){
    const row=indexed.get(m.id);parentPort.postMessage({type:'response',request:m.request,value:row||null});
  }
});
scan().then(()=>{ready=true}).catch(e=>parentPort.postMessage({type:'failed',message:e.message==='Папка недоступна или ведёт через ссылку.'?e.message:'Не удалось собрать метаданные папки.'}));
