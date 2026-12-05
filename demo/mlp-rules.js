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
  globalThis.ByteCartoRules=Object.freeze({cats,classify,fmt});
})();
