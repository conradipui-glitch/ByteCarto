(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {const e=document.createElement(tag); if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const MiB=1024**2, GiB=1024**3;
  const cats = {
    cache: {name:'Временное и кэши',icon:'◌',tone:'mint',reason:'Имя папки похоже на кэш или временное хранилище. Проверь назначение перед удалением.'},
    large: {name:'Большие файлы',icon:'▰',tone:'blue',reason:'Размер от 100 МБ. Это может быть нужный файл, не обязательно мусор.'},
    projects: {name:'ИИ и рабочие проекты',icon:'✺',tone:'violet',reason:'Путь указывает на данные разработки или ИИ. Модели и зависимости могут быть нужны.'}
  };
  const demo = [
    ['Demo/AppData/Browser/Cache/entries.bin', 340*MiB],['Demo/AppData/VideoEditor/Cache/previews.dat', 630*MiB],
    ['Demo/AppData/Temp/old-render.tmp', 160*MiB],['Demo/AppData/IDE/Cache/index.bin', 93*MiB],
    ['Demo/Projects/site/node_modules/bundle.bin', 430*MiB],['Demo/Models/.ollama/blobs/model-A', 2.4*GiB],
    ['Demo/Models/huggingface/hub/model-B.bin', 1.7*GiB],['Demo/Projects/voice/.venv/runtime.bin', 570*MiB],
    ['Demo/Downloads/old-installer.iso', 1.5*GiB],['Demo/Downloads/materials.zip', 860*MiB],
    ['Demo/Videos/recording.mp4', 980*MiB],['Demo/Downloads/archive.zip', 260*MiB],
    ...Array.from({length:36},(_,i)=>['Demo/Documents/notes-'+(i+1)+'.txt',1024+i*1024])
  ].map(([path,size])=>({path,size:Math.round(size)}));
  const projectParts=new Set(['.codex','.claude','.ollama','ollama','huggingface','node_modules','.venv','venv','__pycache__']);
  const cacheParts=new Set(['cache','caches','temp','tmp','code cache','gpucache','shadercache']);
  // Mutually exclusive by design. Classifications are path heuristics, not deletion eligibility.
  function classify(file) {
    const dirs=file.path.replaceAll('\\','/').split('/').slice(0,-1).map(x=>x.toLowerCase());
    if(dirs.some(x=>projectParts.has(x)))return 'projects';
    if(dirs.some(x=>cacheParts.has(x)))return 'cache';
    if(file.size>=100_000_000)return 'large';
    return null;
  }
  function fmt(n){if(n>=1e9)return (n/1e9).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ГБ';if(n>=1e6)return (n/1e6).toLocaleString('ru-RU',{maximumFractionDigits:1})+' МБ';if(n>=1000)return (n/1000).toLocaleString('ru-RU',{maximumFractionDigits:1})+' КБ';return n.toLocaleString('ru-RU')+' Б'}
  const sum = items => items.reduce((a,f)=>a+f.size,0);
  let files=demo, source='demo', sourceName='Демо-диск', records=[], selected=new Set(), activeTasks=[], revision=0, screen='setup', cleanScreen='setup';
  let groupRefs=new Map(), renderedItems=new Map();
  const taskInputs=[...document.querySelectorAll('input[name=task]')];
  function chosen(){return taskInputs.filter(x=>x.checked).map(x=>x.value)}
  function show(id){screen=id;for(const name of ['setup','scanning','results','growth'])$(name).hidden=name!==id;
    const growth=id==='growth';$('nav-clean').classList.toggle('active',!growth);$('nav-growth').classList.toggle('active',growth);
    $('nav-clean').setAttribute('aria-current',growth?'false':'page');$('nav-growth').setAttribute('aria-current',growth?'page':'false');
    $('page-name').textContent=growth?'Что изменилось':'Освободить место';
    if(!growth)cleanScreen=id;window.scrollTo(0,0);
  }
  function taskState(){const count=chosen().length;$('start').disabled=!count||!files.length;$('task-count').textContent=count===0?'Ничего не выбрано':count===1?'Выбрана 1 задача':'Выбрано '+count+' задачи';$('toggle-tasks').textContent=count?'Снять все':'Выбрать все'}
  taskInputs.forEach(e=>e.addEventListener('change',taskState));
  $('toggle-tasks').onclick=()=>{const check=chosen().length===0;taskInputs.forEach(e=>e.checked=check);taskState()};
  $('pick-folder').onclick=()=>$('folder').click();
  $('folder').addEventListener('change',e=>{
    if(!e.target.files.length)return;
    // Keep only metadata. The browser selects accessible files; content is never opened.
    files=Array.from(e.target.files,f=>({path:f.webkitRelativePath||f.name,size:f.size}));
    source='folder';sourceName=files[0].path.split('/')[0]||'Выбранная папка';e.target.value='';updateSource();
  });
  function updateSource(){
    $('source-name').textContent=sourceName;
    $('source-desc').textContent=source==='demo'?'Пример на вымышленных файлах':files.length.toLocaleString('ru-RU')+' файлов, доступных браузеру';
    $('source-badge').replaceChildren(el('i'),document.createTextNode(source==='demo'?' Демонстрация':' Выбранная папка'));
    $('demo-reset').hidden=source==='demo';
    $('setup-notice').textContent=source==='demo'?'✦ Сначала покажем результаты и объясним их. Файлы останутся на месте.':'✦ Проверяем только имена и размеры доступных браузеру файлов. Полнота списка и физическое место на диске неизвестны.';
    records=[];selected.clear();taskState();
  }
  $('demo-reset').onclick=()=>{files=demo;source='demo';sourceName='Демо-диск';updateSource()};
  function icon(cat){return el('span','task-icon '+cats[cat].tone,cats[cat].icon)}
  function buildStages(){ $('stages').replaceChildren(...activeTasks.map(cat=>{const row=el('div','stage-row');row.id='stage-'+cat;row.append(icon(cat),el('span','',cats[cat].name),el('strong','','Проверяем…'));return row}))}
  const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
  function setProgress(processed,total,matchCounts,current) {
    const pct=total?Math.round(processed/total*100):100;
    $('progress-value').textContent=pct+'%';$('progress').setAttribute('aria-valuenow',String(pct));$('progress').firstElementChild.style.width=pct+'%';
    $('scan-count').textContent=processed.toLocaleString('ru-RU')+' из '+total.toLocaleString('ru-RU')+' файлов';$('current-file').textContent=current?'Сейчас: '+current:'';
    for(const cat of activeTasks){const row=$('stage-'+cat);row.lastElementChild.textContent=(processed===total?'✓ Готово · ':'Найдено: ')+matchCounts[cat];row.classList.toggle('done',processed===total)}
  }
  async function scan(){
    if(!chosen().length||!files.length||screen!=='setup')return;
    const token=++revision, input=files, isDemo=source==='demo';
    activeTasks=chosen();records=[];selected.clear();$('plan').hidden=true;buildStages();
    $('scan-msg').textContent=isDemo?'Проверяем вымышленные файлы демо-диска.':'Просматриваем имена и размеры выбранных файлов. Содержимое не читаем.';
    const counts=Object.fromEntries(activeTasks.map(c=>[c,0]));setProgress(0,input.length,counts,'');show('scanning');
    // Real progress is computed from consumed metadata records. Demo is paced for animation.
    const batchSize=isDemo?2:500;
    await pause(isDemo?160:0);
    for(let i=0;i<input.length;){
      if(token!==revision)return;
      const end=Math.min(i+batchSize,input.length);
      for(;i<end;i++){const f=input[i],cat=classify(f);if(cat&&activeTasks.includes(cat)){records.push({id:i,path:f.path,size:f.size,cat});counts[cat]++}}
      setProgress(i,input.length,counts,input[i-1].path);
      await pause(isDemo?110:0);
    }
    if(token!==revision)return;
    renderResults();show('results');
  }
  $('start').onclick=scan;
  function cancel(){revision++;records=[];selected.clear();show('setup');$('setup-notice').textContent='Проверка отменена. Никакие файлы не изменились.'}
  $('cancel').onclick=cancel;$('cancel-top').onclick=cancel;
  $('back-results').onclick=()=>{show('setup')};
  function renderResults(){
    groupRefs=new Map();renderedItems=new Map();$('groups').replaceChildren();
    $('total-size').textContent=fmt(sum(records));$('total-files').textContent=records.length.toLocaleString('ru-RU');
    const cache=records.filter(f=>f.cat==='cache'), projects=records.filter(f=>f.cat==='projects'), large=records.filter(f=>f.cat==='large');
    $('advice-copy').textContent=!records.length?'По выбранным условиям ничего не найдено. Попробуй другую папку или другую задачу.':cache.length?'Начни с просмотра временных файлов и кэшей. В этой группе '+fmt(sum(cache))+'. Модели, проекты и большие файлы проверяй отдельно — они могут быть нужны.':projects.length?'Сначала проверь назначение моделей и зависимостей. Не удаляй их, если используешь проект или хочешь сохранить локальную модель.':large.length?'Начни с самых больших файлов. Проверь, не нужны ли они или можно ли перенести их на другой диск.':'Посмотри, какие файлы нужны, прежде чем что-либо менять.';
    for(const cat of activeTasks){
      const items=records.filter(f=>f.cat===cat).sort((a,b)=>b.size-a.size||a.id-b.id);
      if(!items.length)continue;
      const group=el('div','group'), head=el('div','group-head'), check=el('input');check.type='checkbox';check.setAttribute('aria-label','Выбрать все: '+cats[cat].name);check.dataset.group=cat;
      const toggle=el('button','group-toggle');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','files-'+cat);toggle.dataset.cat=cat;
      const title=el('div','group-title');title.append(el('b','',cats[cat].name),el('small','',items.length+' файлов · '+(cat==='cache'?'проверить назначение':'решение вручную')));
      toggle.append(icon(cat),title,el('span','group-size',fmt(sum(items))),el('span','chevron','⌄'));
      head.append(check,toggle);group.append(head);
      const body=el('div','group-body');body.id='files-'+cat;body.hidden=true;group.append(body);$('groups').append(group);
      const ref={items,check,body,shown:0};groupRefs.set(cat,ref);
      toggle.onclick=()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));if(!body.hidden&&!ref.shown)appendItems(cat)};
      check.onchange=()=>{for(const f of items){if(check.checked)selected.add(f.id);else selected.delete(f.id)}updateSelection()};
    }
    if(!records.length)$('groups').append(el('div','empty','Ничего не найдено по выбранным условиям.'));
    $('select-all').disabled=!records.length;$('clear-all').disabled=!records.length;updateSelection();
  }
  function appendItems(cat){
    const ref=groupRefs.get(cat);ref.body.querySelector('.more')?.remove();
    const end=Math.min(ref.shown+50,ref.items.length);const frag=document.createDocumentFragment();
    for(let i=ref.shown;i<end;i++){
      const f=ref.items[i], row=el('label','file-row'),check=el('input');check.type='checkbox';check.checked=selected.has(f.id);check.dataset.file=String(f.id);check.setAttribute('aria-label','Выбрать '+f.path);
      check.onchange=()=>{if(check.checked)selected.add(f.id);else selected.delete(f.id);updateSelection()};
      renderedItems.set(f.id,check);
      const copy=el('span','file-text');copy.append(el('b','',f.path),el('small','',cats[cat].reason));
      row.append(check,copy,el('span','file-size',fmt(f.size)));frag.append(row);
    }
    ref.shown=end;if(end<ref.items.length){const more=el('button','text-btn more','Показать ещё '+Math.min(50,ref.items.length-end)+' из '+(ref.items.length-end));more.onclick=()=>appendItems(cat);frag.append(more)}
    ref.body.append(frag);
  }
  function updateSelection(){
    let bytes=0;for(const f of records){if(selected.has(f.id))bytes+=f.size}
    for(const [id,checkbox] of renderedItems)checkbox.checked=selected.has(id);
    for(const {items,check} of groupRefs.values()){const n=items.reduce((a,f)=>a+Number(selected.has(f.id)),0);check.checked=n===items.length;check.indeterminate=n>0&&n<items.length}
    $('selected-count').textContent=selected.size?'Выбрано: '+selected.size+' · '+fmt(bytes):'Ничего не выбрано';
    $('make-plan').disabled=!selected.size;$('plan').hidden=true;
  }
  $('select-all').onclick=()=>{selected=new Set(records.map(f=>f.id));updateSelection()};
  $('clear-all').onclick=()=>{selected.clear();updateSelection()};
  $('make-plan').onclick=()=>{
    if(!selected.size)return;
    const items=records.filter(f=>selected.has(f.id));$('plan-list').replaceChildren();
    $('plan-summary').textContent=items.length+' файлов · '+fmt(sum(items))+' по размерам файлов. Реально освобождаемое место не определено.';
    for(const cat of activeTasks){const group=items.filter(f=>f.cat===cat);if(!group.length)continue;
      $('plan-list').append(el('li','',cats[cat].name+': '+group.length+' · '+fmt(sum(group))+'. '+(cat==='cache'?'Уточнить, какие программы создали данные, и закрыть их перед ручной очисткой.':cat==='projects'?'Проверить активные проекты, модели и возможность восстановления.':'Проверить назначение, необходимость хранения и возможный перенос.')));
    }
    $('plan').hidden=false;$('plan').scrollIntoView({block:'nearest'});
  };
  $('nav-clean').onclick=()=>{if(screen==='scanning')return;show(cleanScreen==='scanning'?'setup':cleanScreen)};
  $('nav-growth').onclick=()=>{if(screen==='scanning'){revision++;records=[];selected.clear();cleanScreen='setup'}show('growth')};
  $('go-clean').onclick=()=>show(cleanScreen==='scanning'?'setup':cleanScreen);
  // Only UI preferences are persisted. File metadata and selected paths are not.
  const pref=(key, fallback)=>{try{return localStorage.getItem('bytecarto-'+key)||fallback}catch{return fallback}};
  const save=(key,value)=>{try{localStorage.setItem('bytecarto-'+key,value)}catch{}};
  function theme(value){document.documentElement.dataset.theme=value==='dark'?'dark':'light';$('theme').textContent=value==='dark'?'☀':'☾';save('theme',value)}
  function skin(value){value=value==='raccoon'?'raccoon':'robot';document.documentElement.dataset.skin=value;$('skin').value=value;const name=value==='raccoon'?'Енот':'Картограф';$('mascot-label').textContent=name;$('mascot-heading').textContent=name.toUpperCase()+' ЗА РАБОТОЙ';$('advice-title').textContent=value==='raccoon'?'Совет Енота':'Совет Картографа';save('skin',value)}
  function winter(value){document.documentElement.dataset.winter=String(value);$('winter').setAttribute('aria-pressed',String(value));save('winter',String(value))}
  $('theme').onclick=()=>theme(document.documentElement.dataset.theme==='dark'?'light':'dark');
  $('skin').onchange=e=>skin(e.target.value);$('winter').onclick=()=>winter(document.documentElement.dataset.winter!=='true');
  theme(pref('theme','light'));skin(pref('skin','robot'));winter(pref('winter','false')==='true');taskState();show('setup');
})();
