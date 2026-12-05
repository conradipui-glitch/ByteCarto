(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {const e=document.createElement(tag); if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const MiB=1024**2, GiB=1024**3;
  const {cats,classify,fmt}=globalThis.ByteCartoRules;
  const demo = [
    ['Demo/AppData/Browser/Cache/entries.bin', 340*MiB],['Demo/AppData/VideoEditor/Cache/previews.dat', 630*MiB],
    ['Demo/AppData/Temp/old-render.tmp', 160*MiB],['Demo/AppData/IDE/Cache/index.bin', 93*MiB],
    ['Demo/Projects/site/node_modules/bundle.bin', 430*MiB],['Demo/Models/.ollama/blobs/model-A', 2.4*GiB],
    ['Demo/Models/huggingface/hub/model-B.bin', 1.7*GiB],['Demo/Projects/voice/.venv/runtime.bin', 570*MiB],
    ['Demo/Downloads/old-installer.iso', 1.5*GiB],['Demo/Downloads/materials.zip', 860*MiB],
    ['Demo/Videos/recording.mp4', 980*MiB],['Demo/Downloads/archive.zip', 260*MiB],
    ...Array.from({length:36},(_,i)=>['Demo/Documents/notes-'+(i+1)+'.txt',1024+i*1024])
  ].map(([path,size])=>({path,size:Math.round(size)}));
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
  let sourceCount=demo.length, acquiring=false, sourceReady=true, nativeStatus=null, pickerPending=false, collectRevision=0;
  let nativeToken=null;
  if(location.protocol==='http:'&&location.hostname==='127.0.0.1'){
    try{
      const fragment=location.hash.slice(1);
      if(/^[a-f0-9]{64}$/.test(fragment)){sessionStorage.setItem('bytecarto-local-token',fragment);history.replaceState(null,'',location.pathname)}
      nativeToken=sessionStorage.getItem('bytecarto-local-token');
    }catch{}
  }
  const native=!!nativeToken;
  async function api(endpoint,body={}){
    const res=await fetch('/api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-ByteCarto-Token':nativeToken},body:JSON.stringify(body)});
    const result=await res.json();if(!res.ok)throw Error(result.error||'Локальный сканер недоступен.');return result.value;
  }
  function taskState(){const count=chosen().length;$('start').disabled=!count||!sourceReady||acquiring;$('start').replaceChildren(document.createTextNode(sourceReady&&source!=='demo'?'Показать результаты ':'Начать проверку '),el('span','','→'));$('task-count').textContent=count===0?'Ничего не выбрано':count===1?'Выбрана 1 задача':'Выбрано '+count+' задачи';$('toggle-tasks').textContent=count?'Снять все':'Выбрать все'}
  taskInputs.forEach(e=>e.addEventListener('change',taskState));
  $('toggle-tasks').onclick=()=>{const check=chosen().length===0;taskInputs.forEach(e=>e.checked=check);taskState()};
  const mascot=$('mascot-scene'), scanArt=mascot.parentElement;
  function collectVisual(enabled){
    $('collect-status').hidden=!enabled;$('setup-art').classList.toggle('collecting',enabled);
    if(enabled){$('setup-art').append(mascot)}else{scanArt.append(mascot)}
  }
  function progressCollect(message,detail,done,total){
    $('collect-message').textContent=message;$('collect-count').textContent=detail;
    const known=Number.isFinite(total)&&total>0;
    $('collect-fill').parentElement.classList.toggle('indeterminate',!known);
    $('collect-fill').style.width=known?Math.min(100,done/total*100)+'%':'';
  }
  function resetResults(){records=[];selected.clear();$('plan').hidden=true}
  function beginCollection(name,message,detail){
    const version=++collectRevision;acquiring=true;sourceReady=false;source='pending';sourceName=name;sourceCount=0;files=[];nativeStatus=null;resetResults();collectVisual(true);
    $('source-name').textContent=name;$('source-desc').textContent='Подготовка области…';$('source-badge').replaceChildren(el('i'),document.createTextNode(' Сбор папки'));$('demo-reset').hidden=false;
    $('setup-notice').textContent='Сначала собираем метаданные. Можно изменить задачи, отменить или выбрать другую папку.';progressCollect(message,detail);taskState();return version;
  }
  function finishCollection(name,count,mode,detail){
    acquiring=false;sourceReady=true;source=mode;sourceName=name;sourceCount=count;collectVisual(false);
    $('source-name').textContent=name;$('source-desc').textContent=detail||count.toLocaleString('ru-RU')+' файлов изучено';
    $('source-badge').replaceChildren(el('i'),document.createTextNode(mode==='demo'?' Демонстрация':mode==='native'?' Локальная папка':' Выбранная папка'));
    $('demo-reset').hidden=mode==='demo';
    $('setup-notice').textContent=mode==='demo'?'✦ Сначала покажем результаты и объясним их. Файлы останутся на месте.':mode==='native'?'✦ Метаданные уже собраны. Выбери задачи, затем открой результаты; повторный обход не нужен.':'✦ Анализируем только имена и размеры файлов, доступных браузеру. Их содержимое не отправляется. Открытие Проводника — в локальной версии.';
    taskState();
  }
  function failCollection(message){
    acquiring=false;sourceReady=false;source='pending';files=[];sourceCount=0;nativeStatus=null;collectVisual(false);
    $('source-name').textContent='Папка не выбрана';$('source-desc').textContent='Можно выбрать заново';$('source-badge').replaceChildren(el('i'),document.createTextNode(' Нет папки'));
    $('setup-notice').textContent=message;$('demo-reset').hidden=false;taskState();
  }
  async function cancelCollection(reset=false){
    const id=nativeStatus?.id;const version=++collectRevision;sourceReady=false;taskState();pickerPending=false;$('pick-folder').disabled=false;$('places').disabled=false;
    if(native){try{await api('cancel',{id,cancelPicker:true})}catch{}}
    if(version!==collectRevision)return;
    $('folder').value='';resetResults();
    if(reset){files=demo;nativeStatus=null;finishCollection('Демо-диск',demo.length,'demo','Пример на вымышленных файлах')}
    else failCollection('Сбор отменён. Выбери папку заново или верни демо.');
  }
  $('cancel-collect').onclick=()=>void cancelCollection();
  $('demo-reset').onclick=()=>void cancelCollection(true);
  async function pollNative(version,status){
    if(version!==collectRevision)return;
    nativeStatus=status;
    while(version===collectRevision){
      $('source-name').textContent=status.root||sourceName;
      if(status.state==='ready'){
        nativeStatus=status;finishCollection(status.root,status.seen,'native',status.seen.toLocaleString('ru-RU')+' файлов изучено'+(status.partial?' · есть пропуски':''));return;
      }
      if(status.state==='error'||status.state==='idle'){failCollection(status.message||'Сбор остановлен. Выбери папку заново.');return}
      progressCollect('Собираю данные из папки…',status.seen.toLocaleString('ru-RU')+' файлов · '+status.directories.toLocaleString('ru-RU')+' папок'+(status.inaccessible||status.skipped?' · пропущено '+(status.inaccessible+status.skipped):'')+' · общий объём пока неизвестен');
      await pause(250);if(version!==collectRevision)return;
      try{const next=await api('status');if(next.id!==status.id){if(version===collectRevision)failCollection('Выбранная область изменилась. Выбери её заново.');return}status=next;nativeStatus=status}catch(e){if(version===collectRevision)failCollection(e.message);return}
    }
  }
  async function pickNative(place){
    if(pickerPending)return;
    const previous=nativeStatus?.id;
    const version=beginCollection(place?'Выбранное место':'Выбор папки…',place?'Подключаю папку…':'Открываю выбор папки…','Сбор начнётся после подтверждения местоположения.');
    pickerPending=true;$('pick-folder').disabled=true;$('places').disabled=true;
    try{
      if(previous)await api('cancel',{id:previous});
      if(version!==collectRevision)return;
      const status=await api(place?'place':'pick',place?{id:place}:{});
      if(version!==collectRevision){if(status?.id)void api('cancel',{id:status.id}).catch(()=>{});return}
      if(!status){failCollection('Выбор папки отменён. Можно выбрать заново.');return}
      void pollNative(version,status);
    }catch(e){if(version===collectRevision)failCollection(e.message)}
    finally{if(version===collectRevision){pickerPending=false;$('pick-folder').disabled=false;$('places').disabled=false;$('places').value=''}}
  }
  $('pick-folder').onclick=()=>{
    if(native){void pickNative();return}
    if(pickerPending)return;
    const version=beginCollection('Выбор папки…','Ожидаю список от браузера…','Браузер готовит список до передачи ByteCarto. На этом этапе счётчик недоступен.');
    pickerPending=true;$('pick-folder').disabled=true;
    $('folder').value='';
    try{$('folder').click()}catch{if(version===collectRevision){pickerPending=false;$('pick-folder').disabled=false;failCollection('Без выбора папки не удалось начать сбор.')}}
  };
  $('folder').addEventListener('cancel',()=>{pickerPending=false;$('pick-folder').disabled=false;if(acquiring)failCollection('Выбор отменён. Можно выбрать папку заново.')});
  $('folder').addEventListener('change',async e=>{
    pickerPending=false;$('pick-folder').disabled=false;
    const incoming=e.target.files;
    if(!incoming.length){failCollection('В папке нет переданных браузером файлов.');return}
    const name=(incoming[0].webkitRelativePath||incoming[0].name).split('/')[0]||'Выбранная папка', total=incoming.length;
    const version=beginCollection(name,'Собираю данные из папки…','Получено от браузера '+total.toLocaleString('ru-RU')+' записей.');
    const candidates=[];let retained=0,partial=false;
    for(let i=0;i<total;){
      if(version!==collectRevision)return;
      const end=Math.min(total,i+512);
      for(;i<end;i++){const f=incoming[i],item={id:i,path:f.webkitRelativePath||f.name,size:f.size};const cat=classify(item);if(cat){const cost=item.path.length*2+192;if(retained+cost>96*1024**2){partial=true;break}retained+=cost;candidates.push({...item,cat})}}
      progressCollect('Собираю данные из папки…',i.toLocaleString('ru-RU')+' / '+total.toLocaleString('ru-RU')+' файлов изучено',i,total);
      if(partial)break;
      await pause(0);
    }
    if(version!==collectRevision)return;
    e.target.value='';files=candidates;finishCollection(name,total,'folder',total.toLocaleString('ru-RU')+' записей от браузера'+(partial?' · ограничение памяти':''));
    nativeStatus=partial?{partial:true,capped:true}:null;
  });
  async function initNative(){
    const initialRevision=collectRevision;
    $('places').hidden=false;$('native-stop').hidden=false;
    $('native-stop').onclick=async()=>{try{await api('stop');collectRevision++;show('setup');failCollection('Локальный сеанс завершён. Закрой вкладку.');$('pick-folder').disabled=true;$('places').disabled=true;$('demo-reset').disabled=true}catch(e){$('setup-notice').textContent=e.message}};
    $('places').onchange=e=>{if(e.target.value)void pickNative(e.target.value)};
    try{const locations=await api('places');for(const place of locations){const o=el('option','',place.label);o.value=place.id;$('places').append(o)};const status=await api('status');if(initialRevision===collectRevision&&(status.state==='collecting'||status.state==='ready')){const v=beginCollection(status.root,'Возобновляю просмотр…','Снимок текущего локального сеанса.');void pollNative(v,status)}}
    catch(e){$('setup-notice').textContent='Не удалось получить список дисков. '+e.message}
  }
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
    if(!chosen().length||!sourceReady||acquiring||screen!=='setup')return;
    if(source!=='demo'){activeTasks=chosen();records=source==='folder'?files.filter(f=>activeTasks.includes(f.cat)):[];selected.clear();renderResults();show('results');return}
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
    const remote=source==='native', jobId=nativeStatus?.id;
    const groups=activeTasks.map(cat=>{
      const items=remote?null:records.filter(f=>f.cat===cat).sort((a,b)=>b.size-a.size||a.id-b.id);
      const totals=remote?(nativeStatus.totals[cat]||{count:0,size:0}):{count:items.length,size:sum(items)};
      return {cat,items,remote,jobId,...totals};
    });
    const total=groups.reduce((a,g)=>a+g.count,0),bytes=groups.reduce((a,g)=>a+g.size,0);
    $('total-size').textContent=fmt(bytes);$('total-files').textContent=total.toLocaleString('ru-RU');
    const cache=groups.find(g=>g.cat==='cache'&&g.count),project=groups.find(g=>g.cat==='projects'&&g.count);
    $('advice-copy').textContent=!total?'По выбранным условиям ничего не найдено. Попробуй другую папку или другую задачу.':cache?'Начни с просмотра временных файлов и кэшей. В этой группе '+fmt(cache.size)+'. Модели, проекты и большие файлы проверяй отдельно — они могут быть нужны.':project?'Сначала проверь назначение моделей и зависимостей. Не удаляй их, если используешь проект или хочешь сохранить локальную модель.':'Начни с самых больших файлов. Проверь, не нужны ли они или можно ли перенести их на другой диск.';
    const coverage=$('result-coverage');coverage.hidden=source==='demo';
    coverage.textContent=remote?('Просмотрено '+sourceCount.toLocaleString('ru-RU')+' файлов. '+(nativeStatus.partial?'Есть пропуски: недоступно '+nativeStatus.inaccessible+', ссылки/прочее '+nativeStatus.skipped+(nativeStatus.capped?', сработал лимит сканера':'')+'. Результат неполный. ':'Это снимок на момент проверки. ')+'Размеры файлов не равны объёму, который можно освободить.'):('Браузер передал '+sourceCount.toLocaleString('ru-RU')+' записей. '+(nativeStatus?.capped?'Сработал лимит памяти: часть записей не обработана. ':'')+'Полнота списка неизвестна. Открытие в Проводнике доступно в локальной версии.');
    for(const g of groups){
      const {cat,count,size}=g;if(!count)continue;
      const group=el('div','group'), head=el('div','group-head'), check=el('input');check.type='checkbox';check.setAttribute('aria-label','Выбрать все: '+cats[cat].name);check.dataset.group=cat;
      const toggle=el('button','group-toggle');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','files-'+cat);toggle.dataset.cat=cat;
      const title=el('div','group-title');title.append(el('b','',cats[cat].name),el('small','',count.toLocaleString('ru-RU')+' файлов · '+(cat==='cache'?'проверить назначение':'решение вручную')));
      toggle.append(icon(cat),title,el('span','group-size',fmt(size)),el('span','chevron','⌄'));
      head.append(check,toggle);group.append(head);
      const body=el('div','group-body');body.id='files-'+cat;body.hidden=true;group.append(body);$('groups').append(group);
      const ref={...g,check,body,shown:0,loading:false,all:false,exceptions:new Map(),selCount:0,selSize:0,rendered:new Map()};groupRefs.set(cat,ref);
      toggle.onclick=()=>{body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));if(!body.hidden&&!ref.shown)void appendItems(cat)};
      check.onchange=()=>{setGroup(ref,check.checked);updateSelection()};
    }
    if(!total)$('groups').append(el('div','empty','Ничего не найдено по выбранным условиям.'));
    $('select-all').disabled=!total;$('clear-all').disabled=!total;updateSelection();
  }
  const isSelected=(ref,id)=>ref.all?!ref.exceptions.has(id):ref.exceptions.has(id);
  function setGroup(ref,all){ref.all=all;ref.exceptions.clear();ref.selCount=all?ref.count:0;ref.selSize=all?ref.size:0}
  function setItem(ref,file,checked){
    if(checked===isSelected(ref,file.id))return;
    if(checked===ref.all)ref.exceptions.delete(file.id);else ref.exceptions.set(file.id,file.size);
    ref.selCount+=checked?1:-1;ref.selSize+=checked?file.size:-file.size;
  }
  async function appendItems(cat){
    const ref=groupRefs.get(cat);if(!ref||ref.loading)return;ref.loading=true;
    ref.body.querySelector('.more')?.remove();
    let items;
    try{items=ref.remote?await api('page',{id:ref.jobId,cat,offset:ref.shown}):ref.items.slice(ref.shown,ref.shown+50)}
    catch(e){if(groupRefs.get(cat)===ref)ref.body.append(el('div','file-error',e.message));ref.loading=false;return}
    if(groupRefs.get(cat)!==ref)return;
    const frag=document.createDocumentFragment();
    for(const f of items){
      const row=el('div','file-row'),label=el('label','file-check'),check=el('input');check.type='checkbox';check.checked=isSelected(ref,f.id);check.dataset.file=String(f.id);check.setAttribute('aria-label','Выбрать '+f.path);
      check.onchange=()=>{setItem(ref,f,check.checked);updateSelection()};ref.rendered.set(f.id,check);
      const copy=el('span','file-text');copy.append(el('b','',f.path),el('small','',cats[cat].reason));
      label.append(check,copy);row.append(label,el('span','file-size',fmt(f.size)));
      if(ref.remote){
        const open=el('button','text-btn reveal','Проводник ↗');open.title='Открыть папку и выделить файл';
        open.onclick=async()=>{open.disabled=true;copy.querySelector('.file-error')?.remove();try{await api('reveal',{id:ref.jobId,fileId:f.id})}catch(e){copy.append(el('small','file-error',e.message))}finally{open.disabled=false}};
        row.append(open);
      }
      frag.append(row);
    }
    ref.shown+=items.length;ref.loading=false;
    if(ref.shown<ref.count&&items.length){const more=el('button','text-btn more','Показать ещё '+Math.min(50,ref.count-ref.shown)+' из '+(ref.count-ref.shown).toLocaleString('ru-RU'));more.onclick=()=>void appendItems(cat);frag.append(more)}
    ref.body.append(frag);
  }
  function updateSelection(){
    let count=0, bytes=0;
    for(const ref of groupRefs.values()){
      for(const [id,checkbox] of ref.rendered)checkbox.checked=isSelected(ref,id);
      ref.check.checked=ref.selCount===ref.count;ref.check.indeterminate=ref.selCount>0&&ref.selCount<ref.count;
      count+=ref.selCount;bytes+=ref.selSize;
    }
    $('selected-count').textContent=count?'Выбрано: '+count.toLocaleString('ru-RU')+' · '+fmt(bytes):'Ничего не выбрано';
    $('make-plan').disabled=!count;$('plan').hidden=true;
  }
  $('select-all').onclick=()=>{for(const ref of groupRefs.values())setGroup(ref,true);updateSelection()};
  $('clear-all').onclick=()=>{for(const ref of groupRefs.values())setGroup(ref,false);updateSelection()};
  $('make-plan').onclick=()=>{
    const refs=[...groupRefs.values()].filter(g=>g.selCount);if(!refs.length)return;
    const count=refs.reduce((a,g)=>a+g.selCount,0),size=refs.reduce((a,g)=>a+g.selSize,0);
    $('plan-list').replaceChildren();$('plan-summary').textContent=count.toLocaleString('ru-RU')+' файлов · '+fmt(size)+' по размерам файлов. Реально освобождаемое место не определено.';
    for(const {cat,selCount,selSize} of refs)$('plan-list').append(el('li','',cats[cat].name+': '+selCount.toLocaleString('ru-RU')+' · '+fmt(selSize)+'. '+(cat==='cache'?'Уточнить, какие программы создали данные, и закрыть их перед ручной очисткой.':cat==='projects'?'Проверить активные проекты, модели и возможность восстановления.':'Проверить назначение, необходимость хранения и возможный перенос.')));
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
  theme(pref('theme','light'));skin(pref('skin','robot'));winter(pref('winter','false')==='true');taskState();show('setup');if(native)void initNative();
})();
