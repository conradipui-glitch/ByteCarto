/** P1.3: metadata-only classification of a validated SnapshotV1.
 * Evidence describes conventions, not authenticated owners or deletion eligibility.
 * Root identity, names, IDs, paths and exact timestamps never leave the redacted report.
 */
import { Kind, type Snapshot } from "./snapshot.ts";

export type Owner = "codex" | "claude" | "huggingface" | "ollama" | "git" |
  "yandex-music" | "perplexity" | "unknown" | "ambiguous";
export type Purpose = "cache-candidate" | "offline-content-candidate" |
  "model-artifact-candidate" | "dependency-candidate" | "repository-metadata" |
  "version-candidate" | "media-candidate" | "protected" | "unknown" | "ambiguous";
export type Confidence = "convention" | "tentative" | "unknown" | "conflicting";
export type Advice = "inspect-app-maintenance" | "review-dependencies" |
  "review-versions" | "review-storage" | "preserve" | "investigate";
type KnownOwner = Exclude<Owner, "unknown" | "ambiguous">;
type Candidate = Exclude<Purpose, "protected" | "unknown" | "ambiguous">;
interface Rule {
  readonly id: string;
  readonly segments: readonly string[];
  readonly owner?: KnownOwner;
  readonly purpose?: Candidate;
  readonly protected?: true;
}
// Fixed vocabulary; no arbitrary application name extracted from user paths.
// Matches contiguous directory segments, never substrings or the hidden scope root.
// Canonical spelling on sensitive sources; Windows-style lowercase on insensitive ones.
export const RULESET = "bytecarto.path-conventions/1" as const;
const rules: readonly Rule[] = [
  {id:"owner.codex",segments:[".codex"],owner:"codex"},
  {id:"owner.claude",segments:[".claude"],owner:"claude"},
  {id:"owner.hf-cache",segments:[".cache","huggingface"],owner:"huggingface"},
  {id:"owner.hf-hub",segments:["huggingface","hub"],owner:"huggingface",purpose:"model-artifact-candidate"},
  {id:"owner.ollama",segments:[".ollama"],owner:"ollama"},
  {id:"owner.git",segments:[".git"],owner:"git",purpose:"repository-metadata",protected:true},
  {id:"owner.yandex-music",segments:["YandexMusic"],owner:"yandex-music"},
  {id:"owner.yandex-music-spaced",segments:["Yandex Music"],owner:"yandex-music"},
  {id:"owner.perplexity",segments:["Perplexity"],owner:"perplexity"},
  {id:"purpose.ollama-models",segments:[".ollama","models"],purpose:"model-artifact-candidate"},
  {id:"purpose.cache",segments:["cache"],purpose:"cache-candidate"},
  {id:"purpose.Cache",segments:["Cache"],purpose:"cache-candidate"},
  {id:"purpose.dot-cache",segments:[".cache"],purpose:"cache-candidate"},
  {id:"purpose.code-cache",segments:["Code Cache"],purpose:"cache-candidate"},
  {id:"purpose.gpu-cache",segments:["GPUCache"],purpose:"cache-candidate"},
  {id:"purpose.temp",segments:["Temp"],purpose:"cache-candidate"},
  {id:"purpose.tmp",segments:["tmp"],purpose:"cache-candidate"},
  {id:"purpose.dependencies",segments:["node_modules"],purpose:"dependency-candidate"},
  {id:"purpose.python-venv",segments:[".venv"],purpose:"dependency-candidate"},
  {id:"purpose.venv",segments:["venv"],purpose:"dependency-candidate"},
  {id:"purpose.yandex-offline",segments:["YandexMusic","Offline"],purpose:"offline-content-candidate"},
  {id:"purpose.yandex-downloads",segments:["YandexMusic","Downloads"],purpose:"offline-content-candidate"},
  {id:"purpose.yandex-spaced-offline",segments:["Yandex Music","Offline"],purpose:"offline-content-candidate"},
  {id:"purpose.yandex-spaced-downloads",segments:["Yandex Music","Downloads"],purpose:"offline-content-candidate"},
  {id:"protect.claude-projects",segments:[".claude","projects"],protected:true},
  {id:"protect.codex-history",segments:[".codex","history"],protected:true},
  {id:"protect.config",segments:["config"],protected:true},
  {id:"protect.config-hidden",segments:[".config"],protected:true},
  {id:"protect.sessions",segments:["sessions"],protected:true},
  {id:"protect.credentials",segments:["credentials"],protected:true},
  {id:"protect.browser-storage",segments:["Local Storage"],protected:true},
  {id:"protect.browser-indexeddb",segments:["IndexedDB"],protected:true},
  {id:"protect.documents",segments:["Documents"],protected:true},
  {id:"protect.windows",segments:["Windows"],protected:true},
  {id:"protect.program-files",segments:["Program Files"],protected:true},
  {id:"protect.program-files-x86",segments:["Program Files (x86)"],protected:true},
];
// Immutable registry has only fixed, reviewable IDs; consumers may inspect it.
export const RULE_REGISTRY = Object.freeze(rules.map(r=>Object.freeze({...r,segments:Object.freeze([...r.segments])})));

