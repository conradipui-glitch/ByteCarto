import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {file,dir,link,snap} from "./delta-fixtures.mjs";
import {accountSnapshot,compareSnapshots,relativePath} from "../src/core/delta.ts";
const fileId=st=>st.ino>0n?[st.dev,st.ino,st.birthtimeNs].map(String).join(":"):null;
const allocation=st=>typeof st.blocks==="bigint"&&st.blocks>=0n?Number(st.blocks)*512:null;
/** Owned fixture metadata capture ONLY. This is not the eventual P1.4 collector. */
async function capture(root,at){
  const rs=await fs.lstat(root,{bigint:true});
  async function visit(abs){
    const out=[];
    for(const entry of await fs.readdir(abs,{withFileTypes:true})){
      const p=path.join(abs,entry.name),st=await fs.lstat(p,{bigint:true}),id=fileId(st);
      if(st.isSymbolicLink())out.push(link(entry.name,id));
      else if(st.isDirectory())out.push(dir(entry.name,id,await visit(p)));
      else if(st.isFile())out.push(file(entry.name,id,Number(st.size),allocation(st),Number(st.nlink)));
      else throw Error("unexpected object in owned fixture");
    }
    return out;
  }
  return snap(await visit(root),{at,scope:{id:"native-owned-fixture",rootIdentity:fileId(rs),source:"native",caseMode:process.platform==="win32"?"insensitive":"sensitive"}});
}
const verify=(r,n)=>{assert.equal(r.comparable,true);assert.equal(r.delta.apparentBytes,n);assert.equal(r.changeSum,n);assert.equal(r.changes.reduce((s,c)=>s+c.apparentDelta,0)+r.omittedDelta,n)};
test("actual owned filesystem: growth, ID rename, path reuse, hardlinks, external link and replaced root",async()=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),"bytecarto-p12-")),root=path.join(base,"scope");
  const put=async(rel,n)=>{const p=path.join(root,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,Buffer.alloc(n))};
  try{
    await put(".codex/runtime/trace.bin",32768);await put("old/cache.bin",16384);
    const a=await capture(root,1000);assert.equal(accountSnapshot(a).totals.apparentBytes,49152);
    await put(".codex/runtime/trace.bin",98304);await put(".git/worktrees/new.bin",32768);
    await fs.rename(path.join(root,"old"),path.join(root,"new"));
    const b=await capture(root,2000),r=compareSnapshots(a,b);verify(r,98304);
    assert.ok(r.changes.some(c=>c.kind==="moved"&&relativePath(a,c.beforeIndex)==="old"&&relativePath(b,c.afterIndex)==="new"));
    await fs.rename(path.join(root,"new"),path.join(root,"moved"));
    await put("moved/cache.bin",17408);await put("new/cache.bin",4096);
    const c=await capture(root,3000),s=compareSnapshots(b,c);verify(s,5120);
    assert.ok(s.changes.some(x=>x.kind==="moved"&&relativePath(b,x.beforeIndex)==="new"&&relativePath(c,x.afterIndex)==="moved"));
    await fs.mkdir(path.join(root,"alias"));
    await fs.link(path.join(root,"moved","cache.bin"),path.join(root,"alias","second.bin"));
    const z=await capture(root,4000),h=compareSnapshots(c,z);verify(h,17408);
    assert.equal(h.delta.uniqueLogicalBytes,0);
    if(h.delta.allocatedBytes!==null){assert.equal(h.delta.allocatedBytes,0);assert.ok(h.after.sharedAllocatedBytes>0)}
    await fs.link(path.join(root,"moved","cache.bin"),path.join(base,"outside.bin"));
    const e=await capture(root,5000),ex=compareSnapshots(z,e);verify(ex,0);
    if(ex.after.allocatedBytes!==null){assert.ok(ex.after.externalAllocatedBytes>0);assert.equal(ex.delta.allocatedBytes,0)}
    await fs.rename(root,path.join(base,"old-scope"));await put("fresh.bin",1024);
    const f=await capture(root,6000),replacement=compareSnapshots(e,f);
    assert.equal(replacement.comparable,false);assert.equal(replacement.reason,"root-identity-mismatch");
    console.log("OWNED_FIXTURE",JSON.stringify({platform:process.platform,firstBytes:49152,secondBytes:147456,delta:r.delta.apparentBytes,moveReuseDelta:s.delta.apparentBytes,hardlinkApparent:h.delta.apparentBytes,hardlinkUnique:h.delta.uniqueLogicalBytes,hardlinkAllocated:h.delta.allocatedBytes,externalAllocated:ex.after.externalAllocatedBytes,rootReplaced:replacement.reason}));
  }finally{await fs.rm(base,{recursive:true,force:true})}
});
