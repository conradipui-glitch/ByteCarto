import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomBytes,createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { openHistory,assertHistoryScope,STORE_DIR } from "../src/history/snapshot-history.mjs";
import { toWire } from "../src/core/snapshot.ts";
import { compareSnapshots } from "../src/core/delta.ts";
import { file,snap } from "./delta-fixtures.mjs";
const win=process.platform==="win32";
const historyTest=(name,fn)=>test(name,{skip:!win&&process.platform!=="linux",timeout:30_000},fn);
const owned=async fn=>{const base=await fs.mkdtemp(path.join(os.tmpdir(),"bytecarto-p15-owned-"));
  const parent=path.join(base,"appdata"),root=path.join(base,"scope");
  await fs.mkdir(parent);await fs.mkdir(root);
  try{return await fn(parent,root,base);}finally{await fs.rm(base,{recursive:true,force:true});}};
const fixture=(at,opts={})=>snap([file("private-fixture.bin","f",at+4096)],{at,...opts});
const code=x=>e=>e.code===x;
const rec=(h,id)=>path.join(h.rootPath,"snap-"+id+".json.gz");
const child=(parent,at,phase,mode)=>{
  const p=fork(fileURLToPath(new URL("./history-child.mjs",import.meta.url)),[parent,String(at),phase,mode],{execArgv:["--experimental-strip-types"],stdio:["ignore","ignore","pipe","ipc"]});
  let err="";p.stderr.on("data",b=>err+=b);
  const exit=new Promise((resolve,reject)=>{p.once("error",reject);p.once("exit",c=>resolve({code:c,err}));});
  return {p,exit};
};
historyTest("history: roundtrip, restart, redacted catalog, deterministic delta, dedup",()=>owned(async(parent,root)=>{
  const h=await openHistory(parent);
  const first=snap([file("private-name.txt","f",100,null)],{at:1000});
  const a=await h.save(first,{rootPath:root});
  const reopen=await openHistory(parent),r=await reopen.load(a.entry.id);
  assert.deepEqual(toWire(r.snapshot),toWire(first));assert.equal(r.origin.rootPath,root);assert.equal(r.snapshot.allocatedKnown[1],0);
  const list=await reopen.list();assert.equal(list.entries.length,1);assert.ok(!JSON.stringify(list).includes("private-name"));assert.ok(!JSON.stringify(list).includes(root));
  assert.equal((await reopen.save(first,{rootPath:root})).deduplicated,true);
  const later=snap([file("private-name.txt","f",150,null)],{at:2000});
  const b=await reopen.baselineFor(later);assert.equal(b.baseline.entry.id,a.entry.id);
  assert.equal(compareSnapshots(b.baseline.snapshot,later).delta.apparentBytes,50);
}));
historyTest("history: incomplete observations never baseline; strictly older compatible only",()=>owned(async(parent)=>{
  const h=await openHistory(parent),a=await h.save(fixture(1000));
  for(const [i,status] of ["partial","cancelled","failed"].entries()){
    const s=fixture(2000+i,{status,coverage:{issueCount:1}});
    await h.save(s);assert.equal((await h.baselineFor(s)).baseline,null);
  }
  assert.equal((await h.baselineFor(fixture(3000))).baseline.entry.id,a.entry.id);
  assert.equal((await h.baselineFor(fixture(1000))).baseline,null);
  for(const opts of [{scope:{rootIdentity:"other"}},{scope:{id:"other"}},{scope:{policy:"other"}},{scope:{caseMode:"insensitive"}},{capabilities:{allocated:false}},{scope:{rootIdentity:null}}])
    assert.equal((await h.baselineFor(fixture(3000,opts))).baseline,null);
}));
historyTest("history: retention prefers incomplete records and preserves latest distinct scope",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxSnapshots:3});
  await h.save(fixture(1000));
  const b=await h.save(fixture(1100,{scope:{id:"other"}}));
  const partial=await h.save(fixture(1200,{status:"partial",coverage:{issueCount:1}}));
  const latest=await h.save(fixture(1300));
  assert.deepEqual(latest.evicted,[partial.entry.id]);
  const ids=(await h.list()).entries.map(e=>e.id);assert.equal(ids.length,3);assert.ok(ids.includes(b.entry.id));assert.ok(ids.includes(latest.entry.id));
}));
historyTest("history: refuses eviction of sole baseline to fit partial or other scope",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxSnapshots:1});const a=await h.save(fixture(1000));
  await assert.rejects(h.save(fixture(2000,{status:"partial",coverage:{issueCount:1}})),code("retention-protects-baselines"));
  await assert.rejects(h.save(fixture(2000,{scope:{id:"other"}})),code("retention-protects-baselines"));
  assert.deepEqual((await h.list()).entries.map(e=>e.id),[a.entry.id]);
  const next=await h.save(fixture(2000));assert.deepEqual(next.evicted,[a.entry.id]);
}));
historyTest("history: byte reserve bounds total, oversized object never replaces previous record",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxBytes:2400,maxObjectBytes:1000,maxSnapshots:20,maxInflatedBytes:8192});
  let prev,evicted=0;
  for(let i=1;i<=8;i++){prev=await h.save(fixture(i*1000));evicted+=prev.evicted.length;assert.ok((await h.list()).managedBytes<=1400);}
  assert.ok(evicted>0);
  const large=snap(Array.from({length:80},(_,i)=>file(randomBytes(24).toString("hex"),"f"+i,40)),{at:12000});
  await assert.rejects(h.save(large),e=>["compressed-limit","inflated-limit"].includes(e.code));
  assert.ok((await h.list()).entries.some(x=>x.id===prev.entry.id));
}));
historyTest("history: corruption, digest mismatch, invalid format and inflated cap do not hide good records",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxInflatedBytes:4096});
  const good=await h.save(fixture(1000)),bad=await h.save(fixture(2000));
  await fs.writeFile(rec(h,bad.entry.id),"damaged gzip");
  const wrong="1".repeat(64);await fs.writeFile(rec(h,wrong),gzipSync("different"));
  const put=async b=>{const id=createHash("sha256").update(b).digest("hex");await fs.writeFile(rec(h,id),gzipSync(b));return id;};
  const version=await put(Buffer.from(JSON.stringify({schema:"unknown",snapshot:{},origin:{}})));
  const bomb=await put(Buffer.alloc(10000,65));
  const list=await h.list(),issues=new Map(list.issues.map(x=>[x.id,x.code]));
  assert.equal(issues.get(bad.entry.id),"invalid-gzip");assert.equal(issues.get(wrong),"digest-mismatch");
  assert.equal(issues.get(version),"unsupported-history-version");assert.equal(issues.get(bomb),"inflated-limit");
  assert.equal((await h.baselineFor(fixture(3000))).baseline.entry.id,good.entry.id);
  await assert.rejects(h.save(fixture(2000)),code("existing-record-corrupt"));
  await h.save(fixture(3000));assert.equal(await fs.readFile(rec(h,bad.entry.id),"utf8"),"damaged gzip");
}));
historyTest("history: prospective scope guard and store containment",()=>owned(async(parent,root,base)=>{
  await assert.rejects(assertHistoryScope(parent,parent),code("scope-overlaps-history"));
  await assert.rejects(assertHistoryScope(parent,base),code("scope-overlaps-history"));
  await assert.rejects(fs.stat(path.join(parent,STORE_DIR)),code("ENOENT"));
  await assertHistoryScope(parent,root);
  const h=await openHistory(parent);
  await assert.rejects(h.assertScope(h.rootPath),code("scope-overlaps-history"));
  await assert.rejects(h.save(fixture(1000),{rootPath:parent}),code("scope-overlaps-history"));
  const sibling=path.join(parent,STORE_DIR+"-other");await fs.mkdir(sibling);await h.assertScope(sibling);
  assert.equal((await h.list()).entries.length,0);
}));
historyTest("history: refuses unowned directories, junctions and replacement root",()=>owned(async(parent,root,base)=>{
  const store=path.join(parent,STORE_DIR);
  await fs.mkdir(store);await fs.writeFile(path.join(store,"unowned.txt"),"untouched");
  await assert.rejects(openHistory(parent),code("unowned-store"));
  assert.equal(await fs.readFile(path.join(store,"unowned.txt"),"utf8"),"untouched");
  await fs.rm(store,{recursive:true});
  await fs.symlink(root,store,win?"junction":"dir");
  try{await assert.rejects(openHistory(parent),code("unsafe-directory"));}finally{await (win?fs.rmdir(store):fs.unlink(store));}
  assert.deepEqual(await fs.readdir(root),[]);
  const h=await openHistory(parent);await fs.rename(h.rootPath,path.join(base,"old-store"));
  await fs.mkdir(h.rootPath);await assert.rejects(h.save(fixture(1000)),code("directory-changed"));
  assert.deepEqual(await fs.readdir(h.rootPath),[]);
}));
historyTest("history: hardlink and unknown entries fail closed, outside target untouched",()=>owned(async(parent,root)=>{
  const h=await openHistory(parent),outside=path.join(root,"outside.bin");
  await fs.writeFile(outside,"do not touch");
  const linked=rec(h,"2".repeat(64));await fs.link(outside,linked);
  assert.equal((await h.list()).issues[0].code,"unsafe-file");
  await assert.rejects(h.save(fixture(1000)),code("unsafe-store-entries"));
  assert.equal(await fs.readFile(outside,"utf8"),"do not touch");await fs.unlink(linked);
  const unknown=path.join(h.rootPath,"other.txt");await fs.writeFile(unknown,"untouched");
  await assert.rejects(h.save(fixture(1000)),code("unsafe-store-entries"));
  assert.equal(await fs.readFile(unknown,"utf8"),"untouched");
}));
historyTest("history: native provenance required and exact, invalid IDs rejected",()=>owned(async(parent,root)=>{
  const h=await openHistory(parent),s=fixture(2000,{scope:{source:"native",policy:"windows-ntfs-test"}});
  await assert.rejects(h.save(s,{rootPath:root}),code("invalid-provenance"));
  const origin={adapter:s.scope.policy,observedFrom:"win32-handle-metadata",filesystem:"NTFS",startedAtMs:1000,finishedAtMs:2000,issues:{}};
  await assert.rejects(h.save(s,{rootPath:root,provenance:{...origin,issues:{reparse:1}}}),code("invalid-provenance"));
  const a=await h.save(s,{rootPath:root,provenance:origin});
  assert.deepEqual((await h.load(a.entry.id)).origin.provenance,origin);
  await assert.rejects(h.load("../outside"),code("invalid-history-id"));
}));
historyTest("history: process crash after staging leaves previous snapshot intact",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxSnapshots:2});const a=await h.save(fixture(1000));
  const c=child(parent,2000,"staged","crash"),exit=await c.exit;assert.equal(exit.code,86,exit.err);
  const l=await h.list();assert.equal(l.entries.length,1);assert.equal(l.stagedCount,1);assert.equal(l.entries[0].id,a.entry.id);
  await h.save(fixture(3000));const after=await h.list();assert.equal(after.stagedCount,0);assert.equal(after.entries.length,2);
}));
historyTest("history: crash after publication recovers retention without losing latest baseline",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxSnapshots:2});await h.save(fixture(1000));await h.save(fixture(2000));
  const c=child(parent,3000,"published","crash"),exit=await c.exit;assert.equal(exit.code,86,exit.err);
  const l=await h.list();assert.equal(l.entries.length,3);assert.equal(l.retentionPending,true);
  assert.equal((await h.baselineFor(fixture(4000))).baseline.entry.takenAtMs,3000);
  await h.save(fixture(4000));const after=await h.list();assert.equal(after.entries.length,2);assert.equal(after.retentionPending,false);
  assert.deepEqual(after.entries.map(x=>x.takenAtMs),[4000,3000]);
}));
historyTest("history: simultaneous independent writer fails busy; lock released on exit",()=>owned(async(parent)=>{
  const h=await openHistory(parent,{maxSnapshots:2});await h.save(fixture(1000));
  const c=child(parent,2000,"staged","hold");
  const msg=new Promise((resolve,reject)=>{c.p.once("message",resolve);c.exit.then(x=>reject(Error("child exited: "+x.code+" "+x.err)));});
  assert.equal(await msg,"locked");
  await assert.rejects(h.list(),code("history-busy"));
  const exit=await c.exit;assert.equal(exit.code,0,exit.err);assert.equal((await h.list()).entries.length,2);
}));