const owners: readonly KnownOwner[] = ["codex","claude","huggingface","ollama","git","yandex-music","perplexity"];
const purposes: readonly Candidate[] = ["cache-candidate","offline-content-candidate","model-artifact-candidate","dependency-candidate","repository-metadata","version-candidate","media-candidate"];
const equal = (a:string,b:string,fold:boolean) => fold ? a.toLowerCase()===b.toLowerCase() : a===b;
const bitCount = (n:number) => {let count=0;while(n){n&=n-1;count++}return count};
interface State { ownerMask:number; purposeMask:number; evidence:readonly string[]; protected:boolean }
const EMPTY:State = {ownerMask:0,purposeMask:0,evidence:[],protected:false};
function add(s:State, id:string, owner?:KnownOwner, purpose?:Candidate, protect=false):State {
  return {ownerMask:s.ownerMask|(owner?1<<owners.indexOf(owner):0),
    purposeMask:s.purposeMask|(purpose?1<<purposes.indexOf(purpose):0),
    evidence:s.evidence.includes(id)?s.evidence:[...s.evidence,id],protected:s.protected||protect};
}
function directoryState(s:State,name:string,parentName:string,fold:boolean):State {
  // Protection is case-conservative even on case-sensitive sources. Owner/purpose
  // follow the declared case mode. Generic cache never overrides a model context.
  for(const r of RULE_REGISTRY){
    const len=r.segments.length;
    const matches=(f:boolean)=>equal(name,r.segments[len-1],f)&&(len===1||equal(parentName,r.segments[0],f));
    if(matches(fold))s=add(s,r.id,r.owner,r.purpose,r.protected===true);
    else if(r.protected&&matches(true))s=add(s,r.id,undefined,undefined,true);
  }
  // Version-looking segments are merely candidates; they cannot establish
  // an installed version, ordering, active use, or a duplicate.
  if(/^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(name))
    s=add(s,"purpose.version-like-directory",undefined,"version-candidate");
  return s;
}
function fileState(s:State,name:string):State {
  const lower=name.toLowerCase();
  if(/^(?:\.env(?:\..+)?|auth\.json|history\.jsonl|credentials(?:\.json)?|tokens?\.json|config(?:\.json|\.toml|\.yaml|\.yml|\.ini)|settings(?:\.json|\.toml)|cookies(?:-journal)?|login data|id_rsa|id_ed25519|package-lock\.json|package\.json|pyproject\.toml|cargo\.lock|\.npmrc|\.pypirc)$/u.test(lower)||
     /\.(?:pem|key|pfx|p12|kdbx)$/u.test(lower))
    s=add(s,"protect.sensitive-filename",undefined,undefined,true);
  // Extensions only support tentative content-purpose labels.
  if(/\.(?:gguf|safetensors|onnx)$/u.test(lower))s=add(s,"purpose.model-extension",undefined,"model-artifact-candidate");
  // Classify media by extension only if no directory purpose already exists.
  // Cache/Offline may hold media, and a media extension cannot disambiguate them.
  if(s.purposeMask===0&&/\.(?:mp3|wav|flac|mp4|mkv|mov|jpg|jpeg|png|webp)$/u.test(lower))
    s=add(s,"purpose.media-extension",undefined,"media-candidate");
  return s;
}
interface Facts {
  owner:Owner; purpose:Purpose; confidence:Confidence; evidence:readonly string[];
  advice:Advice; uncertainty: "path-only" | "conflicting-markers" | "no-purpose-evidence" | "sensitive-or-critical";
}
function facts(s:State):Facts {
  const o=bitCount(s.ownerMask);
  const owner:Owner=o===0?"unknown":o>1?"ambiguous":owners[Math.log2(s.ownerMask)];
  let mask=s.purposeMask;
  // HF's cache holds model artifacts, not ordinary disposable temporary data.
  if(owner==="huggingface"&&(mask&(1<<purposes.indexOf("model-artifact-candidate"))))
    mask&=~(1<<purposes.indexOf("cache-candidate"));
  const p=bitCount(mask);
  const purpose:Purpose=s.protected?"protected":o>1||p>1?"ambiguous":p===0?"unknown":purposes[Math.log2(mask)];
  const evidence=Object.freeze([...s.evidence].sort());
  if(s.protected)return {owner,purpose,confidence:o>1?"conflicting":"convention",evidence,advice:"preserve",uncertainty:"sensitive-or-critical"};
  if(purpose==="ambiguous")return {owner,purpose,confidence:"conflicting",evidence,advice:"investigate",uncertainty:"conflicting-markers"};
  if(purpose==="unknown")return {owner,purpose,confidence:"unknown",evidence,advice:"investigate",uncertainty:"no-purpose-evidence"};
  const advice:Advice=purpose==="cache-candidate"&&owner!=="unknown"?"inspect-app-maintenance":
    purpose==="dependency-candidate"?"review-dependencies":purpose==="version-candidate"?"review-versions":"review-storage";
  const convention=(owner!=="unknown"&&evidence.some(id=>id.startsWith("purpose.")&&!id.endsWith("-extension")))||purpose==="dependency-candidate";
  return {owner,purpose,confidence:convention?"convention":"tentative",evidence,advice,uncertainty:"path-only"};
}
interface Bucket { files:number; apparentBytes:number }
export interface GroupReport extends Facts, Bucket {
  readonly modified: {unknownOrFuture:Bucket; under30Days:Bucket; days30To89:Bucket; days90Plus:Bucket};
}
export interface ClassificationReport {
  schema:"bytecarto.classification/1"; ruleset:typeof RULESET;
  metric:"observed-apparent-bytes"; status:Snapshot["status"];
  coverage: {source:Snapshot["scope"]["source"]; issueCount:number; limitHit:boolean; skippedLinks:number; complete:boolean};
  total:Bucket; excluded:{directories:number;links:number;other:number};
  groups:readonly GroupReport[];
  deletionEligibility:"not-assessed"; reclaimableBytes:null; modelUsed:false;
  ageBasis:"modification-time-not-access-time"; ownerBasis:"unverified-path-conventions";
}
export interface ClassificationResult {
  /** Local-only ordinal => group index, -1 for excluded entries. Never export this column. */
  readonly groupIndex:Int32Array;
  readonly report:ClassificationReport;
}
const bucket=():Bucket=>({files:0,apparentBytes:0});
const increment=(b:Bucket,bytes:number)=>{b.files++;b.apparentBytes+=bytes};
const DAY_MS=86_400_000;
/** Internal trusted snapshot only. External wire input must pass validateSnapshot first.
 * DFS stack depth is bounded by the snapshot contract. No expanded paths, content,
 * filesystem statistics, process attribution, networking or model inference.
 */
