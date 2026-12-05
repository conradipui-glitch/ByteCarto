/** P1.5: private, bounded, versioned history. No inventory data leaves this module
 * except an explicitly loaded internal snapshot. Only the dedicated owned store
 * is mutated; no cleanup of scanned folders. Single local operation at a time.
 */
import * as fs from "node:fs/promises";
import { constants as C } from "node:fs";
import path from "node:path";
import net from "node:net";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { validateSnapshot, toWire } from "../core/snapshot.ts";
import { accountSnapshot } from "../core/delta.ts";
export const HISTORY_VERSION="bytecarto.history/1";
export const STORE_DIR="history-v1";
export const DEFAULT_HISTORY_LIMITS=Object.freeze({
  maxBytes:128*1024*1024,maxObjectBytes:32*1024*1024,maxInflatedBytes:96*1024*1024,maxSnapshots:30
});
const MARKER="bytecarto-owned-history-v1\n", MARKER_FILE="format.txt";
const ID=/^[0-9a-f]{64}$/;
const FILE=/^snap-([0-9a-f]{64})\.json\.gz$/;
const STAGE=/^stage-[0-9a-f]{32}\.tmp$/;
const REASONS=new Set(["invalid-scope","invalid-limits","unsupported-volume","unsupported-name","reparse","reparse-race","offline-or-recall","unsupported-attribute","access-denied","sharing-violation","disappeared","metadata-unavailable","identity-unavailable","metadata-out-of-range","totals-out-of-range","changed-during-scan","case-sensitive-directory","not-local-directory","invalid-directory-record","entry-limit","depth-limit","root-changed","helper-failed","inconsistent-file-identity"]);
export class HistoryError extends Error {
  constructor(code){super("ByteCarto history: "+code);this.name="HistoryError";this.code=code;}
}
const fail=code=>{throw new HistoryError(code)};
const hash=b=>createHash("sha256").update(b).digest("hex");
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const statId=s=>s.dev.toString()+":"+s.ino.toString();
const same=(a,b)=>statId(a)===statId(b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const isWin=process.platform==="win32";
function limitsFor(opts={}){
  const v={...DEFAULT_HISTORY_LIMITS,...opts};
  if(Object.keys(v).some(k=>!Object.hasOwn(DEFAULT_HISTORY_LIMITS,k))||Object.values(v).some(x=>!integer(x)||x===0)||
    v.maxBytes<256||v.maxBytes>1024*1024*1024||v.maxObjectBytes>Math.floor(v.maxBytes/2)||v.maxInflatedBytes>256*1024*1024||v.maxSnapshots>200)fail("invalid-limits");
  return Object.freeze(v);
}
function absolute(p){
  if(typeof p!=="string"||!path.isAbsolute(p)||p.length>32760||/[\u0000-\u001f]/u.test(p))fail("invalid-directory");
  if(isWin&&(!/^[A-Za-z]:\\/u.test(p)||(p.slice(3).includes(":")||p.includes("/"))))fail("invalid-directory");
  const parsed=path.parse(p),parts=p.slice(parsed.root.length).split(path.sep).filter(Boolean);
  if(parts.some(x=>x==="."||x===".."||(isWin&&/[. ]$/u.test(x))))fail("invalid-directory");
  return path.resolve(p);
}
const keyPath=p=>isWin?p.toLowerCase():p;
const contains=(a,b)=>{const x=keyPath(a),y=keyPath(b);return x===y||y.startsWith(x.endsWith(path.sep)?x:x+path.sep);};
export async function assertHistoryScope(parent,root){
  const p=await guardedDir(parent),s=await guardedDir(root),target=path.join(p.path,STORE_DIR);
  if(contains(s.path,target)||contains(target,s.path))fail("scope-overlaps-history");
  return s.path;
}
async function stat(p){return fs.lstat(p,{bigint:true});}
/** Walk existing ancestors, not a recursive inventory. Refuse symlink/junction
 * and aliases instead of resolving and following them to a different directory.
 */
async function guardedDir(p){
  const x=absolute(p),base=path.parse(x).root;
  let current=base,s;
  for(const segment of ["",...x.slice(base.length).split(path.sep).filter(Boolean)]){
    if(segment)current=path.join(current,segment);
    try{s=await stat(current);}catch{fail("directory-unavailable");}
    if(!s.isDirectory()||s.isSymbolicLink()||s.ino===0n)fail("unsafe-directory");
  }
  let real;try{real=await fs.realpath(x);}catch{fail("directory-unavailable");}
  if(keyPath(path.resolve(real))!==keyPath(x))fail("unsafe-directory");
  return {path:x,id:statId(s)};
}
function safePrivateFile(s){return s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&s.ino!==0n;}
async function existing(p){try{return await stat(p);}catch(e){if(e.code==="ENOENT")return null;throw e;}}
async function readBounded(p,limit,expected){
  const before=await existing(p);
  if(!before||!safePrivateFile(before))fail("unsafe-file");
  if(expected&&!same(expected,before))fail("file-changed");
  if(before.size>BigInt(limit))fail("compressed-limit");
  let h;
  try{
    h=await fs.open(p,C.O_RDONLY|(C.O_NOFOLLOW??0));
    const opened=await h.stat({bigint:true});
    if(!safePrivateFile(opened)||!same(before,opened))fail("file-changed");
    const b=Buffer.alloc(Number(opened.size));let off=0;
    while(off<b.length){const r=await h.read(b,off,b.length-off,off);if(!r.bytesRead)fail("file-changed");off+=r.bytesRead;}
    const end=await h.stat({bigint:true}),after=await existing(p);
    if(!after||!same(opened,end)||!same(opened,after))fail("file-changed");
    return b;
  }finally{if(h)await h.close();}
}
function lockAddress(id){
  const name="bytecarto-history-"+hash(id).slice(0,40);
  if(isWin)return "\\\\.\\pipe\\"+name;
  if(process.platform==="linux")return "\0"+name; // Linux abstract AF_UNIX, no stale file
  fail("unsupported-platform");
}
/** OS-held local IPC name: released even on abrupt process exit. Never accepts
 * commands/data, never binds an Internet socket. A competing operation fails busy.
 */
async function withStoreLock(id,fn){
  const server=net.createServer(s=>s.destroy());
  await new Promise((resolve,reject)=>{
    server.once("error",e=>reject(new HistoryError(e.code==="EADDRINUSE"?"history-busy":"history-lock-unavailable")));
    server.listen({path:lockAddress(id),exclusive:true},resolve);
  });
  try{return await fn();}
  finally{await new Promise(resolve=>server.close(resolve));}
}
function normalizeSnapshot(s){
  let x;try{x=validateSnapshot(toWire(s));}catch{fail("invalid-snapshot");}
  if(x.status==="complete"&&accountSnapshot(x).warnings.includes("inconsistent-file-identity"))fail("inconsistent-file-identity");
  return x;
}
function validateOrigin(origin,snapshot){
  if(!exact(origin,["rootPath","provenance"]))fail("invalid-origin");
  const rp=origin.rootPath,p=origin.provenance;
  if(rp!==null){if(typeof rp!=="string")fail("invalid-origin");absolute(rp);}
  if(snapshot.scope.source==="native"){
    if(!rp||!exact(p,["adapter","observedFrom","filesystem","startedAtMs","finishedAtMs","issues"])||
      p.adapter!==snapshot.scope.policy||p.observedFrom!=="win32-handle-metadata"||p.filesystem!=="NTFS"||
      !integer(p.startedAtMs)||p.finishedAtMs!==snapshot.takenAtMs||p.startedAtMs>p.finishedAtMs||
      !p.issues||typeof p.issues!=="object"||Array.isArray(p.issues))fail("invalid-provenance");
    let n=0;
    for(const [k,v] of Object.entries(p.issues)){if(!REASONS.has(k)||!integer(v)||v===0)fail("invalid-provenance");n+=v;}
    if(n!==snapshot.coverage.issueCount)fail("invalid-provenance");
  }else if(p!==null)fail("invalid-provenance");
  return {rootPath:rp,provenance:p===null?null:{...p,issues:{...p.issues}}};
}
function scopeKey(s){
  const c=s.capabilities,q=s.scope;
  return hash(JSON.stringify([s.schema,q.id,q.rootIdentity,q.policy,q.source,q.caseMode,c.fileIds,c.allocated,c.linkCounts,c.accessErrors]));
}
function info(s,id,bytes){
  return {id,scopeKey:scopeKey(s),takenAtMs:s.takenAtMs,status:s.status,source:s.scope.source,entries:s.count,
    apparentBytes:s.size.reduce((a,b)=>a+b,0),compressedBytes:bytes,baselineEligible:s.status==="complete"&&s.scope.rootIdentity!==null};
}
const newest=(a,b)=>b.takenAtMs-a.takenAtMs||a.id.localeCompare(b.id,"en");
function encode(s,origin,limits){
  const text=JSON.stringify({schema:HISTORY_VERSION,snapshot:toWire(s),origin});
  if(Buffer.byteLength(text,"utf8")>limits.maxInflatedBytes)fail("inflated-limit");
  const b=Buffer.from(text,"utf8"),gz=gzipSync(b,{level:6});
  if(gz.length>limits.maxObjectBytes)fail("compressed-limit");
  return {id:hash(b),gz};
}
function decode(b,id,limits){
  let inflated;
  try{inflated=gunzipSync(b,{maxOutputLength:limits.maxInflatedBytes});}
  catch(e){fail(e.code==="ERR_BUFFER_TOO_LARGE"?"inflated-limit":"invalid-gzip");}
  if(hash(inflated)!==id)fail("digest-mismatch");
  let wire;
  try{wire=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(inflated));}catch{fail("invalid-json");}
  if(!exact(wire,["schema","snapshot","origin"])||wire.schema!==HISTORY_VERSION)fail("unsupported-history-version");
  let s;try{s=validateSnapshot(wire.snapshot);}catch{fail("invalid-snapshot");}
  if(s.status==="complete"&&accountSnapshot(s).warnings.includes("inconsistent-file-identity"))fail("inconsistent-file-identity");
  const origin=validateOrigin(wire.origin,s);
  return {snapshot:s,origin};
}
async function writeExclusive(p,b){
  const h=await fs.open(p,"wx",0o600);
  try{await h.writeFile(b);await h.sync();}finally{await h.close();}
}
async function syncDirectory(p){
  if(isWin)return; // Windows Node does not provide portable directory FlushFileBuffers.
  const h=await fs.open(p,"r");try{await h.sync();}finally{await h.close();}
}
function signalPhase(fn,phase){try{fn?.(phase);}catch{/* observations never drive the transaction */}}
export async function openHistory(parent,opts={}){
  const limits=limitsFor(opts),p=await guardedDir(parent),root=path.join(p.path,STORE_DIR);
  try{await fs.mkdir(root,{mode:0o700});}catch(e){if(e.code!=="EEXIST")fail("directory-unavailable");}
  const actual=await guardedDir(root);
  if((await guardedDir(p.path)).id!==p.id)fail("directory-changed");
  const history=new SnapshotHistory(actual,limits);
  await withStoreLock(actual.id,async()=>{
    await history.checkRoot();
    const marker=path.join(root,MARKER_FILE),m=await existing(marker);
    if(!m){
      // An existing nonempty unowned directory is never adopted.
      const d=await fs.opendir(root);
      let ent;try{ent=await d.read();}finally{await d.close();}
      if(ent)fail("unowned-store");
      await writeExclusive(marker,Buffer.from(MARKER));
      await syncDirectory(root);
    }
    await history.checkMarker();
  });
  return history;
}
class SnapshotHistory {
  #root;#limits;
  constructor(root,limits){this.#root=Object.freeze({...root});this.#limits=limits;}
  get rootPath(){return this.#root.path;}
  get limits(){return this.#limits;}
  async checkRoot(){
    const x=await guardedDir(this.#root.path);
    if(x.id!==this.#root.id)fail("directory-changed");
  }
  async checkMarker(){
    await this.checkRoot();
    const b=await readBounded(path.join(this.#root.path,MARKER_FILE),Buffer.byteLength(MARKER));
    if(b.toString("utf8")!==MARKER)fail("unowned-store");
  }
  async assertScope(root){
    await this.checkRoot();const s=await guardedDir(root);
    if(contains(s.path,this.#root.path)||contains(this.#root.path,s.path))fail("scope-overlaps-history");
    return s.path;
  }
  async #locked(fn){return withStoreLock(this.#root.id,async()=>{await this.checkMarker();return fn();});}
  async #catalog(){
    const entries=[],issues=[],stages=[],valid=[];let total=Buffer.byteLength(MARKER),count=0,unsafe=false;
    const d=await fs.opendir(this.#root.path);
    for await(const ent of d){
      if(++count>1024)fail("catalog-limit");
      if(ent.name===MARKER_FILE)continue;
      const match=FILE.exec(ent.name),stage=STAGE.test(ent.name),p=path.join(this.#root.path,ent.name);
      if(!match&&!stage){unsafe=true;issues.push({code:"unrecognized-entry"});continue;}
      const s=await existing(p);
      if(!s||!safePrivateFile(s)){unsafe=true;issues.push({code:"unsafe-file",...(match?{id:match[1]}:{})});continue;}
      if(s.size>BigInt(Number.MAX_SAFE_INTEGER-total))fail("catalog-limit");
      const bytes=Number(s.size);total+=bytes;
      if(stage){stages.push({p,s,bytes});continue;}
      const id=match[1];
      try{
        const r=decode(await readBounded(p,this.#limits.maxObjectBytes,s),id,this.#limits);
        const item=info(r.snapshot,id,bytes);entries.push(item);valid.push({item,p,s,bytes});
      }catch(e){issues.push({id,code:e instanceof HistoryError?e.code:"record-unavailable"});}
    }
    entries.sort(newest);
    return {entries,valid,issues,stages,total,count,unsafe};
  }
  #public(c){
    return {schema:HISTORY_VERSION,entries:c.entries,issues:c.issues,stagedCount:c.stages.length,
      managedBytes:c.total,limits:this.#limits,retentionPending:c.entries.length+c.issues.filter(x=>x.id).length>this.#limits.maxSnapshots||c.total>this.#limits.maxBytes-this.#limits.maxObjectBytes};
  }
  async list(){return this.#locked(async()=>this.#public(await this.#catalog()));}
  async #loadUnlocked(id){
    if(typeof id!=="string"||!ID.test(id))fail("invalid-history-id");
    const p=path.join(this.#root.path,"snap-"+id+".json.gz");
    if(!await existing(p))fail("snapshot-not-found");
    return decode(await readBounded(p,this.#limits.maxObjectBytes),id,this.#limits);
  }
  async load(id){return this.#locked(()=>this.#loadUnlocked(id));}
  /** Only a strictly older compatible complete record can be a baseline.
   * Incomplete current snapshots are never compared, even if a baseline exists.
   */
  async baselineFor(current){
    const s=normalizeSnapshot(current);
    if(s.status!=="complete"||!s.scope.rootIdentity)return {reason:"incomplete-or-unidentified-current",baseline:null};
    const key=scopeKey(s);
    return this.#locked(async()=>{
      const c=await this.#catalog(),row=c.entries.find(x=>x.baselineEligible&&x.scopeKey===key&&x.takenAtMs<s.takenAtMs);
      if(!row)return {reason:"no-compatible-baseline",baseline:null,issues:c.issues};
      const r=await this.#loadUnlocked(row.id);
      return {reason:null,baseline:{entry:row,...r},issues:c.issues};
    });
  }
  async #removeKnown(record){
    await this.checkMarker();
    const now=await existing(record.p);
    if(!now||!safePrivateFile(now)||!same(now,record.s))fail("file-changed");
    await fs.unlink(record.p);
  }
  #plan(c,incoming){
    // Retain every latest eligible baseline (per exact compatibility group),
    // incoming record, and all corrupt records unless the user performs explicit repair.
    const all=[...c.valid.map(x=>x.item),...(incoming?[incoming]:[])].sort(newest),keep=new Set(incoming?[incoming.id]:[]),seen=new Set();
    for(const item of all){if(item.baselineEligible&&!seen.has(item.scopeKey)){seen.add(item.scopeKey);keep.add(item.id);}}
    const candidates=c.valid.filter(x=>!keep.has(x.item.id)).sort((a,b)=>
      Number(a.item.baselineEligible)-Number(b.item.baselineEligible)||-newest(a.item,b.item));
    let bytes=c.total+(incoming?.compressedBytes??0),n=c.valid.length+c.issues.filter(x=>x.id).length+(incoming?1:0);
    const evict=[];
    const target=this.#limits.maxBytes-this.#limits.maxObjectBytes;
    while(n>this.#limits.maxSnapshots||bytes>target){
      const x=candidates.shift();if(!x)fail("retention-protects-baselines");
      evict.push(x);bytes-=x.bytes;n--;
    }
    return evict;
  }
  async save(snapshot,{rootPath=null,provenance=null,onPhase}={}){
    const s=normalizeSnapshot(snapshot);
    if(rootPath!==null)rootPath=await this.assertScope(rootPath);
    const origin=validateOrigin({rootPath,provenance},s),encoded=encode(s,origin,this.#limits);
    const item=info(s,encoded.id,encoded.gz.length);
    return this.#locked(async()=>{
      if(rootPath!==null)await this.assertScope(rootPath);
      let c=await this.#catalog();
      if(c.unsafe)fail("unsafe-store-entries");
      // OS lock proves no cooperating writer owns those old staging files.
      for(const stage of c.stages)await this.#removeKnown(stage);
      if(c.stages.length)c=await this.#catalog();
      const recovered=[];
      if(this.#public(c).retentionPending){
        // A crash after publication may leave extra committed rows. Restore only
        // the prior retention policy, never evict a protected latest baseline.
        for(const candidate of this.#plan(c,null)){await this.#removeKnown(candidate);recovered.push(candidate.item.id);}
        await syncDirectory(this.#root.path);c=await this.#catalog();
      }
      if(c.entries.some(x=>x.id===item.id))return {entry:c.entries.find(x=>x.id===item.id),deduplicated:true,evicted:recovered,maintenancePending:this.#public(c).retentionPending};
      if(c.issues.some(x=>x.id===item.id))fail("existing-record-corrupt");
      if(c.total+item.compressedBytes>this.#limits.maxBytes)fail("quota-exceeded");
      const evict=this.#plan(c,item);
      const stage=path.join(this.#root.path,"stage-"+randomBytes(16).toString("hex")+".tmp");
      const final=path.join(this.#root.path,"snap-"+item.id+".json.gz");
      let published=false,stageStat=null;const removed=[...recovered];
      try{
        await this.checkMarker();await writeExclusive(stage,encoded.gz);
        stageStat=await stat(stage);if(!safePrivateFile(stageStat))fail("unsafe-file");
        signalPhase(onPhase,"staged");
        await this.checkMarker();
        if(rootPath!==null)await this.assertScope(rootPath);
        const current=await existing(stage);
        if(!current||!same(stageStat,current)||!safePrivateFile(current)||await existing(final))fail("file-changed");
        // New content-addressed name; no cooperating writer or prior record is overwritten.
        await fs.rename(stage,final);published=true;
        signalPhase(onPhase,"published");
        await syncDirectory(this.#root.path);
        for(const candidate of evict){await this.#removeKnown(candidate);removed.push(candidate.item.id);}
        await syncDirectory(this.#root.path);
        return {entry:item,deduplicated:false,evicted:removed,maintenancePending:false};
      }catch(e){
        if(published)return {entry:item,deduplicated:false,evicted:removed,maintenancePending:true,warning:"post-commit-maintenance-incomplete"};
        throw e instanceof HistoryError?e:new HistoryError("history-write-failed");
      }finally{
        if(!published&&stageStat){try{await this.#removeKnown({p:stage,s:stageStat});}catch{/* ignored orphan is recovered under lock */}}
      }
    });
  }
}
