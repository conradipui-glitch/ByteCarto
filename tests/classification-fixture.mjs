import { VERSION, Kind, validateSnapshot } from "../src/core/snapshot.ts";
const DAY=86_400_000;
export const NOW=1000*DAY;
/** All paths and identifiers are synthetic; no drive access. */
export function specimen(entries, {caseMode="insensitive", status="complete", source="fixture"}={}) {
  const root={name:"",kind:Kind.dir,children:new Map()};
  for(const [path,size,age=10,kind=Kind.file] of entries){
    const parts=path.split("/");
    let node=root;
    for(const [i,name] of parts.entries()){
      const last=i===parts.length-1;
      if(!node.children.has(name))node.children.set(name,{name,kind:last?kind:Kind.dir,size:last?size:0,age,children:new Map()});
      node=node.children.get(name);
    }
  }
  const raw={schema:VERSION,scope:{id:"SECRET-SCOPE",rootIdentity:"SECRET-VOLUME",policy:"SECRET-POLICY",source,caseMode},
    status,takenAtMs:NOW,capabilities:{fileIds:true,allocated:false,linkCounts:false,accessErrors:source!=="browser-observed"},
    coverage:{issueCount:status==="partial"?1:0,limitHit:status==="partial",skippedLinks:0},count:0,
    names:[],parent:[],kind:[],size:[],mtimeMs:[],fileId:[],nlink:[],allocated:[]};
  const visit=(node,parent)=>{
    const i=raw.count++;
    raw.names.push(node.name);raw.parent.push(parent);raw.kind.push(node.kind);raw.size.push(node.size??0);
    raw.mtimeMs.push(node.age===null?0:NOW-(node.age??0)*DAY);raw.fileId.push("SECRET-ID-"+i);raw.nlink.push(null);raw.allocated.push(null);
    if(node.kind===Kind.link)raw.coverage.skippedLinks++;
    const key=n=>caseMode==="insensitive"?n.name.toLowerCase():n.name;
    [...node.children.values()].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0).forEach(n=>visit(n,i));
  };
  visit(root,-1);
  return validateSnapshot(raw);
}
export const exampleEntries=[
  [".codex/cache/chunk.bin",200_000,10],
  [".codex/sessions/conversation.jsonl",30_000,150],
  [".claude/projects/conversation.jsonl",45_000,1],
  [".cache/huggingface/hub/model.safetensors",4_000_000,40],
  [".ollama/models/blobs/chunk",9_000_000,100],
  ["sample/.git/objects/object",500_000,120],
  ["sample/node_modules/pkg/index.js",350_000,4],
  ["Perplexity/Cache/data.bin",800_000,150],
  ["YandexMusic/Offline/music.mp3",1_000_000,90],
  ["YandexMusic/Cache/data.bin",600_000,14],
  ["sample/1.2.3/runner.exe",500_000,120],
  ["Documents/private-SECRET.txt",50_000,55],
  ["random/secret-SECRET.bin",100_000,null],
  ["media/photo.jpg",300_000,-1]
];
