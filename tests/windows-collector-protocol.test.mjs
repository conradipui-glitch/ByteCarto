import test from "node:test";
import assert from "node:assert/strict";
import { NativeProtocol, NativeScanError, checkScope, collectWindows, summarizeWindows } from "../src/native/windows-collector.mjs";
import { Kind } from "../src/core/snapshot.ts";
const identity=n=>"0000000000000001:"+n.toString(16).padStart(32,"0")+":123";
const name=s=>Buffer.from(s,"utf16le").toString("base64");
const row=(p,k,n,id,size=0,links="-",alloc="-")=>["R",p,k,name(n),size,123,id??"-",links,alloc].join("\t");
const header="H\t"+identity(1)+"\t1000";
const root=row(-1,Kind.dir,"",identity(1));
const footer=(status,count,issues=0,cap=0,links=0)=>["F",status,issues,cap,links,2000,count].join("\t");
const decoder=(lines,opts={})=>{const d=new NativeProtocol(opts);for(const l of lines)d.accept(l);return d;};
const rejects=(fn,code)=>assert.throws(fn,e=>e instanceof NativeScanError&&(!code||e.code===code));
test("scope: only explicit absolute local folder syntax; no implicit drive/root/ADS/device or traversal",()=>{
  assert.equal(checkScope("C:\\Users\\A & B\\Кэш"),"C:\\Users\\A & B\\Кэш");
  for(const p of ["", "C:\\", "C:foo", "a", "\\\\server\\share", "\\\\?\\C:\\folder", "C:/abc","C:\\foo\\..\\bar","C:\\foo:bar","C:\\a\\","C:\\a.","C:\\a ","C:\\a\\\\b","C:\\a?"])rejects(()=>checkScope(p),"invalid-scope");
});
test("canonical preorder, exact UTF-16 names and aggregate accounting",()=>{
  const x=decoder([header,root,row(0,0,"z",identity(2)),row(1,1,"тест🌲.txt",identity(3),100,1,4096),row(0,1,"A",identity(4),20,1,0),footer("complete",4)]).finish();
  assert.deepEqual(x.snapshot.names,["","A","z","тест🌲.txt"]);assert.deepEqual([...x.snapshot.parent],[-1,0,0,2]);
  const s=summarizeWindows(x);assert.equal(s.metrics.apparentBytes,120);assert.equal(s.metrics.allocatedBytes,4096);
  assert.doesNotMatch(JSON.stringify(s),/тест|0000000000000001|rootIdentity|startedAtMs/);
});
test("header identity root and same-volume metadata enforced",()=>{
  rejects(()=>decoder([header,row(-1,0,"",identity(2))]),"invalid-helper-record");
  const other="0000000000000002:"+identity(2).split(":")[1]+":123";
  rejects(()=>decoder([header,root,row(0,1,"x",other,1,1,4096)]),"invalid-helper-record");
});
test("skip link / inaccessible entries with explicit partial coverage",()=>{
  const r=decoder([header,root,row(0,2,"junction",null),row(0,3,"denied",null),"I\treparse\t1","I\taccess-denied\t1",footer("partial",3,2,0,1)]).finish();
  assert.equal(r.snapshot.status,"partial");assert.equal(r.snapshot.coverage.skippedLinks,1);assert.equal(r.provenance.issues["access-denied"],1);assert.equal(summarizeWindows(r).metrics.allocatedBytes,null);
});
test("offline-only exclusions never become a complete snapshot",()=>{
  const x=decoder([header,root,row(0,3,"cloud",null),"I\toffline-or-recall\t1",footer("partial",2,1)]).finish();
  assert.equal(x.snapshot.status,"partial");assert.equal(summarizeWindows(x).metrics.uniqueLogicalBytes,null);
});
test("cap and cooperative cancellation retain bounded observed rows",()=>{
  const partial=decoder([header,root,"I\tentry-limit\t1",footer("partial",1,1,1)],{maxEntries:1}).finish();
  assert.equal(partial.snapshot.coverage.limitHit,true);
  const c=decoder([header,root,footer("cancelled",1)]).finish();assert.equal(c.snapshot.status,"cancelled");
  assert.equal(decoder([header,root,footer("complete",1)]).finish({aborted:true}).snapshot.status,"cancelled");
});
test("conflicting hardlink samples block authoritative baseline",()=>{
  const x=decoder([header,root,row(0,1,"a",identity(2),100,2,4096),row(0,1,"b",identity(2),101,2,4096),footer("complete",3)]).finish();
  assert.equal(x.snapshot.status,"partial");assert.equal(x.provenance.issues["inconsistent-file-identity"],1);
});
test("exact same-ID aliases count apparent per name and physical once",()=>{
  const x=decoder([header,root,row(0,1,"a",identity(2),100,3,4096),row(0,1,"b",identity(2),100,3,4096),footer("complete",3)]).finish();
  const r=summarizeWindows(x).metrics;assert.equal(r.apparentBytes,200);assert.equal(r.uniqueLogicalBytes,100);assert.equal(r.allocatedBytes,4096);assert.equal(r.externalAllocatedBytes,4096);
});
test("case-fold duplicate fails closed",()=>rejects(()=>decoder([header,root,row(0,1,"a",identity(2),1,1,0),row(0,1,"A",identity(3),1,1,0),footer("complete",3)]).finish(),"snapshot-validation-failed"));
test("malformed rows rejected before normalization",()=>{
  for(const l of [row(3,1,"a",identity(2),1,1,0),row(0,1,"..",identity(2),1,1,0),row(0,1,"a/b",identity(2),1,1,0),row(0,1,"a",identity(2),1,"-",0),row(0,2,"x",null,10),row(0,1,"a",identity(2),-1,1,0),row(0,1,"a",identity(2),2,0,0),row(0,1,"a",identity(2),2,1,"-"),"R\t0\t1\t!bad\t0\t0\t-\t-\t-"])rejects(()=>decoder([header,root,l]),"invalid-helper-record");
});
test("bad footer, count, coverage, truncation and error reject",()=>{
  for(const lines of [[header,root], [header,root,footer("complete",2)], [header,root,"I\treparse\t1",footer("complete",1,1)], [header,root,footer("partial",1)], [header,root,footer("complete",1,0,0,1)]])rejects(()=>decoder(lines).finish());
  rejects(()=>decoder(["E\tunsupported-volume"]).finish({exitCode:2}),"unsupported-volume");
  rejects(()=>decoder([header,root,footer("complete",1)]).finish({exitCode:1}),"helper-incomplete");
});
test("bounds checked independent of helper",()=>{
  rejects(()=>decoder([header,root,row(0,1,"a",identity(2),0,1,0)],{maxEntries:1}));
  rejects(()=>decoder([header,root,row(0,0,"a",identity(2)),row(1,1,"b",identity(3),1,1,0)],{maxDepth:1}));
  rejects(()=>new NativeProtocol({maxEntries:1_000_000}),"invalid-limits");
});
test("fixed reasons only; no raw path or error injection",()=>{
  rejects(()=>decoder([header,root,"I\tC:\\personal\\secret\t1"]),"invalid-helper-record");
  rejects(()=>decoder(["E\tprivate-path"]),"invalid-helper-record");
});
test("non-Windows refuses before spawning", {skip:process.platform==="win32"},async()=>{
  await assert.rejects(collectWindows("C:\\example"),e=>e.code==="windows-required");
});