export function classifySnapshot(s:Snapshot):ClassificationResult {
  const groupIndex=new Int32Array(s.count).fill(-1);
  const groups:GroupReport[]=[];
  const known=new Map<string,number>();
  const stateGroups=new WeakMap<State,number>();
  const frames:{index:number;state:State}[]=[{index:0,state:EMPTY}];
  const total=bucket(),excluded={directories:1,links:0,other:0};
  for(let i=1;i<s.count;i++){
    while(frames.at(-1)?.index!==s.parent[i])frames.pop();
    const parent=frames.at(-1)!;
    const name=s.names[i],k=s.kind[i];
    if(k===Kind.dir){
      excluded.directories++;
      frames.push({index:i,state:directoryState(parent.state,name,s.names[parent.index],s.scope.caseMode==="insensitive")});
      continue;
    }
    if(k!==Kind.file){k===Kind.link?excluded.links++:excluded.other++;continue}
    const state=fileState(parent.state,name);
    let g=stateGroups.get(state);
    if(g===undefined){
      const f=facts(state),key=JSON.stringify(f);
      g=known.get(key);
      if(g===undefined){
        g=groups.length;known.set(key,g);
        groups.push({...f,...bucket(),modified:{unknownOrFuture:bucket(),under30Days:bucket(),days30To89:bucket(),days90Plus:bucket()}});
      }
      stateGroups.set(state,g);
    }
    groupIndex[i]=g;
    const item=groups[g],bytes=s.size[i],date=s.mtimeMs[i],age=(s.takenAtMs-date)/DAY_MS;
    increment(total,bytes);increment(item,bytes);
    increment(date===0||age<0?item.modified.unknownOrFuture:age<30?item.modified.under30Days:age<90?item.modified.days30To89:item.modified.days90Plus,bytes);
  }
  return {groupIndex,report:{schema:"bytecarto.classification/1",ruleset:RULESET,
    metric:"observed-apparent-bytes",status:s.status,
    coverage:{source:s.scope.source,issueCount:s.coverage.issueCount,limitHit:s.coverage.limitHit,skippedLinks:s.coverage.skippedLinks,complete:s.status==="complete"},
    total,excluded,groups,deletionEligibility:"not-assessed",reclaimableBytes:null,modelUsed:false,
    ageBasis:"modification-time-not-access-time",ownerBasis:"unverified-path-conventions"}};
}
/** Export only aggregate report; ordinal mapping is not included. */
export function exportClassification(result:ClassificationResult):string {
  return JSON.stringify(result.report,null,2);
}
