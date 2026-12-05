import test from "node:test";
import assert from "node:assert/strict";
import { Kind, buildIndex } from "../src/core/snapshot.ts";
import { classifySnapshot, exportClassification, RULE_REGISTRY } from "../src/core/classification.ts";
import { specimen, exampleEntries } from "./classification-fixture.mjs";
const classify=(entries,options)=>classifySnapshot(specimen(entries,options));
const one=(p,options)=>classify([[p,123]],options).report.groups[0];
function verify(entries,options){
  const s=specimen(entries,options),x=classifySnapshot(s),r=x.report;
  assert.equal(r.total.apparentBytes,buildIndex(s).apparentBytes[0]);
  assert.equal(r.total.files+r.excluded.directories+r.excluded.links+r.excluded.other,s.count);
  assert.equal(r.groups.reduce((n,g)=>n+g.files,0),r.total.files);
  assert.equal(r.groups.reduce((n,g)=>n+g.apparentBytes,0),r.total.apparentBytes);
  for(const [index,g] of r.groups.entries()){
    const ordinals=Array.from(x.groupIndex).flatMap((v,i)=>v===index?[i]:[]);
    assert.equal(ordinals.length,g.files);
    assert.equal(ordinals.reduce((n,i)=>n+s.size[i],0),g.apparentBytes);
    assert.equal(Object.values(g.modified).reduce((n,b)=>n+b.files,0),g.files);
    assert.equal(Object.values(g.modified).reduce((n,b)=>n+b.apparentBytes,0),g.apparentBytes);
  }
  return x;
}
test("synthetic application corpus conserves bytes, files and age buckets",()=>verify(exampleEntries));
test("Codex cache convention, not a confirmed owner or safe deletion",()=>{
  const g=one(".codex/cache/chunk.bin");assert.equal(g.owner,"codex");assert.equal(g.purpose,"cache-candidate");
  assert.equal(g.confidence,"convention");assert.equal(g.advice,"inspect-app-maintenance");assert.equal(g.uncertainty,"path-only");
});
test("Codex and Claude conversations remain protected",()=>{
  for(const p of [".codex/sessions/txt.jsonl",".claude/projects/txt.jsonl",".codex/history.jsonl"]){
    const g=one(p);assert.equal(g.purpose,"protected");assert.equal(g.advice,"preserve");
  }
});
test("Hugging Face model hub isn't generic junk cache",()=>{
  const g=one(".cache/huggingface/hub/model.safetensors");assert.equal(g.owner,"huggingface");
  assert.equal(g.purpose,"model-artifact-candidate");assert.ok(g.evidence.includes("purpose.dot-cache"));
});
test("Ollama blobs require model storage review",()=>{const g=one(".ollama/models/blobs/a");assert.equal(g.owner,"ollama");assert.equal(g.purpose,"model-artifact-candidate")});
test("Git internal storage is protected",()=>{const g=one("repo/.git/objects/blob");assert.equal(g.owner,"git");assert.equal(g.purpose,"protected");assert.equal(g.advice,"preserve")});
test("dependency and version candidates do not prove unused data",()=>{
  assert.equal(one("repo/node_modules/a/index.js").advice,"review-dependencies");
  const g=one("app/1.2.3/runner.exe");assert.equal(g.purpose,"version-candidate");assert.equal(g.confidence,"tentative");
});
test("Yandex downloads and cache distinct, ordinary downloads unknown",()=>{
  assert.equal(one("YandexMusic/Offline/song.mp3").purpose,"offline-content-candidate");
  assert.equal(one("Yandex Music/Downloads/song.mp3").purpose,"offline-content-candidate");
  assert.equal(one("YandexMusic/Cache/song.mp3").purpose,"cache-candidate");
  assert.equal(one("Downloads/random.zip").purpose,"unknown");
});
test("Perplexity cache convention, account storage protected",()=>{
  assert.equal(one("Perplexity/Cache/data").owner,"perplexity");
  assert.equal(one("Perplexity/IndexedDB/data").purpose,"protected");
});
test("segment boundaries and leaf names cannot fabricate an application",()=>{
  for(const path of ["my.codex/cache/a","PerplexityBackup/Cache/a","fake-node_modules/a","a/Perplexity","mycache/a"])
    assert.equal(one(path).owner,"unknown");
  assert.equal(one("mycache/a").purpose,"unknown");
  assert.equal(one("fake-node_modules/a").purpose,"unknown");
});
test("case semantics distinct; protection errs on conservative side",()=>{
  assert.equal(one(".CODEX/CACHE/a").owner,"codex");
  assert.equal(one(".CODEX/CACHE/a",{caseMode:"sensitive"}).owner,"unknown");
  assert.equal(one(".CODEX/CACHE/a",{caseMode:"sensitive"}).purpose,"unknown");
  assert.equal(one("CONFIG/a",{caseMode:"sensitive"}).purpose,"protected");
});
test("mixed owners are ambiguous even when one cache path matches",()=>{
  const g=one(".codex/.claude/cache/a");assert.equal(g.owner,"ambiguous");assert.equal(g.purpose,"ambiguous");
  assert.equal(g.confidence,"conflicting");assert.equal(g.advice,"investigate");
});
test("mixed purposes are ambiguous, not silently prioritized",()=>{
  const g=one("project/node_modules/cache/a");assert.equal(g.purpose,"ambiguous");assert.equal(g.confidence,"conflicting");
  assert.equal(one("cache/model.safetensors").purpose,"ambiguous");
});
test("protection wins over cache, model, version and owner conflicts",()=>{
  for(const path of ["Windows/Temp/a","cache/auth.json","cache/id_rsa","cache/.env.local","cache/model.key","cache/config.json","Documents/cache/a","Program Files/1.2.3/a","cache/package-lock.json",".codex/.claude/sessions/a"]){
    const g=one(path);assert.equal(g.purpose,"protected",path);assert.equal(g.advice,"preserve");
  }
});
test("unknown owner with known media extension is tentative",()=>{
  const g=one("PRIVATE/photo.JPG");assert.equal(g.owner,"unknown");assert.equal(g.purpose,"media-candidate");assert.equal(g.confidence,"tentative");
  const h=one("mystery/item");assert.equal(h.purpose,"unknown");assert.equal(h.confidence,"unknown");assert.equal(h.advice,"investigate");
});
test("root name and outside ancestry never inferred from scope ID",()=>{
  const s=specimen([["blobs/unknown",4]]);
  const r=classifySnapshot({...s,scope:{...s.scope,id:".ollama/models"}}).report;
  assert.equal(r.groups[0].owner,"unknown");assert.equal(r.groups[0].purpose,"unknown");
});
test("non-files excluded; root only produces empty groups",()=>{
  const x=verify([["a",0,10,Kind.dir],["b",0,10,Kind.link],["c",0,10,Kind.other]]);
  assert.deepEqual(x.report.excluded,{directories:2,links:1,other:1});assert.deepEqual([...x.groupIndex],[-1,-1,-1,-1]);
  assert.equal(verify([]).report.groups.length,0);
});
test("partial/cancelled/failed/browser reports preserve coverage",()=>{
  for(const status of ["partial","cancelled","failed"]){
    const r=verify([["cache/a",100]],{status}).report;assert.equal(r.status,status);assert.equal(r.coverage.complete,false);
    assert.equal(r.deletionEligibility,"not-assessed");assert.equal(r.reclaimableBytes,null);assert.equal(r.modelUsed,false);
  }
  assert.equal(verify([["a",100]],{source:"browser-observed",status:"partial"}).report.coverage.source,"browser-observed");
});
test("modification age boundaries and future/zero explicit",()=>{
  const g=verify([[ "cache/a",1,0],["cache/b",2,29],["cache/c",4,30],["cache/d",8,89],["cache/e",16,90],["cache/f",32,-1],["cache/g",64,null]]).report.groups[0];
  assert.deepEqual(g.modified,{unknownOrFuture:{files:2,apparentBytes:96},under30Days:{files:2,apparentBytes:3},days30To89:{files:2,apparentBytes:12},days90Plus:{files:1,apparentBytes:16}});
});
test("redacted report only fixed evidence and aggregate numbers, deterministic",()=>{
  const s=specimen(exampleEntries),a=classifySnapshot(s),b=classifySnapshot(s);
  const json=exportClassification(a);
  assert.equal(json,exportClassification(b));assert.doesNotMatch(json,/SECRET|conversation\.jsonl|chunk\.bin|groupIndex|rootIdentity|mtimeMs|takenAtMs/);
  const r=JSON.parse(json);assert.equal(r.metric,"observed-apparent-bytes");assert.equal(r.modelUsed,false);
  assert.equal(r.reclaimableBytes,null);assert.equal(r.ageBasis,"modification-time-not-access-time");
});
test("registry immutable, evidence IDs not influenced by input names",()=>{
  assert.ok(Object.isFrozen(RULE_REGISTRY));assert.ok(RULE_REGISTRY.every(r=>Object.isFrozen(r)&&Object.isFrozen(r.segments)));
  const g=one("SECRET/cache/SECRET.txt");assert.ok(g.evidence.every(id=>id.startsWith("purpose.")));assert.doesNotMatch(JSON.stringify(g),/SECRET/);
});
test("shared identity counts apparent bytes, not unique/reclaimable",()=>{
  const s=specimen([["cache/a",99],["cache/b",99]]);
  const r=classifySnapshot({...s,fileId:["root","dir","same","same"]}).report;assert.equal(r.total.apparentBytes,198);assert.equal(r.reclaimableBytes,null);
});
test("seeded mixed trees conserve totals and match deterministic replay",()=>{
  let seed=42;const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8);
  const roots=[".codex/cache",".claude/projects","random","node_modules",".ollama/models","Perplexity/Cache","Windows/Temp","YandexMusic/Offline"];
  for(let run=0;run<25;run++){
    const entries=Array.from({length:80},(_,i)=>[`base-${rnd()%4}/${roots[rnd()%roots.length]}/file-${i}.bin`,rnd()%100000,rnd()%400-20]);
    const a=verify(entries);assert.equal(exportClassification(a),exportClassification(classify(entries.reverse())));
  }
});
