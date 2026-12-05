(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {const e=document.createElement(tag); if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const MiB=1024**2, GiB=1024**3;
  const {cats,classify,fmt,sortModes,compareRows,validDate,summarizeSelection,inspectSelectedFolder}=globalThis.ByteCartoRules;
  const dateFormat=new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'2-digit',day:'2-digit'});
  const displayDate=v=>validDate(v)?dateFormat.format(new Date(v)):'Дата неизвестна';
  const demo = [
    ['Demo/AppData/Browser/Cache/entries.bin', 340*MiB],['Demo/AppData/VideoEditor/Cache/previews.dat', 630*MiB],
    ['Demo/AppData/Temp/old-render.tmp', 160*MiB],['Demo/AppData/IDE/Cache/index.bin', 93*MiB],
    ['Demo/Projects/site/node_modules/bundle.bin', 430*MiB],['Demo/Models/.ollama/blobs/model-A', 2.4*GiB],
    ['Demo/Models/huggingface/hub/model-B.bin', 1.7*GiB],['Demo/Projects/voice/.venv/runtime.bin', 570*MiB],
    ['Demo/Downloads/old-installer.iso', 1.5*GiB],['Demo/Downloads/materials.zip', 860*MiB],
    ['Demo/Videos/recording.mp4', 980*MiB],['Demo/Downloads/archive.zip', 260*MiB],
    ...Array.from({length:36},(_,i)=>['Demo/Documents/notes-'+(i+1)+'.txt',1024+i*1024])
  ].map(([path,size],i)=>({path,size:Math.round(size),mtime:Date.UTC(2026,0,i+1)}));
  const sum = items => items.reduce((a,f)=>a+f.size,0);
  let files=demo, source='demo', sourceName='Демо-диск', records=[], selected=new Set(), activeTasks=[], revision=0, screen='setup', cleanScreen='setup';
  let groupRefs=new Map(), renderedItems=new Map(), resultSort='size-desc', planRevision=0;
  const taskInputs=[...document.querySelectorAll('input[name=task]')];
  function chosen(){return taskInputs.filter(x=>x.checked).map(x=>x.value)}
  function show(id){screen=id;for(const name of ['setup','scanning','results','growth'])$(name).hidden=name!==id;
    const growth=id==='growth';$('nav-clean').classList.toggle('active',!growth);$('nav-growth').classList.toggle('active',growth);
    $('nav-clean').setAttribute('aria-current',growth?'false':'page');$('nav-growth').setAttribute('aria-current',growth?'page':'false');
    $('page-name').textContent=growth?'Что изменилось':'Освободить место';
    if(!growth)cleanScreen=id;window.scrollTo(0,0);syncMascot();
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
  const scopeDialog=$('scope-dialog');
  let topPlaces=[], committedScope=[], draftScope=[], browseTrail=[], scopeRows=[], scopeNext=0, scopeMore=false, scopeCapped=false, browseEpoch=0, scopeLoading=false;
  async function api(endpoint,body={}){
    const res=await fetch('/api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-ByteCarto-Token':nativeToken},body:JSON.stringify(body)});
    const result=await res.json();if(!res.ok)throw Error(result.error||'Локальный сканер недоступен.');return result.value;
  }
  function taskState(){const count=chosen().length;$('start').disabled=!count||!sourceReady||acquiring;$('start').replaceChildren(document.createTextNode(sourceReady&&source!=='demo'?'Показать результаты ':'Начать проверку '),el('span','','→'));$('task-count').textContent=count===0?'Ничего не выбрано':count===1?'Выбрана 1 задача':'Выбрано '+count+' задачи';$('toggle-tasks').textContent=count?'Снять все':'Выбрать все'}
  taskInputs.forEach(e=>e.addEventListener('change',taskState));
  $('toggle-tasks').onclick=()=>{const check=chosen().length===0;taskInputs.forEach(e=>e.checked=check);taskState()};
  const mascot=$('mascot-scene'), scanArt=mascot.parentElement;
  const moods={
    prepare:['Так, посмотрим…','Что тут хранится?'],
    left:['Загляну сюда…','Любопытно!'],
    right:['А здесь что?','Посмотрю поближе.'],
    ponder:['Хм…','Надо разобраться.'],
    focus:['Внимательно…','Не спешим.'],
    sort:['По полочкам!','Навожу порядок.'],
  };
  let mascotTimer=null,moodBag=[],lastMood='',mascotRunning=false;
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  function setMascotMood(mood){
    if(lastMood===mood)return;
    lastMood=mood;mascot.dataset.mood=mood;
    const lines=moods[mood];$('mascot-thought-line1').textContent=lines[0];$('mascot-thought-line2').textContent=lines[1];
  }
  function nextMascotMood(){
    if(!mascotRunning)return;
    if(!moodBag.length){moodBag=['left','right','ponder','focus','sort'];for(let i=moodBag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[moodBag[i],moodBag[j]]=[moodBag[j],moodBag[i]]}
      if(moodBag[0]===lastMood)[moodBag[0],moodBag[1]]=[moodBag[1],moodBag[0]];
    }
    setMascotMood(moodBag.shift());
    mascotTimer=setTimeout(nextMascotMood,1450+Math.random()*1100);
  }
  function syncMascot(){
    const visible=(screen==='scanning'||(screen==='setup'&&acquiring))&&!document.hidden;
    $('mascot-action').textContent=acquiring?'собирает метаданные':'разбирает файлы';
    if(visible&&!reducedMotion.matches){
      if(mascotRunning)return;mascotRunning=true;moodBag=[];setMascotMood('prepare');
      mascotTimer=setTimeout(nextMascotMood,1000);
    }else{
      clearTimeout(mascotTimer);mascotTimer=null;mascotRunning=false;setMascotMood('prepare');
    }
  }
  document.addEventListener('visibilitychange',syncMascot);
  reducedMotion.addEventListener('change',syncMascot);
  function collectVisual(enabled){
    $('collect-status').hidden=!enabled;$('setup-art').classList.toggle('collecting',enabled);
    if(enabled){$('setup-art').append(mascot)}else{scanArt.append(mascot)}syncMascot();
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
    $('source-name').textContent=name;$('source-desc').textContent='Подготовка области…';$('source-badge').replaceChildren(el('i'),document.createTextNode(' Сбор данных'));$('demo-reset').hidden=false;
    $('setup-notice').textContent='Сначала собираем метаданные. Можно изменить задачи, отменить или выбрать другую папку.';progressCollect(message,detail);taskState();return version;
  }
  function finishCollection(name,count,mode,detail){
    acquiring=false;sourceReady=true;source=mode;sourceName=name;sourceCount=count;collectVisual(false);
    $('source-name').textContent=name;$('source-desc').textContent=detail||count.toLocaleString('ru-RU')+' файлов изучено';
    $('source-badge').replaceChildren(el('i'),document.createTextNode(mode==='demo'?' Демонстрация':mode==='native'?' Локальная область':' Выбранная папка'));
    $('demo-reset').hidden=mode==='demo';
    $('setup-notice').textContent=mode==='demo'?'✦ Сначала покажем результаты и объясним их. Файлы останутся на месте.':mode==='native'?'✦ Метаданные уже собраны. Выбери задачи, затем открой результаты; повторный обход не нужен.':'✦ Анализируем только имена и размеры файлов, доступных браузеру. Их содержимое не отправляется. Открытие Проводника — в локальной версии.';
    taskState();
  }
  function failCollection(message){
    acquiring=false;sourceReady=false;source='pending';files=[];sourceCount=0;nativeStatus=null;collectVisual(false);
    $('source-name').textContent='Область не выбрана';$('source-desc').textContent='Выбери диски или папки';$('source-badge').replaceChildren(el('i'),document.createTextNode(' Нет области'));
    $('setup-notice').textContent=message;$('demo-reset').hidden=false;renderSourceTags([]);taskState();
  }
  async function cancelCollection(reset=false){
    const id=nativeStatus?.id;const version=++collectRevision;sourceReady=false;taskState();pickerPending=false;$('pick-folder').disabled=false;
    if(native){try{await api('cancel',{id})}catch{}}
    if(version!==collectRevision)return;
    $('folder').value='';resetResults();
    if(reset){files=demo;nativeStatus=null;renderSourceTags([]);finishCollection('Демо-диск',demo.length,'demo','Пример на вымышленных файлах')}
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
        nativeStatus=status;committedScope=status.locations||committedScope;renderSourceTags(committedScope);finishCollection(status.root,status.seen,'native',status.seen.toLocaleString('ru-RU')+' файлов изучено'+(status.partial?' · есть пропуски':''));return;
      }
      if(status.state==='error'||status.state==='idle'){failCollection(status.message||'Сбор остановлен. Выбери папку заново.');return}
      progressCollect('Собираю данные из выбранных мест…', (status.roots?.length>1&&Number.isInteger(status.currentRoot)?'Место '+(status.currentRoot+1)+' из '+status.roots.length+' · ':'')+status.seen.toLocaleString('ru-RU')+' файлов · '+status.directories.toLocaleString('ru-RU')+' папок'+(status.inaccessible||status.skipped?' · пропущено '+(status.inaccessible+status.skipped):'')+' · общий объём пока неизвестен');
      await pause(250);if(version!==collectRevision)return;
      try{const next=await api('status');if(next.id!==status.id){if(version===collectRevision)failCollection('Выбранная область изменилась. Выбери её заново.');return}status=next;nativeStatus=status}catch(e){if(version===collectRevision)failCollection(e.message);return}
    }
  }
  const normalizeScope=p=>p.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase();
  const samePlace=(a,b)=>normalizeScope(a.path)===normalizeScope(b.path);
  const parentOf=(a,b)=>normalizeScope(b.path).startsWith(normalizeScope(a.path)+'/');
  const covering=item=>draftScope.find(p=>parentOf(p,item));
  const exact=item=>draftScope.find(p=>samePlace(p,item));
  function renderSourceTags(items){
    const box=$('scope-tags');box.replaceChildren();box.hidden=!items.length;
    for(const p of items)box.append(el('span','scope-tag',p.label));
  }
  function toggleScope(item,checked){
    if(checked){
      if(covering(item)||exact(item))return;
      if(draftScope.length>=64&&!draftScope.some(p=>parentOf(item,p))){$('scope-confirm-label').textContent='До 64 независимых мест';return}
      draftScope=draftScope.filter(p=>!parentOf(item,p));draftScope.push(item);
    }else draftScope=draftScope.filter(p=>!samePlace(p,item));
    renderScope(true);
  }
  function placeRow(item){
    const ancestor=covering(item),selected=!!exact(item);
    const row=el('div','scope-row');row.dataset.placeId=item.id;row.dataset.chosen=String(!!ancestor||selected);
    const label=el('label'),check=el('input');check.type='checkbox';check.checked=selected||!!ancestor;check.disabled=!!ancestor;
    check.setAttribute('aria-label','Выбрать '+item.label);check.onchange=()=>toggleScope(item,check.checked);
    const icon=el('span','place-icon',item.kind==='disk'?'▤':item.kind==='quick'?'✦':'▰');
    const text=el('span','place-text');text.append(el('b','',item.label),el('small','',item.path+(ancestor?' · Уже входит в '+ancestor.label:item.description?' · '+item.description:'')));
    label.append(check,icon,text);const open=el('button','browse-place','Открыть →');open.setAttribute('aria-label','Открыть '+item.label);open.onclick=()=>void navigateFolder(item);
    row.append(label,open);return row;
  }
  function renderScope(preserve=false){
    const scrollers=[scopeDialog.querySelector('.scope-main'),scopeDialog.querySelector('.scope-browser'),scopeDialog.querySelector('.scope-chosen')];
    const scroll=preserve?scrollers.map(x=>x.scrollTop):[0,0,0];
    const active=preserve?document.activeElement:null,placeId=active?.closest('.scope-row')?.dataset.placeId;
    const allFocused=active?.id==='scope-all-disks';
    renderScopeContent();
    if(preserve){
      const target=allFocused?$('scope-all-disks'):placeId?[...scopeDialog.querySelectorAll('.scope-row')].find(x=>x.dataset.placeId===placeId)?.querySelector('input'):null;
      if(target&&!target.disabled)target.focus({preventScroll:true});
    }
    scrollers.forEach((x,i)=>x.scrollTop=scroll[i]);
  }
  function renderScopeContent(){
    const list=$('scope-list'),selected=$('scope-selected');list.replaceChildren();selected.replaceChildren();
    $('scope-count').textContent=String(draftScope.length);$('scope-apply').disabled=!draftScope.length;$('scope-clear').disabled=!draftScope.length;
    $('scope-confirm-label').textContent=draftScope.length?'Выбрано мест: '+draftScope.length:'Ничего не выбрано';
    if(!draftScope.length)selected.append(el('div','empty','Выбери всё, что хочешь проверить. По умолчанию ничего не выбрано.'));
    for(const item of draftScope){const chip=el('div','scope-chip'),copy=el('span');copy.append(el('b','',item.label),el('small','',item.path));const remove=el('button','scope-remove','×');remove.setAttribute('aria-label','Убрать '+item.label);remove.onclick=()=>toggleScope(item,false);chip.append(copy,remove);selected.append(chip)}
    const current=browseTrail.at(-1),atHome=!current;
    $('scope-home').hidden=atHome;$('scope-back').hidden=browseTrail.length<2;$('scope-location').textContent=atHome?'Доступные места':current.path;
    $('scope-more').hidden=atHome||!scopeMore||scopeLoading;
    if(scopeLoading){list.append(el('p','scope-message','Открываю список папок…'));return}
    if(atHome){
      const disks=topPlaces.filter(p=>p.kind==='disk'),quick=topPlaces.filter(p=>p.kind==='quick');
      if(!topPlaces.length){list.append(el('p','scope-message','Нет доступных локальных мест.'));return}
      if(disks.length){
        list.append(el('h4','','Диски'));
        const all=el('div','scope-row scope-quick-all'),label=el('label'),check=el('input');check.type='checkbox';check.id='scope-all-disks';check.checked=disks.every(p=>!!exact(p));check.indeterminate=!check.checked&&disks.some(p=>!!exact(p));
        const title=el('span','place-text');title.append(el('b','','Все локальные диски'),el('small','','Выбрать целиком · может занять время'));
        check.onchange=()=>{if(check.checked){for(const disk of disks){draftScope=draftScope.filter(p=>!samePlace(disk,p)&&!parentOf(disk,p));draftScope.push(disk)}}else draftScope=draftScope.filter(p=>!disks.some(d=>samePlace(d,p)));renderScope(true)};
        label.append(check,el('span','place-icon','▦'),title);all.append(label);list.append(all,...disks.map(placeRow));
      }
      if(quick.length){list.append(el('h4','','Быстрый доступ'),...quick.map(placeRow))}
    }else{
      list.append(el('h4','','Текущая папка'),placeRowCurrent(current),el('h4','','Вложенные папки'));
      if(scopeRows.length)list.append(...scopeRows.map(placeRow));else list.append(el('p','scope-message','Нет доступных вложенных папок.'));
      if(scopeCapped)list.append(el('p','scope-message','Список ограничен. Уточни область проверки.'));
    }
  }
  function placeRowCurrent(item){const row=placeRow(item);row.querySelector('.browse-place').remove();return row}
  async function openScope(){
    if(scopeDialog.open)return;
    draftScope=[...committedScope];browseTrail=[];scopeRows=[];scopeMore=false;scopeLoading=!topPlaces.length;scopeDialog.showModal();renderScope();
    if(!topPlaces.length){const epoch=++browseEpoch;try{const places=await api('places');if(epoch!==browseEpoch||!scopeDialog.open)return;topPlaces=places;scopeLoading=false;renderScope()}catch(e){if(epoch!==browseEpoch)return;scopeLoading=false;renderScope();$('scope-list').append(el('p','scope-message error',e.message))}}
  }
  async function loadFolder(item,append=false){
    const epoch=++browseEpoch,offset=append?scopeNext:0;scopeLoading=true;if(!append){scopeRows=[];scopeMore=false;scopeCapped=false}renderScope();
    try{
      const data=await api('browse',{id:item.id,offset});if(epoch!==browseEpoch||!scopeDialog.open)return;
      scopeRows=append?[...scopeRows,...data.folders]:data.folders;scopeNext=data.nextOffset;scopeMore=data.more;scopeCapped=data.capped;scopeLoading=false;renderScope();
    }catch(e){if(epoch!==browseEpoch||!scopeDialog.open)return;scopeLoading=false;renderScope();$('scope-list').append(el('p','scope-message error',e.message))}
  }
  async function navigateFolder(item){browseTrail.push(item);await loadFolder(item)}
  function scopeHome(){browseEpoch++;browseTrail=[];scopeRows=[];scopeLoading=false;scopeMore=false;renderScope()}
  $('scope-home').onclick=scopeHome;$('scope-back').onclick=()=>{browseTrail.pop();if(!browseTrail.length)scopeHome();else void loadFolder(browseTrail.at(-1))};
  $('scope-more').onclick=()=>{if(browseTrail.length)void loadFolder(browseTrail.at(-1),true)};
  $('scope-clear').onclick=()=>{draftScope=[];renderScope(true)};
  $('scope-close').onclick=$('scope-cancel').onclick=()=>scopeDialog.close();
  scopeDialog.addEventListener('close',()=>{if(scopeDialog.open)return;browseEpoch++;scopeLoading=false;scopeRows=[];browseTrail=[]});
  $('scope-apply').onclick=async()=>{
    if(!draftScope.length||!scopeDialog.open)return;
    const items=[...draftScope],previous=nativeStatus?.id;committedScope=items;scopeDialog.close();
    const title=items.length===1?items[0].label:items.length+' места';
    const version=beginCollection(title,'Подключаю выбранные места…','Область подтверждена. Начинаю сбор метаданных.');
    renderSourceTags(items);
    try{
      const status=await api('scope',{ids:items.map(p=>p.id)});
      if(version!==collectRevision){if(status?.id)void api('cancel',{id:status.id}).catch(()=>{});return}
      committedScope=status.locations||items;renderSourceTags(committedScope);void pollNative(version,status);
    }catch(e){if(version===collectRevision){if(previous)void api('cancel',{id:previous}).catch(()=>{});failCollection(e.message)}}
  };
  $('pick-folder').onclick=()=>{
    if(native){void openScope();return}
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
      for(;i<end;i++){const f=incoming[i],item={id:i,path:f.webkitRelativePath||f.name,size:f.size,mtime:validDate(f.lastModified)?f.lastModified:null};const cat=classify(item);if(cat){const cost=item.path.length*2+192;if(retained+cost>96*1024**2){partial=true;break}retained+=cost;candidates.push({...item,cat})}}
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
    $('pick-folder').textContent='Выбрать места ↗';$('native-stop').hidden=false;$('demo-reset').textContent='Попробовать демо';
    failCollection('Ничего не сканируется по умолчанию. Выбери один или несколько дисков, папок или важных системных мест.');
    $('native-stop').onclick=async()=>{try{await api('stop');collectRevision++;show('setup');failCollection('Локальный сеанс завершён. Закрой вкладку.');$('pick-folder').disabled=true;$('demo-reset').disabled=true}catch(e){$('setup-notice').textContent=e.message}};
    try{
      topPlaces=await api('places');const status=await api('status');
      if(initialRevision===collectRevision&&(status.state==='collecting'||status.state==='ready')){
        committedScope=status.locations||[];const version=beginCollection(status.root,'Возобновляю просмотр…','Снимок текущего локального сеанса.');renderSourceTags(committedScope);void pollNative(version,status)
      }
    }catch(e){$('setup-notice').textContent='Не удалось получить список дисков. '+e.message}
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
      for(;i<end;i++){const f=input[i],cat=classify(f);if(cat&&activeTasks.includes(cat)){records.push({id:i,path:f.path,size:f.size,mtime:f.mtime,cat});counts[cat]++}}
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
    groupRefs=new Map();renderedItems=new Map();$('groups').replaceChildren();$('result-sort').value=resultSort;
    const remote=source==='native', jobId=nativeStatus?.id;
    const groups=activeTasks.map(cat=>{
      const items=remote?null:records.filter(f=>f.cat===cat).sort(compareRows(resultSort));
      const totals=remote?(nativeStatus.totals[cat]||{count:0,size:0}):{count:items.length,size:sum(items)};
      return {cat,items,remote,jobId,...totals};
    });
    const total=groups.reduce((a,g)=>a+g.count,0),bytes=groups.reduce((a,g)=>a+g.size,0);
    $('total-size').textContent=fmt(bytes);$('total-files').textContent=total.toLocaleString('ru-RU');
    const cache=groups.find(g=>g.cat==='cache'&&g.count),project=groups.find(g=>g.cat==='projects'&&g.count);
    $('advice-copy').textContent=!total?'По выбранным условиям ничего не найдено. Попробуй другую папку или другую задачу.':cache?'Кандидаты на обслуживание: '+fmt(cache.size)+' временных данных и кэшей. Добавь нужные категории в план — покажу, где сосредоточен объём и какой сценарий подходит. Модели и проекты могут быть нужны.':project?'Модели и зависимости — '+fmt(project.size)+'. Добавь их в план, чтобы увидеть крупнейшие группы каталогов; работающие проекты сохраняем.':'Большие файлы могут быть кандидатами на перенос или архивирование. Выбери их и составь план.';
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
      const ref={...g,check,body,shown:0,loading:false,pageEpoch:0,all:false,exceptions:new Map(),selCount:0,selSize:0,rendered:new Map()};groupRefs.set(cat,ref);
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
    const ref=groupRefs.get(cat);if(!ref||ref.loading)return;ref.loading=true;const epoch=ref.pageEpoch,sort=resultSort;
    ref.body.querySelector('.more')?.remove();
    let items;
    try{items=ref.remote?await api('page',{id:ref.jobId,cat,offset:ref.shown,sort}):ref.items.slice(ref.shown,ref.shown+50)}
    catch(e){if(groupRefs.get(cat)===ref&&ref.pageEpoch===epoch){ref.body.append(el('div','file-error',e.message));ref.loading=false}return}
    if(groupRefs.get(cat)!==ref||ref.pageEpoch!==epoch)return;
    const frag=document.createDocumentFragment();
    for(const f of items){
      const row=el('div','file-row'),label=el('label','file-check'),check=el('input');check.type='checkbox';check.checked=isSelected(ref,f.id);check.dataset.file=String(f.id);check.setAttribute('aria-label','Выбрать '+f.path);
      check.onchange=()=>{setItem(ref,f,check.checked);updateSelection()};ref.rendered.set(f.id,check);
      const copy=el('span','file-text');const displayPath=ref.remote&&nativeStatus?.roots?.[f.rootIndex]?nativeStatus.roots[f.rootIndex].replace(/[\\/]+$/,'')+'\\'+f.path:f.path;copy.append(el('b','',displayPath),el('small','',cats[cat].reason));
      label.append(check,copy);row.append(label,el('span','file-modified',displayDate(f.mtime)),el('span','file-size',fmt(f.size)));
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
  $('result-sort').onchange=()=>{
    const mode=$('result-sort').value;if(!sortModes.includes(mode))return;resultSort=mode;
    for(const [cat,ref] of groupRefs){
      ref.pageEpoch++;ref.shown=0;ref.loading=false;ref.rendered.clear();ref.body.replaceChildren();
      if(!ref.remote)ref.items.sort(compareRows(mode));
      if(!ref.body.hidden)void appendItems(cat);
    }
  };
  function updateSelection(){
    let count=0, bytes=0;
    for(const ref of groupRefs.values()){
      for(const [id,checkbox] of ref.rendered)checkbox.checked=isSelected(ref,id);
      ref.check.checked=ref.selCount===ref.count;ref.check.indeterminate=ref.selCount>0&&ref.selCount<ref.count;
      count+=ref.selCount;bytes+=ref.selSize;
    }
    $('selected-count').textContent=count?'Выбрано: '+count.toLocaleString('ru-RU')+' · '+fmt(bytes):'Ничего не выбрано';
    $('make-plan').disabled=!count;$('plan').hidden=true;planRevision++;
  }
  $('select-all').onclick=()=>{for(const ref of groupRefs.values())setGroup(ref,true);updateSelection()};
  $('clear-all').onclick=()=>{for(const ref of groupRefs.values())setGroup(ref,false);updateSelection()};
  const planSteps={
    cache:{step:'Обслуживание приложений',tag:'Кандидаты на обслуживание',detail:'Используй встроенную очистку кэша соответствующего приложения; сначала убедись, что открытые задачи завершены. Название папки — не гарантия безопасного удаления.'},
    large:{step:'Освободить место переносом',tag:'Перенос или архив',detail:'Рассмотри перенос больших файлов или архивирование на другой диск. Не удаляй оригинал до проверки копии.'},
    projects:{step:'Сохранить работающие проекты',tag:'Нужен контекст',detail:'Отдели используемые модели и зависимости от устаревших. Удалять через менеджер моделей или зависимостей можно только после проверки проекта.'}
  };
  function planSpec(refs){return refs.map(r=>({cat:r.cat,all:r.all,ids:[...r.exceptions.keys()]}))}
  function possibleOwner(path){
    const parts=path.toLowerCase().replaceAll('\\','/').split('/');
    const known=[['Яндекс Музыка',['yandexmusic','yandex music','yandex.music']],['Perplexity',['perplexity']],['Chrome',['chrome']],['Firefox',['firefox']],['Codex',['.codex','codex']],['Claude',['.claude','claude']],['Ollama',['.ollama','ollama']],['Hugging Face',['huggingface']]];
    return known.find(([,markers])=>markers.some(m=>parts.includes(m)))?.[0]||null;
  }
  function showFolderFacts(panel,stats,title){
    panel.replaceChildren();
    const owner=possibleOwner(title),intro=el('div','folder-facts-intro');
    intro.append(el('b','',owner?'Возможное приложение: '+owner:'Назначение приложения не определено'),el('small','',owner?'Совпадение имени сегмента пути, не проверенная принадлежность.':'Для точного определения нужно сопоставление с проверенными правилами приложения.'));
    panel.append(intro,el('p','folder-facts-label','Изменены, среди выбранных файлов:'));
    const ages=el('div','folder-age-grid');
    for(const [key,label] of [['recent','До 30 дней'],['middle','31–90 дней'],['old','Более 90 дней'],['unknown','Дата неизвестна']]){
      const group=stats.age[key],cell=el('div','folder-age');cell.append(el('small','',label),el('strong','',fmt(group.size)),el('span','',group.count.toLocaleString('ru-RU')+' шт.'));ages.append(cell)
    }
    panel.append(ages);
    if(stats.types.length){const types=el('div','folder-type-list');for(const type of stats.types){const row=el('div','folder-type');row.append(el('b','',type.name),el('span','',fmt(type.size)+' · '+type.count.toLocaleString('ru-RU')+' шт.'));types.append(row)}panel.append(el('p','folder-facts-label','Крупнейшие группы расширений'),types)}
    if(stats.categories.cache.count)panel.append(el('p','folder-facts-caution','Есть кандидаты на обслуживание кэша. Дата изменения не означает, что файл больше не используется; не удаляй только из-за возраста.'));
    if(stats.categories.projects.count)panel.append(el('p','folder-facts-caution','Есть данные проектов и моделей: сначала выясни зависимости и используемые версии.'));
    panel.append(el('small','folder-facts-disclaimer','Метаданные выбранного снимка · без чтения содержимого · не ИИ. Подтверждённая очистка ещё не реализована.'));
  }
  function renderPlanFolders(stats,spec,refs,version){
    const target=$('plan-top');target.replaceChildren();const info=$('plan-details');
    info.textContent=stats.overflow.count?'Часть групп не поместилась в лимит. Показаны крупнейшие среди учтённых групп.':stats.folderCount+' групп по первым уровням каталогов; показано до 5 крупнейших.';
    for(const item of stats.top){
      const root=item.rootIndex!==null?nativeStatus?.roots?.[item.rootIndex]:null;
      const title=root?root.replace(/[\\/]+$/,'')+(item.folder==='.'?'':'\\'+item.folder.replaceAll('/','\\')):item.folder;
      const row=el('div','plan-folder');const copy=el('div','plan-folder-copy');copy.append(el('b','',title),el('small','',item.count.toLocaleString('ru-RU')+' файлов'));
      const meter=el('div','plan-meter'),fill=el('span');fill.style.width=(stats.size?item.size/stats.size*100:0)+'%';meter.append(fill);
      row.append(copy,el('strong','',fmt(item.size)),meter);
      const actions=el('div','folder-actions'),details=el('div','folder-facts');details.hidden=true;details.setAttribute('role','status');
      const analyze=el('button','text-btn folder-analyze','✦ Анализ группы');analyze.setAttribute('aria-expanded','false');
      analyze.onclick=async()=>{
        if(!details.hidden){details.hidden=true;analyze.setAttribute('aria-expanded','false');return}
        details.hidden=false;analyze.setAttribute('aria-expanded','true');analyze.disabled=true;details.textContent='Изучаю метаданные группы…';
        try{
          const facts=item.folderId?await api('plan-inspect',{id:nativeStatus.id,folderId:item.folderId}):inspectSelectedFolder(Object.fromEntries(refs.map(r=>[r.cat,r.items])),spec,item);
          if(version===planRevision)showFolderFacts(details,facts,title);
        }catch(e){if(version===planRevision)details.textContent=e.message}
        finally{analyze.disabled=false}
      };
      actions.append(analyze);
      if(item.folderId){
        const open=el('button','text-btn folder-open','Открыть папку ↗'),feedback=el('small','folder-feedback');feedback.setAttribute('role','status');
        open.onclick=async()=>{open.disabled=true;feedback.textContent='';try{await api('plan-reveal',{id:nativeStatus.id,folderId:item.folderId})}catch(e){feedback.textContent=e.message}finally{open.disabled=false}};
        actions.append(open,feedback);
      }
      row.append(actions,details);target.append(row);
    }
  }
  $('make-plan').onclick=async()=>{
    const refs=[...groupRefs.values()].filter(g=>g.selCount);if(!refs.length)return;
    const version=++planRevision,count=refs.reduce((a,g)=>a+g.selCount,0),size=refs.reduce((a,g)=>a+g.selSize,0);
    $('plan-list').replaceChildren();$('plan-top').replaceChildren();$('plan-summary').textContent=count.toLocaleString('ru-RU')+' файлов · '+fmt(size)+' по размерам файлов. Реально освобождаемое место не определено.';
    const biggest=[...refs].sort((a,b)=>b.selSize-a.selSize)[0];
    $('plan-insight').textContent='Больше всего в выбранном занимает «'+cats[biggest.cat].name+'» — '+fmt(biggest.selSize)+(size?' ('+Math.round(biggest.selSize/size*100)+'% выбранного объёма).':'.')+' Начни с соответствующего сценария, а не с просмотра каждого файла.';
    for(const {cat,selCount,selSize} of [...refs].sort((a,b)=>b.selSize-a.selSize)){
      const step=planSteps[cat],card=el('article','plan-step'),head=el('div','plan-step-head'),copy=el('div');copy.append(el('small','plan-tag',step.tag),el('h3','',step.step),el('p','',cats[cat].name+' · '+selCount.toLocaleString('ru-RU')+' файлов'));
      head.append(icon(cat),copy,el('strong','',fmt(selSize)));card.append(head);
      const meter=el('div','plan-meter'),fill=el('span');fill.style.width=(size?selSize/size*100:0)+'%';meter.append(fill);card.append(meter,el('p','plan-detail',step.detail));
      const actions=el('div','plan-step-actions'),review=el('button','text-btn','Открыть категорию ↗'),remove=el('button','text-btn','Убрать из выбора');
      review.onclick=()=>{const toggle=document.querySelector('[data-cat="'+cat+'"]'),ref=groupRefs.get(cat);if(ref?.body.hidden)toggle.click();toggle?.scrollIntoView({block:'center'});toggle?.focus({preventScroll:true})};
      remove.onclick=()=>{setGroup(groupRefs.get(cat),false);updateSelection();if(!$('make-plan').disabled)$('make-plan').click();else $('make-plan').scrollIntoView({block:'center'})};
      actions.append(review,remove);card.append(actions);$('plan-list').append(card);
    }
    $('plan').hidden=false;$('plan-details').textContent='Группирую выбранные файлы по каталогам…';$('plan-title').focus({preventScroll:true});$('plan').scrollIntoView({block:'start'});
    try{
      const spec=planSpec(refs);let stats;
      if(source==='native'){
        if(spec.reduce((n,x)=>n+x.ids.length,0)>500){$('plan-details').textContent='Для этой сложной выборки показаны точные итоги категорий, но детализация по папкам ограничена.';return}
        stats=await api('plan',{id:nativeStatus.id,spec});
      }else stats=summarizeSelection(Object.fromEntries(refs.map(r=>[r.cat,r.items])),spec);
      if(version!==planRevision)return;
      if(stats.count!==count||stats.size!==size)throw Error('Снимок выбора изменился.');
      renderPlanFolders(stats,spec,refs,version);
    }catch(e){if(version===planRevision)$('plan-details').textContent='Детализация не получена. Итоги выбранных категорий показаны выше.'}
  };
  $('plan-back').onclick=()=>{$('plan').hidden=true;planRevision++;$('result-sort').scrollIntoView({block:'center'});$('result-sort').focus({preventScroll:true})};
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
