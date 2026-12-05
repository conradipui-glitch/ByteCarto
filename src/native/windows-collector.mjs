/** P1.4 adapter. Only the bundled metadata helper is launched; path never enters a shell.
 * A private, bounded stream is normalized into the existing strict SnapshotV1.
 * No disk inventory is persisted, returned in progress events or printed by default.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { win32 as path } from "node:path";
import { VERSION, Kind, DEFAULT_LIMITS, validateSnapshot } from "../core/snapshot.ts";
import { accountSnapshot } from "../core/delta.ts";
import { classifySnapshot } from "../core/classification.ts";
export const NATIVE_POLICY="ntfs-guarded-handle-relative-v1";
const REASONS=new Set(["invalid-scope","invalid-limits","unsupported-volume","unsupported-name",
  "reparse","reparse-race","offline-or-recall","unsupported-attribute","access-denied",
  "sharing-violation","disappeared","metadata-unavailable","identity-unavailable","metadata-out-of-range",
  "totals-out-of-range","changed-during-scan","case-sensitive-directory","not-local-directory",
  "invalid-directory-record","entry-limit","depth-limit","root-changed","helper-failed"]);
const ID=/^[0-9a-f]{16}:[0-9a-f]{32}:[0-9]{1,19}$/;
export class NativeScanError extends Error {
  constructor(code){super("Windows metadata scan: "+code);this.name="NativeScanError";this.code=code;}
}
const fail=code=>{throw new NativeScanError(code)};
const int=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>{
  if(typeof v!=="string"||! /^(?:0|[1-9][0-9]*|-1)$/.test(v))fail("invalid-helper-record");
  const x=Number(v);
  if(!Number.isSafeInteger(x)||x<min||x>max)fail("invalid-helper-record");
  return x;
};
function option(v,min,max){if(!Number.isSafeInteger(v)||v<min||v>max)fail("invalid-limits");return v;}
export function checkScope(root){
  if(typeof root!=="string"||root.length>32760||! /^[A-Za-z]:\\[^\\]/u.test(root))fail("invalid-scope");
  const parts=root.slice(3).split("\\");
  if(parts.length>128||parts.some(s=>!s||s==="."||s===".."||s.length>255||/[\\/:*?"<>|\u0000-\u001f]/u.test(s)||/[. ]$/u.test(s)))fail("invalid-scope");
  // No normalization that might silently turn a different path into the requested scope.
  return root;
}
function decodeName(b64){
  if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(b64))fail("invalid-helper-record");
  const b=Buffer.from(b64,"base64");
  if(b.length%2||b.toString("base64")!==b64)fail("invalid-helper-record");
  return b.toString("utf16le");
}
/** Strict private protocol decoder, also unit-tested without Windows. */
export class NativeProtocol {
  constructor({maxEntries=DEFAULT_LIMITS.maxEntries,maxDepth=DEFAULT_LIMITS.maxDepth}={}){
    this.maxEntries=option(maxEntries,1,DEFAULT_LIMITS.maxEntries);this.maxDepth=option(maxDepth,1,DEFAULT_LIMITS.maxDepth);
    this.rows=[];this.header=null;this.footer=null;this.error=null;this.reasons=Object.create(null);this.textUnits=0;this.bytes=0;this.lastProgress=0;
  }
  accept(line){
    if(typeof line!=="string"||line.length>4096||this.footer||this.error)fail("invalid-helper-record");
    const a=line.split("\t");
    switch(a[0]){
      case "E":
        if(a.length!==2||!REASONS.has(a[1]))fail("invalid-helper-record");
        this.error=a[1];return;
      case "H":
        if(a.length!==3||this.header||!ID.test(a[1]))fail("invalid-helper-record");
        this.header={id:a[1],startedAtMs:int(a[2])};return;
      case "R":{
        if(a.length!==9||!this.header||Object.keys(this.reasons).length||this.rows.length>=this.maxEntries)fail("invalid-helper-record");
        const i=this.rows.length,p=int(a[1],-1,i-1),k=int(a[2],0,3),name=decodeName(a[3]),size=int(a[4]),mtime=int(a[5]),id=a[6]==="-"?null:a[6],links=a[7]==="-"?null:int(a[7],1),allocated=a[8]==="-"?null:int(a[8]);
        if((i===0&&(p!==-1||k!==Kind.dir||name!==""||id!==this.header.id))||(i>0&&(p<0||this.rows[p].k!==Kind.dir||!name||name.length>255||name==="."||name===".."||/[\\/:\u0000-\u001f]/u.test(name))))fail("invalid-helper-record");
        const depth=i===0?0:this.rows[p].depth+1;
        if(depth>this.maxDepth||(id!==null&&!ID.test(id))||
          ((k===Kind.dir||k===Kind.file)&&(!id||id.slice(0,16)!==this.header.id.slice(0,16)))||
          (k===Kind.file?(links===null||allocated===null):(size!==0||links!==null||allocated!==null))||
          ((k===Kind.link||k===Kind.other)&&id!==null))fail("invalid-helper-record");
        this.textUnits+=name.length+(id?.length??0);this.bytes+=size;
        if(this.textUnits>DEFAULT_LIMITS.maxTextUnits||!Number.isSafeInteger(this.bytes))fail("snapshot-budget-exceeded");
        this.rows.push({p,k,name,size,mtime,id,links,allocated,depth});
        return;
      }
      case "I":
        if(a.length!==3||!this.header||!REASONS.has(a[1])||Object.hasOwn(this.reasons,a[1]))fail("invalid-helper-record");
        this.reasons[a[1]]=int(a[2],1);return;
      case "F":
        if(a.length!==7||!this.header||!["complete","partial","cancelled"].includes(a[1])||!["0","1"].includes(a[3]))fail("invalid-helper-record");
        this.footer={status:a[1],issueCount:int(a[2]),limitHit:a[3]==="1",skippedLinks:int(a[4]),finishedAtMs:int(a[5]),count:int(a[6],1,this.maxEntries)};
        return;
      default:fail("invalid-helper-record");
    }
  }
  finish({exitCode=0,aborted=false}={}){
    if(this.error)fail(this.error);
    const h=this.header,f=this.footer;
    if(exitCode!==0||!h||!f||!this.rows.length||f.count!==this.rows.length||f.finishedAtMs<h.startedAtMs)fail("helper-incomplete");
    const issueTotal=Object.values(this.reasons).reduce((a,b)=>a+b,0);
    if(issueTotal!==f.issueCount||f.skippedLinks!==this.rows.filter(r=>r.k===Kind.link).length||
      (f.status==="complete"&&(f.issueCount!==0||f.limitHit||f.skippedLinks!==0))||
      (f.status==="partial"&&f.issueCount===0&&!f.limitHit))fail("invalid-helper-record");
    // NTFS enumeration order is not our JS canonical collation. Sort only siblings,
    // then emit preorder once. A case-fold collision fails closed via validation.
    const children=new Map();
    for(let i=1;i<this.rows.length;i++){const p=this.rows[i].p;if(!children.has(p))children.set(p,[]);children.get(p).push(i);}
    for(const a of children.values())a.sort((x,y)=>{
      const xk=this.rows[x].name.toLowerCase(),yk=this.rows[y].name.toLowerCase();
      return xk<yk?-1:xk>yk?1:0;
    });
    const raw={schema:VERSION,scope:{id:"ntfs:"+h.id,rootIdentity:h.id,policy:NATIVE_POLICY,source:"native",caseMode:"insensitive"},
      status:aborted?"cancelled":f.status,takenAtMs:f.finishedAtMs,
      capabilities:{fileIds:true,allocated:true,linkCounts:true,accessErrors:true},
      coverage:{issueCount:f.issueCount,limitHit:f.limitHit,skippedLinks:f.skippedLinks},
      count:this.rows.length,names:[],parent:[],kind:[],size:[],mtimeMs:[],fileId:[],nlink:[],allocated:[]};
    const stack=[[0,-1]];
    while(stack.length){
      const [old,p]=stack.pop(),r=this.rows[old],i=raw.names.length;
      raw.names.push(r.name);raw.parent.push(p);raw.kind.push(r.k);raw.size.push(r.size);raw.mtimeMs.push(r.mtime);raw.fileId.push(r.id);raw.nlink.push(r.links);raw.allocated.push(r.allocated);
      const kids=children.get(old)??[];
      for(let j=kids.length-1;j>=0;j--)stack.push([kids[j],i]);
    }
    let snapshot;
    try{snapshot=validateSnapshot(raw,{maxEntries:this.maxEntries,maxDepth:this.maxDepth});}catch{fail("snapshot-validation-failed");}
    // Contradictory alias metadata is not an authoritative baseline.
    if(snapshot.status==="complete"&&accountSnapshot(snapshot).warnings.includes("inconsistent-file-identity")){
      this.reasons["inconsistent-file-identity"]=1;raw.status="partial";raw.coverage.issueCount++;
      snapshot=validateSnapshot(raw,{maxEntries:this.maxEntries,maxDepth:this.maxDepth});
    }
    return {snapshot,provenance:{adapter:NATIVE_POLICY,observedFrom:"win32-handle-metadata",filesystem:"NTFS",startedAtMs:h.startedAtMs,finishedAtMs:f.finishedAtMs,issues:{...this.reasons}}};
  }
}
export async function collectWindows(root,{maxEntries=DEFAULT_LIMITS.maxEntries,maxDepth=DEFAULT_LIMITS.maxDepth,timeoutMs=120000,signal,onProgress}={}){
  checkScope(root);
  option(timeoutMs,1000,600000);
  const decoder=new NativeProtocol({maxEntries,maxDepth});
  if(process.platform!=="win32")fail("windows-required");
  if(signal?.aborted)fail("cancelled-before-start");
  const script=fileURLToPath(new URL("./collect-windows.ps1",import.meta.url));
  const systemRoot=process.env.SystemRoot;
  if(!systemRoot)fail("powershell-unavailable");
  // No shell, no elevation, no ExecutionPolicy change. The bundled script obeys local policy.
  const exe=path.join(systemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,["-NoLogo","-NoProfile","-NonInteractive","-File",script],{
      windowsHide:true,stdio:["pipe","pipe","pipe"],env:{...process.env,BYTECARTO_SCAN_ROOT:root,BYTECARTO_MAX_ENTRIES:String(maxEntries),BYTECARTO_MAX_DEPTH:String(maxDepth)}});
    let buffer="",settled=false,aborted=false,abortTimer=null,timedOut=false,lastCount=0;
    function cleanup(){clearTimeout(timer);clearTimeout(abortTimer);signal?.removeEventListener("abort",cancel);}
    function rejectOnce(err){if(settled)return;settled=true;cleanup();child.kill();reject(err);}
    function cancel(){
      if(settled||aborted)return;aborted=true;
      child.stdin.write("cancel\n");
      abortTimer=setTimeout(()=>rejectOnce(new NativeScanError("cancelled-no-snapshot")),3000);
    }
    const timer=setTimeout(()=>{timedOut=true;rejectOnce(new NativeScanError("scan-timeout"));},timeoutMs);
    child.stdin.on("error",()=>{}); // child may finish before an abort arrives
    child.stderr.resume(); // do not expose raw private path/errors
    child.on("error",()=>rejectOnce(new NativeScanError("helper-unavailable")));
    child.stdout.on("data",chunk=>{
      if(settled)return;
      try{
        buffer+=chunk.toString("ascii");
        let nl;
        while((nl=buffer.indexOf("\n"))>=0){
          const line=buffer.slice(0,nl).replace(/\r$/,"");buffer=buffer.slice(nl+1);
          if(line)decoder.accept(line);
        }
        if(buffer.length>4096)fail("invalid-helper-record");
        if(onProgress&&decoder.rows.length!==lastCount){lastCount=decoder.rows.length;onProgress({entries:lastCount,observedApparentBytes:decoder.bytes});}
      }catch(e){rejectOnce(e instanceof NativeScanError?e:new NativeScanError("progress-callback-failed"));}
    });
    child.on("close",code=>{
      if(settled||timedOut)return;
      try{
        if(buffer.trim())decoder.accept(buffer.replace(/\r$/,""));
        const result=decoder.finish({exitCode:code,aborted});
        settled=true;cleanup();resolve(result);
      }catch(e){rejectOnce(e);}
    });
    signal?.addEventListener("abort",cancel,{once:true});
    if(signal?.aborted)cancel();
  });
}
/** Redacted output. The snapshot itself stays local/in-memory for later integration. */
export function summarizeWindows({snapshot,provenance}){
  const a=accountSnapshot(snapshot),c=classifySnapshot(snapshot).report;
  return {schema:"bytecarto.windows-observation/1",status:snapshot.status,coverage:snapshot.coverage,
    source:provenance.observedFrom,adapter:provenance.adapter,filesystem:provenance.filesystem,issues:provenance.issues,
    entries:snapshot.count,metrics:a.totals,warnings:a.warnings,classification:c};
}
