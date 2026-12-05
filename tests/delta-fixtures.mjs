import {VERSION,Kind,validateSnapshot} from "../src/core/snapshot.ts";
export const file=(name,id,size,allocated=Math.ceil(size/4096)*4096,nlink=1)=>({name,id,kind:Kind.file,size,allocated,nlink});
export const dir=(name,id,children=[])=>({name,id,kind:Kind.dir,children});
export const link=(name,id=null)=>({name,id,kind:Kind.link});
export function wire(children,opts={}){
  const scope={id:"owned-fixture",rootIdentity:"vol:root:gen",policy:"metadata-v1",source:"fixture",caseMode:"sensitive",...opts.scope};
  const capabilities={fileIds:true,allocated:true,linkCounts:true,accessErrors:true,...opts.capabilities};
  const v={schema:VERSION,scope,status:opts.status??"complete",takenAtMs:opts.at??1000,capabilities,coverage:{issueCount:0,limitHit:false,skippedLinks:0,...opts.coverage},count:0,names:[],parent:[],kind:[],size:[],mtimeMs:[],fileId:[],nlink:[],allocated:[]};
  const key=n=>scope.caseMode==="insensitive"?n.name.toLowerCase():n.name;
  function add(n,p){const i=v.count++;v.names.push(n.name);v.parent.push(p);v.kind.push(n.kind);v.size.push(n.size??0);v.mtimeMs.push(0);v.fileId.push(capabilities.fileIds?n.id??null:null);v.nlink.push(capabilities.linkCounts&&n.kind===Kind.file?n.nlink??null:null);v.allocated.push(capabilities.allocated&&n.kind===Kind.file?n.allocated??null:null);
    if(n.kind===Kind.link)v.coverage.skippedLinks++;
    const sorted=[...(n.children??[])].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);for(const child of sorted)add(child,i)
  }
  add(dir("","root",children),-1);return v;
}
export const snap=(children,opts={})=>validateSnapshot(wire(children,opts));
export const scenarios=()=>{
  const base=[dir(".codex","codex",[dir("runtime","run",[file("trace.bin","trace",32768)])]),dir("old","old",[file("cache.bin","cache",16384)])];
  const grown=[dir(".codex","codex",[dir("runtime","run",[file("trace.bin","trace",98304)])]),dir(".git","git",[dir("worktrees","work",[file("new.bin","new",32768)])]),dir("new","old",[file("cache.bin","cache",16384)])];
  return [
    {id:"growth",title:"Рост +96 КиБ",description:"Два изменения, один перенос папки; сумма вкладов должна совпасть.",a:snap(base),b:snap(grown,{at:2000})},
    {id:"move",title:"Перенос и рост",description:"Файл переносится и одновременно растёт на 1024 байта.",a:snap([dir("a","a",[file("file.bin","f",16384)]),dir("b","b")]),b:snap([dir("a","a"),dir("b","b",[file("file.bin","f",17408)])],{at:2000})},
    {id:"hardlink",title:"Два имени, одни байты",description:"Второе имя добавлено в другую папку. Видимый объём растёт, физический — нет; общее выделение относится к корню.",a:snap([dir("a","a",[file("one.bin","f",8192,8192,1)]),dir("b","b")]),b:snap([dir("a","a",[file("one.bin","f",8192,8192,2)]),dir("b","b",[file("two.bin","f",8192,8192,2)])],{at:2000})},
    {id:"reuse",title:"Старый путь использован вновь",description:"Изначальная папка переименована, на её месте создан новый объект. Сначала сопоставляем ID.",a:snap([dir("old","original",[file("x.bin","x",4096)])]),b:snap([dir("moved","original",[file("x.bin","x",4096)]),dir("old","replacement",[file("x.bin","new-x",8192)])],{at:2000})},
    {id:"partial",title:"Неполный обход",description:"Второй снимок недоступен целиком; нельзя показывать пропуск как освобождённое место.",a:snap(base),b:snap([], {at:2000,status:"partial",coverage:{issueCount:1}})},
    {id:"root",title:"Корень заменён",description:"То же имя области, но другой физический корень. Сравнение запрещено.",a:snap(base),b:snap(grown,{at:2000,scope:{rootIdentity:"vol:new-root:gen"}})},
    {id:"external",title:"Ссылка вне области",description:"Один из hardlink-путей находится вне выбранной папки; внешне связанный объём не является гарантией освобождения.",a:snap([file("one.bin","f",8192,8192,1)]),b:snap([file("one.bin","f",8192,8192,2)],{at:2000})}
  ];
};
