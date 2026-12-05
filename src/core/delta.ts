/**
 * Deterministic comparison and accounting, SnapshotV1.
 * Apparent = bytes per path. Unique/allocated = bytes per stable file identity.
 * Shared allocations belong to the LCA of in-scope alias parents.
 * External/shared are overlapping subsets, never an estimate of reclaimability.
 */
import { Kind, buildIndex, type Snapshot } from "./snapshot.ts";

export interface Metrics {
  apparentBytes: number;
  uniqueLogicalBytes: number|null;
  allocatedBytes: number|null;
  sharedAllocatedBytes: number|null;
  externalAllocatedBytes: number|null;
  internalOnlyAllocatedBytes: number|null;
  reclaimableBytes: null;
}
export interface Accounting {
  totals: Metrics;
  coverage: "complete"|"observed";
  warnings: string[];
  /** Direct attribution per node, not subtree sums: add at parents via fold. */
  uniqueAt: Float64Array|null;
  allocatedAt: Float64Array|null;
  sharedAt: Float64Array|null;
  externalAt: Float64Array|null;
}
interface Group { first:number; count:number; lca:number; size:number; allocation:number|null; links:number|null; inconsistent:boolean }
const sum=(v:Float64Array)=>{let n=0;for(const x of v)n+=x;return n};
const depths=(s:Snapshot)=>{const a=new Uint16Array(s.count);for(let i=1;i<s.count;i++)a[i]=a[s.parent[i]]+1;return a};
function lca(s:Snapshot,d:Uint16Array,a:number,b:number):number{
  while(d[a]>d[b])a=s.parent[a];
  while(d[b]>d[a])b=s.parent[b];
  while(a!==b){a=s.parent[a];b=s.parent[b]}
  return a;
}
function metricNull(apparent:number):Metrics{return {apparentBytes:apparent,uniqueLogicalBytes:null,allocatedBytes:null,sharedAllocatedBytes:null,externalAllocatedBytes:null,internalOnlyAllocatedBytes:null,reclaimableBytes:null}}
export function accountSnapshot(s:Snapshot):Accounting{
  const apparent=sum(s.size),totals=metricNull(apparent),warnings:string[]=[];
  const base={totals,coverage:(s.status==="complete"?"complete":"observed") as Accounting["coverage"],warnings,uniqueAt:null,allocatedAt:null,sharedAt:null,externalAt:null};
  // We do not present incomplete enumeration as measured physical coverage.
  if(s.status!=="complete"){warnings.push("incomplete-coverage");return base}
  const groups=new Map<string,Group>(),nonFiles=new Set<string>(),d=depths(s);
  let missingId=false,missingAlloc=false,missingLinks=false,conflict=false;
  for(let i=0;i<s.count;i++){
    const id=s.fileId[i];
    if(s.kind[i]!==Kind.file){
      if(id){if(groups.has(id)||nonFiles.has(id))conflict=true;nonFiles.add(id)}
      continue;
    }
    const a=s.allocatedKnown[i]?s.allocated[i]:null,n=s.nlink[i]||null;
    if(!id){missingId=true;continue}
    if(nonFiles.has(id))conflict=true;
    if(a===null)missingAlloc=true;if(n===null)missingLinks=true;
    const g=groups.get(id);
    if(!g){groups.set(id,{first:i,count:1,lca:s.parent[i],size:s.size[i],allocation:a,links:n,inconsistent:false});continue}
    g.count++;g.lca=lca(s,d,g.lca,s.parent[i]);
    if(g.size!==s.size[i]||(g.allocation!==null&&a!==null&&g.allocation!==a)||(g.links!==null&&n!==null&&g.links!==n))g.inconsistent=true;
    if(g.allocation===null&&a!==null)g.allocation=a;
    if(g.links===null&&n!==null)g.links=n;
  }
  for(const g of groups.values())if(g.inconsistent||(g.links!==null&&g.links<g.count))conflict=true;
  if(!s.capabilities.fileIds||missingId)warnings.push("missing-file-identity");
  if(conflict)warnings.push("inconsistent-file-identity");
  if(!s.capabilities.allocated||missingAlloc)warnings.push("missing-allocation");
  if(!s.capabilities.linkCounts||missingLinks)warnings.push("missing-link-count");
  if(!s.capabilities.fileIds||missingId||conflict)return base;
  const u=new Float64Array(s.count),a=new Float64Array(s.count),sh=new Float64Array(s.count),ext=new Float64Array(s.count);
  for(const g of groups.values()){
    const owner=g.count===1?g.first:g.lca;
    u[owner]+=g.size;if(g.allocation!==null){a[owner]+=g.allocation;
      if(g.count>1)sh[owner]+=g.allocation;
      if(g.links!==null&&g.links>g.count)ext[owner]+=g.allocation;
    }
  }
  totals.uniqueLogicalBytes=sum(u);
  const knownAlloc=s.capabilities.allocated&&!missingAlloc;
  const knownLinks=s.capabilities.linkCounts&&!missingLinks;
  if(knownAlloc){totals.allocatedBytes=sum(a);totals.sharedAllocatedBytes=sum(sh);
    if(knownLinks){totals.externalAllocatedBytes=sum(ext);totals.internalOnlyAllocatedBytes=totals.allocatedBytes-totals.externalAllocatedBytes}
  }
  return {...base,uniqueAt:u,allocatedAt:knownAlloc?a:null,sharedAt:knownAlloc?sh:null,externalAt:knownAlloc&&knownLinks?ext:null};
}
/** Roll direct attribution up exactly once; a shared allocation across branches stays at their LCA. */
export function subtreeMetric(s:Snapshot,at:Float64Array|null):Float64Array|null{
  if(!at)return null;
  const out=Float64Array.from(at);for(let i=s.count-1;i>0;i--)out[s.parent[i]]+=out[i];return out;
}
type ChangeKind="added"|"removed"|"grew"|"shrank"|"moved"|"renamed";
type MatchBasis="identity"|"path-only"|"same-identity-path"|"none";
export interface Change {kind:ChangeKind;beforeIndex:number|null;afterIndex:number|null;apparentDelta:number;basis:MatchBasis;sizeChanged:boolean}
type MetricDelta = Omit<Metrics,"apparentBytes"> & {apparentBytes:number|null};
export interface DiffResult {
  comparable:boolean;reason:string|null;
  before:Metrics;after:Metrics;delta:MetricDelta;
  beforeWarnings:string[];afterWarnings:string[];
  changes:Change[];changeCount:number;changeSum:number|null;detailTruncated:boolean;omittedDelta:number|null;
  counts:Record<ChangeKind,number>;
}
export type DiffOptions={maxDetails?:number};
const emptyCounts=():Record<ChangeKind,number>=>({added:0,removed:0,grew:0,shrank:0,moved:0,renamed:0});
function refuse(a:Snapshot,b:Snapshot):string|null{
  if(a.status!=="complete"||b.status!=="complete")return "incomplete-snapshot";
  if(a.schema!==b.schema)return "schema-mismatch";
  if(a.scope.id!==b.scope.id)return "scope-mismatch";
  if(!a.scope.rootIdentity||a.scope.rootIdentity!==b.scope.rootIdentity)return "root-identity-mismatch";
  if(a.scope.policy!==b.scope.policy||a.scope.source!==b.scope.source||a.scope.caseMode!==b.scope.caseMode)return "policy-or-source-mismatch";
  const keys=["fileIds","allocated","linkCounts","accessErrors"] as const;
  if(keys.some(k=>a.capabilities[k]!==b.capabilities[k]))return "capability-mismatch";
  if(b.takenAtMs<a.takenAtMs)return "chronology-mismatch";
  return null;
}
function metricDelta(a:Metrics,b:Metrics):MetricDelta{
  const diff=(x:number|null,y:number|null)=>x===null||y===null?null:y-x;
  return {apparentBytes:b.apparentBytes-a.apparentBytes,uniqueLogicalBytes:diff(a.uniqueLogicalBytes,b.uniqueLogicalBytes),allocatedBytes:diff(a.allocatedBytes,b.allocatedBytes),sharedAllocatedBytes:diff(a.sharedAllocatedBytes,b.sharedAllocatedBytes),externalAllocatedBytes:diff(a.externalAllocatedBytes,b.externalAllocatedBytes),internalOnlyAllocatedBytes:diff(a.internalOnlyAllocatedBytes,b.internalOnlyAllocatedBytes),reclaimableBytes:null};
}
const nullDelta:MetricDelta={apparentBytes:null,uniqueLogicalBytes:null,allocatedBytes:null,sharedAllocatedBytes:null,externalAllocatedBytes:null,internalOnlyAllocatedBytes:null,reclaimableBytes:null};
function ids(s:Snapshot):Map<string,number>{
  const m=new Map<string,number>();
  for(let i=0;i<s.count;i++){const id=s.fileId[i];if(id)m.set(id,m.has(id)?-1:i)}
  return m;
}
/** Total priority: abs byte change, then directory/file move/rename, then stable indices. */
const priority=(x:Change,y:Change)=>Math.abs(x.apparentDelta)-Math.abs(y.apparentDelta)||Number(x.kind==="moved"||x.kind==="renamed")-Number(y.kind==="moved"||y.kind==="renamed")||(y.afterIndex??-1)-(x.afterIndex??-1)||(y.beforeIndex??-1)-(x.beforeIndex??-1);
/** Bounded min-heap of high-priority detail rows. Counters and reconciliation include every row. */
class DetailHeap{
  readonly items:Change[]=[];
  readonly cap:number;
  constructor(cap:number){this.cap=cap}
  push(x:Change){const a=this.items;if(!this.cap)return;
    if(a.length<this.cap){let i=a.length;a.push(x);while(i>0){const p=(i-1)>>1;if(priority(a[i],a[p])>=0)break;[a[i],a[p]]=[a[p],a[i]];i=p}return}
    if(priority(x,a[0])<=0)return;a[0]=x;let i=0;
    while(true){let c=i*2+1;if(c>=a.length)break;if(c+1<a.length&&priority(a[c+1],a[c])<0)c++;if(priority(a[i],a[c])<=0)break;[a[i],a[c]]=[a[c],a[i]];i=c}
  }
  sorted(){return this.items.sort((a,b)=>priority(b,a))}
}
/** Compare complete compatible snapshots only. No path strings or content reads. */
export function compareSnapshots(a:Snapshot,b:Snapshot,opts:DiffOptions={}):DiffResult{
  const limit=opts.maxDetails??2000;
  if(!Number.isSafeInteger(limit)||limit<0||limit>50_000)throw new RangeError("maxDetails out of range");
  const aa=accountSnapshot(a),bb=accountSnapshot(b),reason=refuse(a,b)??(aa.warnings.includes("inconsistent-file-identity")||bb.warnings.includes("inconsistent-file-identity")?"inconsistent-file-identity":null),counts=emptyCounts();
  const common={before:aa.totals,after:bb.totals,beforeWarnings:aa.warnings,afterWarnings:bb.warnings,counts};
  if(reason)return {...common,comparable:false,reason,delta:{...nullDelta},changes:[],changeCount:0,changeSum:null,detailTruncated:false,omittedDelta:null};
  const ia=buildIndex(a),ib=buildIndex(b),ma=new Int32Array(a.count).fill(-1),mb=new Int32Array(b.count).fill(-1),basis=new Uint8Array(b.count);
  const pair=(x:number,y:number,how:number)=>{ma[x]=y;mb[y]=x;basis[y]=how};
  pair(0,0,1);
  // Global unique IDs first. Path reuse cannot consume the old object's identity.
  if(a.capabilities.fileIds&&b.capabilities.fileIds){
    const xids=ids(a),yids=ids(b);
    for(const [id,x] of xids){const y=yids.get(id);
      if(x>0&&y!==undefined&&y>0&&a.kind[x]===b.kind[y]&&(a.kind[x]===Kind.file||a.kind[x]===Kind.dir))pair(x,y,1);
    }
  }
  const key=(s:Snapshot,i:number)=>s.scope.caseMode==="insensitive"?s.names[i].toLowerCase():s.names[i];
  // Then match paths relative to matched parent objects, but never override contradictory IDs.
  // Iterating current preorder reaches every paired directory, including moved directories.
  for(let y=0;y<b.count;y++){
    const x=mb[y];if(x<0||b.kind[y]!==Kind.dir||a.kind[x]!==Kind.dir)continue;
    let p=ia.firstChild[x],q=ib.firstChild[y];
    while(p>=0&&q>=0){
      const k=key(a,p),l=key(b,q);
      if(k<l){p=ia.nextSibling[p];continue}
      if(l<k){q=ib.nextSibling[q];continue}
      const ai=a.fileId[p],bi=b.fileId[q];
      if(ma[p]<0&&mb[q]<0&&a.kind[p]===b.kind[q]&&(!ai||!bi||ai===bi))pair(p,q,ai&&bi&&ai===bi?3:2);
      p=ia.nextSibling[p];q=ib.nextSibling[q];
    }
  }
  const heap=new DetailHeap(limit);
  let n=0,total=0;
  function emit(c:Change){n++;counts[c.kind]++;total+=c.apparentDelta;heap.push(c)}
  for(let y=1;y<b.count;y++){
    const x=mb[y];
    if(x<0){emit({kind:"added",beforeIndex:null,afterIndex:y,apparentDelta:b.size[y],basis:"none",sizeChanged:b.size[y]!==0});continue}
    const d=b.size[y]-a.size[x],locationChanged=ma[a.parent[x]]!==b.parent[y]||a.names[x]!==b.names[y];
    const how:MatchBasis=basis[y]===1?"identity":basis[y]===3?"same-identity-path":"path-only";
    // Child path changes caused solely by its parent's move are not independent moves.
    const k:ChangeKind|null=locationChanged?(how==="identity"?"moved":"renamed"):d>0?"grew":d<0?"shrank":null;
    if(k)emit({kind:k,beforeIndex:x,afterIndex:y,apparentDelta:d,basis:how,sizeChanged:d!==0});
  }
  for(let x=1;x<a.count;x++)if(ma[x]<0)emit({kind:"removed",beforeIndex:x,afterIndex:null,apparentDelta:-a.size[x],basis:"none",sizeChanged:a.size[x]!==0});
  const delta=metricDelta(aa.totals,bb.totals);
  if(total!==delta.apparentBytes)throw new Error("apparent reconciliation failed");
  const changes=heap.sorted(),displaySum=changes.reduce((s,c)=>s+c.apparentDelta,0);
  return {...common,comparable:true,reason:null,delta,changes,changeCount:n,changeSum:total,detailTruncated:n>changes.length,omittedDelta:total-displaySum};
}
/** Lazily resolve only selected detail paths; consumers must render names as untrusted text. */
export function relativePath(s:Snapshot,i:number):string{
  if(!Number.isInteger(i)||i<0||i>=s.count)throw new RangeError("entry index");
  const parts:string[]=[];for(let j=i;j>0;j=s.parent[j])parts.push(s.names[j]);return parts.reverse().join("/");
}
