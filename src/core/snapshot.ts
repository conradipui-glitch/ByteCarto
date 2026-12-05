/**
 * ByteCarto SnapshotV1 — deterministic, portable and strict import boundary.
 * No filesystem, DOM or network dependency. Validation precedes typed allocation.
 * P1.1: only apparent bytes are aggregated. Physical/shared accounting is P1.2.
 */
export const VERSION = "bytecarto.snapshot/1" as const;
export const Kind = { dir: 0, file: 1, link: 2, other: 3 } as const;
type Kind = typeof Kind[keyof typeof Kind];
type Status = "complete" | "partial" | "cancelled" | "failed";
type Source = "native" | "browser-observed" | "fixture";
type CaseMode = "sensitive" | "insensitive";
export interface Scope {
  id: string;
  rootIdentity: string | null;
  policy: string;
  source: Source;
  caseMode: CaseMode;
}
export interface Capabilities {
  fileIds: boolean;
  allocated: boolean;
  linkCounts: boolean;
  accessErrors: boolean;
}
export interface Coverage { issueCount: number; limitHit: boolean; skippedLinks: number }
export interface Limits { maxEntries: number; maxDepth: number; maxNameUnits: number; maxTextUnits: number; maxJsonUnits: number }
export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({maxEntries:250_000,maxDepth:64,maxNameUnits:255,maxTextUnits:16_000_000,maxJsonUnits:64_000_000});
export interface Snapshot {
  readonly schema: typeof VERSION; readonly scope: Readonly<Scope>;
  readonly status: Status; readonly takenAtMs: number;
  readonly capabilities: Readonly<Capabilities>; readonly coverage: Readonly<Coverage>;
  readonly count: number; readonly names: readonly string[];
  readonly parent: Int32Array; readonly kind: Uint8Array;
  readonly size: Float64Array; readonly mtimeMs: Float64Array;
  readonly fileId: readonly (string|null)[]; readonly nlink: Float64Array;
  readonly allocated: Float64Array; readonly allocatedKnown: Uint8Array;
}
export interface SnapshotIndex { firstChild:Int32Array; nextSibling:Int32Array; endExclusive:Int32Array; apparentBytes:Float64Array }
export class SnapshotError extends Error { readonly field:string; constructor(field:string, message:string){super(field+": "+message);this.name="SnapshotError";this.field=field} }
const reject=(f:string,m:string):never=>{throw new SnapshotError(f,m)};
function object(v:unknown,keys:readonly string[],field:string):Record<string,unknown>{
  if(v===null||typeof v!=="object"||Array.isArray(v))reject(field,"expected object");
  const o=v as Record<string,unknown>;
  if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))reject(field,"unexpected/missing fields");
  return o;
}
function str(v:unknown,field:string,max:number):string{
  if(typeof v!=="string"||v.length===0||v.length>max||/[\u0000-\u001f]/u.test(v))return reject(field,"invalid text");
  return v;
}
function bool(v:unknown,f:string):boolean{if(typeof v!=="boolean")return reject(f,"expected boolean");return v}
function integer(v:unknown,f:string,min=0,max=Number.MAX_SAFE_INTEGER):number{
  if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return reject(f,"expected bounded integer");
  return v;
}
function choice<T extends string>(v:unknown,values:readonly T[],f:string):T{if(!values.includes(v as T))return reject(f,"unsupported value");return v as T}
function col(v:unknown,n:number,f:string):unknown[]{if(!Array.isArray(v)||v.length!==n)return reject(f,"incorrect column length");return v}
function limitsFor(user:Partial<Limits>):Limits{
  const result={...DEFAULT_LIMITS,...user};
  for(const key of Object.keys(DEFAULT_LIMITS) as (keyof Limits)[])integer(result[key],"limits."+key,1);
  if(result.maxEntries>1_500_000||result.maxDepth>256||result.maxNameUnits>4096||result.maxTextUnits>128_000_000||result.maxJsonUnits>256_000_000)reject("limits","outside supported safety ceiling");
  return result;
}
/** Strict JSON decoder. Caller must also cap file/decompression bytes before constructing text. */
export function parseSnapshot(text:string,userLimits:Partial<Limits>={}):Snapshot{
  const limits=limitsFor(userLimits);
  if(typeof text!=="string"||text.length>limits.maxJsonUnits)reject("json","text budget exceeded");
  let raw:unknown;try{raw=JSON.parse(text)}catch{return reject("json","invalid JSON")}
  return validateSnapshot(raw,limits);
}
/** Validate all scalar values, preorder and text budgets before making typed columns. */
export function validateSnapshot(raw:unknown,userLimits:Partial<Limits>={}):Snapshot{
  const limits=limitsFor(userLimits);
  const x=object(raw,["schema","scope","status","takenAtMs","capabilities","coverage","count","names","parent","kind","size","mtimeMs","fileId","nlink","allocated"],"snapshot");
  if(x.schema!==VERSION)reject("schema","unsupported schema");
  const so=object(x.scope,["id","rootIdentity","policy","source","caseMode"],"scope");
  const scope:Scope={id:str(so.id,"scope.id",256),rootIdentity:so.rootIdentity===null?null:str(so.rootIdentity,"scope.rootIdentity",256),policy:str(so.policy,"scope.policy",256),source:choice(so.source,["native","browser-observed","fixture"],"scope.source"),caseMode:choice(so.caseMode,["sensitive","insensitive"],"scope.caseMode")};
  if(scope.source==="native"&&!scope.rootIdentity)reject("scope.rootIdentity","required for native source");
  const c=object(x.capabilities,["fileIds","allocated","linkCounts","accessErrors"],"capabilities");
  const capabilities:Capabilities={fileIds:bool(c.fileIds,"capabilities.fileIds"),allocated:bool(c.allocated,"capabilities.allocated"),linkCounts:bool(c.linkCounts,"capabilities.linkCounts"),accessErrors:bool(c.accessErrors,"capabilities.accessErrors")};
  const cv=object(x.coverage,["issueCount","limitHit","skippedLinks"],"coverage");
  const coverage:Coverage={issueCount:integer(cv.issueCount,"coverage.issueCount"),limitHit:bool(cv.limitHit,"coverage.limitHit"),skippedLinks:integer(cv.skippedLinks,"coverage.skippedLinks")};
  const status=choice(x.status,["complete","partial","cancelled","failed"],"status");
  if(status==="complete"&&(coverage.issueCount!==0||coverage.limitHit||!capabilities.accessErrors||scope.source==="browser-observed"))reject("status","coverage cannot establish completeness");
  const takenAtMs=integer(x.takenAtMs,"takenAtMs");
  const count=integer(x.count,"count",1,limits.maxEntries);
  const names=col(x.names,count,"names"),parent=col(x.parent,count,"parent"),kind=col(x.kind,count,"kind"),size=col(x.size,count,"size"),mtime=col(x.mtimeMs,count,"mtimeMs"),ids=col(x.fileId,count,"fileId"),links=col(x.nlink,count,"nlink"),alloc=col(x.allocated,count,"allocated");
  if(names[0]!==""||parent[0]!==-1||kind[0]!==Kind.dir||size[0]!==0)reject("root","invalid root record");
  let textUnits=0,total=0,totalAllocObserved=0,skipped=0;
  // Active directory stack enforces contiguous DFS intervals. Its frame remembers
  // the last canonical sibling key: sorted children imply no duplicate sibling.
  const stack:{index:number;last:string|null}[]=[{index:0,last:null}];
  for(let i=0;i<count;i++){
    const f="entry["+i+"]";
    const k=integer(kind[i],f+".kind",Kind.dir,Kind.other);
    const bytes=integer(size[i],f+".size");
    integer(mtime[i],f+".mtimeMs");
    if(k!==Kind.file&&bytes!==0)reject(f+".size","non-file must be zero");
    total+=bytes;if(!Number.isSafeInteger(total))reject("size","aggregate exceeds exact integer range");
    if(i>0){
      const name=str(names[i],f+".name",limits.maxNameUnits);
      if(name==="."||name===".."||/[\\/:\u0000-\u001f]/u.test(name))reject(f+".name","must be one safe segment");
      textUnits+=name.length;
      const p=integer(parent[i],f+".parent",0,i-1);
      while(stack.length&&stack.at(-1)!.index!==p)stack.pop();
      if(!stack.length)reject(f+".parent","non-DFS or parent is not an active directory");
      const key=scope.caseMode==="insensitive"?name.toLowerCase():name;
      const frame=stack.at(-1)!;
      if(frame.last!==null&&key<=frame.last)reject(f+".name","duplicate or noncanonical sibling order");
      frame.last=key;
      if(stack.length>limits.maxDepth)reject(f,"depth budget exceeded");
      if(k===Kind.dir)stack.push({index:i,last:null});
      if(k===Kind.link)skipped++;
    }
    const id=ids[i];
    if(id!==null){if(!capabilities.fileIds)reject(f+".fileId","identity capability absent");textUnits+=str(id,f+".fileId",256).length}
    if(links[i]!==null){if(!capabilities.linkCounts||k!==Kind.file)reject(f+".nlink","link count unavailable for entry");integer(links[i],f+".nlink",1)}
    if(alloc[i]!==null){if(!capabilities.allocated||k!==Kind.file)reject(f+".allocated","allocated capability absent or non-file");totalAllocObserved+=integer(alloc[i],f+".allocated");if(!Number.isSafeInteger(totalAllocObserved))reject("allocated","aggregate exceeds exact integer range")}
    if(textUnits>limits.maxTextUnits)reject("text","entry text budget exceeded");
  }
  if(skipped!==coverage.skippedLinks)reject("coverage.skippedLinks","does not equal link records");
  return {schema:VERSION,scope:Object.freeze(scope),status,takenAtMs,capabilities:Object.freeze(capabilities),coverage:Object.freeze(coverage),count,names:Object.freeze(names.slice() as string[]),parent:Int32Array.from(parent as number[]),kind:Uint8Array.from(kind as number[]),size:Float64Array.from(size as number[]),mtimeMs:Float64Array.from(mtime as number[]),fileId:Object.freeze(ids.slice() as (string|null)[]),nlink:Float64Array.from(links,v=>v===null?0:v as number),allocated:Float64Array.from(alloc,v=>v===null?0:v as number),allocatedKnown:Uint8Array.from(alloc,v=>v===null?0:1)};
}
/** Preorder structure already validated. O(n) reverse fold; no path expansion. */
export function buildIndex(s:Snapshot):SnapshotIndex{
  const firstChild=new Int32Array(s.count).fill(-1),nextSibling=new Int32Array(s.count).fill(-1),endExclusive=new Int32Array(s.count),apparentBytes=Float64Array.from(s.size);
  for(let i=0;i<s.count;i++)endExclusive[i]=i+1;
  for(let i=s.count-1;i>0;i--){const p=s.parent[i];nextSibling[i]=firstChild[p];firstChild[p]=i;endExclusive[p]=Math.max(endExclusive[p],endExclusive[i]);apparentBytes[p]+=apparentBytes[i]}
  return {firstChild,nextSibling,endExclusive,apparentBytes};
}
/** Export a canonical JSON wire object. Unknown allocation is null, never zero. */
export function toWire(s:Snapshot){
 return {schema:s.schema,scope:s.scope,status:s.status,takenAtMs:s.takenAtMs,capabilities:s.capabilities,coverage:s.coverage,count:s.count,names:[...s.names],parent:Array.from(s.parent),kind:Array.from(s.kind),size:Array.from(s.size),mtimeMs:Array.from(s.mtimeMs),fileId:[...s.fileId],nlink:Array.from(s.nlink,v=>v===0?null:v),allocated:Array.from(s.allocated,(v,i)=>s.allocatedKnown[i]?v:null)};
}
