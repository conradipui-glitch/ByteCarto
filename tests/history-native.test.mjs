import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { openHistory } from "../src/history/snapshot-history.mjs";
import { collectWindows } from "../src/native/windows-collector.mjs";
import { compareSnapshots } from "../src/core/delta.ts";
const exec=promisify(execFile);
test("real NTFS history: independent captures survive reopen, rename + growth, partial never supersedes", {skip:process.platform!=="win32",timeout:120_000},async()=>{
  const base=await fs.mkdtemp(path.join(os.tmpdir(),"bytecarto-p15-native-owned-"));
  const parent=path.join(base,"appdata"),root=path.join(base,"scope");
  await fs.mkdir(parent);await fs.mkdir(root);
  const cli=async(...args)=>JSON.parse((await exec(process.execPath,["--experimental-strip-types",fileURLToPath(new URL("../scripts/history-windows.mjs",import.meta.url)),...args],{windowsHide:true,timeout:80_000})).stdout);
  try{
    await fs.writeFile(path.join(root,"private-first.bin"),Buffer.alloc(4096,7));
    const a=await cli("capture",parent,root);assert.equal(a.saved.entry.status,"complete");assert.equal(a.comparison.comparable,false);
    await fs.rename(path.join(root,"private-first.bin"),path.join(root,"private-moved.bin"));
    await fs.truncate(path.join(root,"private-moved.bin"),8192);
    const b=await cli("capture",parent,root);assert.equal(b.saved.entry.status,"complete");assert.equal(b.comparison.comparable,true);assert.equal(b.comparison.delta.apparentBytes,4096);
    const h=await openHistory(parent);
    const old=await h.load(a.saved.entry.id),current=await h.load(b.saved.entry.id);
    assert.ok(compareSnapshots(old.snapshot,current.snapshot).changes.some(x=>x.kind==="renamed"||x.kind==="moved"));
    const partial=await collectWindows(root,{maxEntries:1});assert.equal(partial.snapshot.status,"partial");
    await h.save(partial.snapshot,{rootPath:root,provenance:partial.provenance});
    const later=await collectWindows(root);assert.equal(later.snapshot.status,"complete");
    const reopen=await openHistory(parent);assert.equal((await reopen.baselineFor(later.snapshot)).baseline.entry.id,b.saved.entry.id);
    const l=await cli("list",parent);assert.equal(l.entries.length,3);assert.ok(!JSON.stringify(l).includes("private-"));assert.ok(!JSON.stringify(l).includes(root));
  }finally{await fs.rm(base,{recursive:true,force:true});}
});
