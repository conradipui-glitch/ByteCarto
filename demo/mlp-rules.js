/* Shared, conservative preview classification. Not deletion eligibility. */
(() => {
  const cats = Object.freeze({
    cache: {name:'Временное и кэши',icon:'◌',tone:'mint',reason:'Этот файл лежит в папке с названием кэша или временных данных. Уточни, какой программе он нужен.'},
    large: {name:'Большие файлы',icon:'▰',tone:'blue',reason:'Файл занимает от 100 МБ. Проверь, нужен ли он или его можно перенести.'},
    projects: {name:'ИИ и рабочие проекты',icon:'✺',tone:'violet',reason:'Похоже на файл проекта, модели ИИ или зависимости. Не удаляй его, если используешь этот инструмент.'}
  });
  const projects=new Set(['.codex','.claude','.ollama','ollama','huggingface','node_modules','.venv','venv','__pycache__']);
  const cache=new Set(['cache','caches','temp','tmp','code cache','gpucache','shadercache']);
  function classify(file) {
    const dirs=file.path.replaceAll('\\','/').split('/').slice(0,-1).map(x=>x.toLowerCase());
    if(dirs.some(x=>projects.has(x)))return 'projects';
    if(dirs.some(x=>cache.has(x)))return 'cache';
    if(file.size>=100_000_000)return 'large';
    return null;
  }
  function fmt(n){
    for (const [factor,label,digits] of [[1e9,'ГБ',2],[1e6,'МБ',1],[1000,'КБ',1]]) {
      if(n>=factor)return (n/factor).toLocaleString('ru-RU',{maximumFractionDigits:digits})+' '+label;
    }
    return n.toLocaleString('ru-RU')+' Б';
  }
  const sortModes=['size-desc','size-asc','modified-desc','modified-asc','path-asc','path-desc'];
  const collator=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
  const validDate=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=8.64e15;
  function compareRows(sort='size-desc',roots=null){
    return (a,b)=>{
      let result=0;
      if(sort.startsWith('modified')){
        const av=validDate(a.mtime),bv=validDate(b.mtime);
        if(av!==bv)return av?-1:1;
        if(av&&bv)result=sort==='modified-asc'?a.mtime-b.mtime:b.mtime-a.mtime;
      }else if(sort.startsWith('path'))result=(sort==='path-desc'?-1:1)*collator.compare(roots?roots[a.rootIndex]+'/'+a.path:a.path,roots?roots[b.rootIndex]+'/'+b.path:b.path);
      else result=sort==='size-asc'?a.size-b.size:b.size-a.size;
      return result||a.id-b.id;
    };
  }
  // Aggregate only observed, selected metadata. Bounded folder grouping; no file reads.
  function summarizeSelection(groups,spec){
    const buckets=new Map(),overflow={count:0,size:0};let count=0,size=0;
    for(const choice of spec){
      const ids=new Set(choice.ids);
      for(const row of groups[choice.cat]||[]){
        if(choice.all===ids.has(row.id))continue;
        count++;size+=row.size;
        const pathParts=row.path.replaceAll('\\','/').split('/').slice(0,-1);
        const folder=pathParts.slice(0,row.rootIndex===undefined?3:2).join('/')||'.';
        const rootIndex=row.rootIndex??null,key=JSON.stringify([rootIndex,folder]);
        let bucket=buckets.get(key);
        if(!bucket){if(buckets.size>=4096){overflow.count++;overflow.size+=row.size;continue}
          bucket={rootIndex,folder,count:0,size:0};buckets.set(key,bucket)}
        bucket.count++;bucket.size+=row.size;
      }
    }
    const top=[...buckets.values()].sort((a,b)=>b.size-a.size||b.count-a.count).slice(0,5);
    return {count,size,top,folderCount:buckets.size,overflow};
  }
  globalThis.ByteCartoRules=Object.freeze({cats,classify,fmt,sortModes,compareRows,validDate,summarizeSelection});
})();
