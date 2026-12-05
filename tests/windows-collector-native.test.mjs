import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { renameSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { collectWindows, summarizeWindows } from "../src/native/windows-collector.mjs";
import { compareSnapshots, accountSnapshot, relativePath } from "../src/core/delta.ts";
import { Kind } from "../src/core/snapshot.ts";
const exec=promisify(execFile),win=process.platform==="win32";
const system=exe=>path.join(process.env.SystemRoot,"System32",exe);
const native=(name,fn)=>test(name,{skip:!win,timeout:120_000},fn);
const owned=async fn=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),"bytecarto-p14-owned-"));
  const root=path.join(base,"scope");await fs.mkdir(root);
  try{return await fn(root,base);}finally{await fs.rm(base,{recursive:true,force:true});}
};
const put=async(root,rel,size)=>{const p=path.join(root,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,Buffer.alloc(size,7));return p;};
const scan=(root,opts={})=>collectWindows(root,{timeoutMs:75_000,...opts});
const at=(s,rel)=>{for(let i=1;i<s.count;i++)if(relativePath(s,i)===rel)return i;throw Error("fixture entry missing: "+rel);};
const snapshot=async(root,opts)=>{const r=await scan(root,opts);assert.equal(r.snapshot.status,"complete",JSON.stringify(r.provenance.issues));return r.snapshot;};
native("real NTFS: 128-bit IDs, apparent, allocated, hardlinks, external aliases and sparse data",()=>owned(async(root,base)=>{
  const ordinary=await put(root,"A/payload.bin",16384);await fs.mkdir(path.join(root,"B"));
  await fs.link(ordinary,path.join(root,"B","alias.bin"));await fs.link(ordinary,path.join(base,"outside.bin"));
  const sparse=await put(root,"Sparse.bin",4096);
  await exec(system("fsutil.exe"),["sparse","setflag",sparse],{windowsHide:true});
  await fs.truncate(sparse,8*1024*1024);
  const sparseStat=await fs.stat(sparse,{bigint:true}),ordinaryStat=await fs.stat(ordinary,{bigint:true});
  const first=await snapshot(root);
  const a=at(first,"A/payload.bin"),b=at(first,"B/alias.bin"),q=at(first,"Sparse.bin");
  assert.equal(first.fileId[a],first.fileId[b]);assert.equal(first.nlink[a],3);assert.equal(first.nlink[b],3);assert.equal(first.nlink[q],1);
  assert.equal(first.size[a],16384);assert.equal(first.size[q],8*1024*1024);
  assert.ok(first.allocated[q]>0&&first.allocated[q]<first.size[q],"sparse allocation lower than logical");
  assert.equal(first.allocated[a],Number(ordinaryStat.blocks)*512);
  assert.equal(first.allocated[q],Number(sparseStat.blocks)*512,"independent Node/NTFS sparse allocation");
  const m=accountSnapshot(first).totals;
  assert.equal(m.apparentBytes,8*1024*1024+32768);assert.equal(m.uniqueLogicalBytes,8*1024*1024+16384);
  assert.equal(m.allocatedBytes,first.allocated[a]+first.allocated[q]);assert.equal(m.externalAllocatedBytes,first.allocated[a]);
  assert.equal(m.reclaimableBytes,null);assert.equal(m.sharedAllocatedBytes,first.allocated[a]);
  console.log("OWNED_NTFS",JSON.stringify({apparent:m.apparentBytes,unique:m.uniqueLogicalBytes,allocated:m.allocatedBytes,sparseLogical:first.size[q],sparseAllocated:first.allocated[q],external:m.externalAllocatedBytes}));
}));
native("two independent scanner processes observe identical stable tree; rename + grow compares correctly",()=>owned(async(root)=>{
  await put(root,"dir/data.bin",16384);await put(root,"Кэш/🌲.txt",8192);
  const [a,b]=await Promise.all([snapshot(root),snapshot(root)]);
  assert.equal(a.scope.rootIdentity,b.scope.rootIdentity);assert.deepEqual(a.names,b.names);assert.deepEqual(a.fileId,b.fileId);
  const same=compareSnapshots(a.takenAtMs<=b.takenAtMs?a:b,a.takenAtMs<=b.takenAtMs?b:a);
  // compare may require strictly later capture; at least the independent totals/IDs match.
  if(a.takenAtMs!==b.takenAtMs){assert.equal(same.comparable,true);assert.equal(same.delta.apparentBytes,0);}
  await fs.rename(path.join(root,"dir","data.bin"),path.join(root,"dir","renamed.bin"));
  await fs.truncate(path.join(root,"dir","renamed.bin"),32768);
  const c=await snapshot(root),d=compareSnapshots(a,c);
  assert.equal(d.comparable,true);assert.equal(d.delta.apparentBytes,16384);assert.ok(d.changes.some(x=>x.kind==="moved"||x.kind==="renamed"));
}));
native("junction is excluded, direct root and ancestor junction rejected, target untouched",()=>owned(async(root,base)=>{
  const outside=path.join(base,"outside");await fs.mkdir(outside);const marker=await put(outside,"never-read.bin",65536);
  const child=path.join(root,"junction"),ancestor=path.join(base,"alias");
  await fs.symlink(outside,child,"junction");await fs.symlink(root,ancestor,"junction");
  try{
    await put(root,"observed.bin",4096);await fs.mkdir(path.join(root,"nested"));
    const r=await scan(root);const s=r.snapshot;
    assert.equal(s.status,"partial");assert.equal(s.coverage.skippedLinks,1);assert.equal(s.kind[at(s,"junction")],Kind.link);
    assert.ok(!s.names.includes("never-read.bin"));assert.equal(summarizeWindows(r).metrics.apparentBytes,4096);
    assert.ok(r.provenance.issues.reparse>=1);
    const guard=e=>["reparse","reparse-race","offline-or-recall"].includes(e.code);
    await assert.rejects(scan(child),guard);await assert.rejects(scan(path.join(ancestor,"nested")),guard);
    assert.equal((await fs.stat(marker)).size,65536);
  }finally{await fs.rmdir(child);await fs.rmdir(ancestor);}
}));
native("real ACL-denied subtree reports partial without claiming bytes or enabling privileges",()=>owned(async(root)=>{
  const denied=path.join(root,"denied");await fs.mkdir(denied);await put(denied,"hidden.bin",8192);await put(root,"visible.bin",4096);
  const user=await exec(system("whoami.exe"),["/user","/fo","csv","/nh"],{windowsHide:true});
  const sid=user.stdout.match(/S-1-[0-9-]+/u)?.[0];assert.ok(sid,"local SID available");
  const acl="*"+sid;
  await exec(system("icacls.exe"),[denied,"/deny",acl+":(RD,RA)"],{windowsHide:true});
  try{
    const r=await scan(root);assert.equal(r.snapshot.status,"partial");assert.ok(r.provenance.issues["access-denied"]>=1);
    assert.ok(!r.snapshot.names.includes("hidden.bin"));assert.equal(summarizeWindows(r).metrics.apparentBytes,4096);
  }finally{await exec(system("icacls.exe"),[denied,"/remove:d",acl],{windowsHide:true});}
}));
native("real entry and depth caps mark partial; exact-fit scope not falsely capped",()=>owned(async(root)=>{
  await put(root,"a/b/x.bin",100);await put(root,"z.bin",200);
  const cap=await scan(root,{maxEntries:2});assert.equal(cap.snapshot.count,2);assert.equal(cap.snapshot.status,"partial");assert.equal(cap.snapshot.coverage.limitHit,true);
  assert.ok(cap.provenance.issues["entry-limit"]);
  const depth=await scan(root,{maxDepth:1});assert.equal(depth.snapshot.status,"partial");assert.ok(depth.provenance.issues["depth-limit"]);assert.ok(!depth.snapshot.names.includes("x.bin"));
  const fit=await snapshot(root,{maxEntries:5,maxDepth:3});assert.equal(fit.count,5);
}));
native("cooperative cancellation cannot publish a complete snapshot",()=>owned(async(root)=>{
  await Promise.all(Array.from({length:300},(_,i)=>fs.writeFile(path.join(root,"f-"+i),Buffer.alloc(32))));
  const c=new AbortController();let sawProgress=false;
  try{
    const r=await scan(root,{signal:c.signal,onProgress:()=>{sawProgress=true;c.abort();}});
    assert.equal(r.snapshot.status,"cancelled");assert.ok(r.snapshot.count<=301);
  }catch(e){assert.equal(e.code,"cancelled-no-snapshot");}
  assert.equal(sawProgress,true);
  const pre=new AbortController();pre.abort();await assert.rejects(scan(root,{signal:pre.signal}),e=>e.code==="cancelled-before-start");
}));
native("root replacement during collection cannot become a trusted baseline",()=>owned(async(root,base)=>{
  // Real rename while the scanner has an open handle. Large enough to avoid a trivial finished scan.
  for(let batch=0;batch<12;batch++)await Promise.all(Array.from({length:100},(_,i)=>fs.writeFile(path.join(root,"f-"+(batch*100+i)),Buffer.alloc(32))));
  const displaced=path.join(base,"old-scope");let renamed=false;
  const r=await scan(root,{onProgress:()=>{if(!renamed){renameSync(root,displaced);renamed=true;}}});
  assert.equal(renamed,true);assert.equal(r.snapshot.status,"partial",JSON.stringify(r.provenance.issues));
  assert.ok(r.provenance.issues["root-changed"]||r.provenance.issues["changed-during-scan"]);
  await fs.mkdir(root);await put(root,"new.bin",4096);const replacement=await snapshot(root);
  assert.notEqual(replacement.scope.rootIdentity,r.snapshot.scope.rootIdentity);
  assert.equal(compareSnapshots(r.snapshot,replacement).comparable,false);
}));
