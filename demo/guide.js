(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const dialog=$('guide-dialog'),film=$('guide-film'),launcher=$('open-guide');
  const chapters=[
    {short:'Почему',kicker:'ПОЧЕМУ BYTECARTO',title:'Куда исчезает место?',text:'Вчера всё помещалось. Сегодня диск снова заполнен. Хочется знать, что заняло место, а не угадывать.',note:'Знакомая история?',duration:6800},
    {short:'Карта',kicker:'ВМЕСТО ДОГАДОК — КАРТА',title:'Посмотри на диск иначе.',text:'Выбери диски или папки. ByteCarto соберёт имена, размеры и даты файлов локально — без чтения содержимого и без отправки данных.',note:'Ты сам выбираешь область',duration:8500},
    {short:'Порядок',kicker:'ПОНИМАТЬ, А НЕ ПЕРЕБИРАТЬ',title:'Разложим всё по полочкам.',text:'Кэши, модели, зависимости и большие файлы окажутся в понятных категориях. Сортируй их и выбирай целые группы, а не тысячи строк по одной.',note:'Факты вместо догадок',duration:8500},
    {short:'Решение',kicker:'ОТ ОБЪЁМА К РЕШЕНИЮ',title:'Не всё лишнее — мусор.',text:'План покажет самые объёмные группы и предложит сценарии: обслуживание, перенос или сохранение важных проектов. Пока без автоматического удаления.',note:'Решение остаётся за тобой',duration:9000},
    {short:'Будущее',kicker:'МЕСТО, КОТОРОЕ МЫ ПОМНИМ',title:'Что изменилось со вчера?',text:'Следующий шаг — постоянная локальная история и сравнение снимков, чтобы понимать, куда уходит место со временем. Сейчас история — лабораторное демо.',note:'История и фоновый индекс — в разработке',duration:8500}
  ];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let index=0,elapsed=0,playing=false,frame=0,lastTime=null,finished=false,resumeOnVisible=false;
  const scenes=[...film.querySelectorAll('[data-guide-art]')];
  const steps=chapters.map((chapter,i)=>{
    const button=document.createElement('button');button.type='button';button.className='guide-chapter';button.setAttribute('aria-label','Глава '+(i+1)+': '+chapter.short);
    const track=document.createElement('span');track.className='guide-chapter-track';const fill=document.createElement('span');track.append(fill);
    const label=document.createElement('strong');label.textContent=String(i+1).padStart(2,'0')+' '+chapter.short;
    button.append(track,label);button.onclick=()=>jump(i,playing);$('guide-progress').append(button);return {button,fill};
  });
  const fmt=n=>String(n).padStart(2,'0');
  function progress(){
    steps.forEach(({button,fill},i)=>{
      button.classList.toggle('past',i<index);
      if(i===index)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
      fill.style.width=(i<index?100:i>index?0:Math.min(100,elapsed/chapters[index].duration*100))+'%';
    });
  }
  function controls(){
    $('guide-prev').disabled=index===0;
    $('guide-next').replaceChildren(document.createTextNode(index===chapters.length-1?'Понятно ':'Далее '),Object.assign(document.createElement('span'),{textContent:index===chapters.length-1?'✓':'→'}));
    $('guide-play').textContent=playing?'Ⅱ':'▶';
    $('guide-play').setAttribute('aria-label',playing?'Пауза':finished?'Повторить гид':'Воспроизвести');
    $('guide-play').title=playing?'Пауза':finished?'Повторить гид':'Воспроизвести';
    $('guide-status').textContent=finished?'История завершена':playing?'Воспроизведение':reduced.matches?'Ручной режим':'Пауза';
    film.dataset.playing=String(playing);
  }
  function stop(){
    playing=false;lastTime=null;cancelAnimationFrame(frame);frame=0;controls();
  }
  function tick(now){
    if(!playing||!dialog.open)return;
    if(lastTime!==null)elapsed+=Math.min(now-lastTime,200);lastTime=now;steps[index].fill.style.width=Math.min(100,elapsed/chapters[index].duration*100)+'%';
    if(elapsed>=chapters[index].duration){
      if(index===chapters.length-1){elapsed=chapters[index].duration;finished=true;stop();progress();return}
      render(index+1);
    }
    frame=requestAnimationFrame(tick);
  }
  function play(){
    if(!dialog.open||playing)return;
    if(finished)render(0);
    playing=true;if(film.dataset.static==='true'){film.dataset.static='false';elapsed=0;progress()}lastTime=null;controls();frame=requestAnimationFrame(tick);
  }
  function render(i){
    index=i;elapsed=0;finished=false;lastTime=null;film.dataset.static=String(!playing);
    const c=chapters[i];$('guide-count').textContent=fmt(i+1)+' / '+fmt(chapters.length);
    $('guide-kicker').textContent=fmt(i+1)+' · '+c.kicker;$('guide-title').textContent=c.title;$('guide-text').textContent=c.text;$('guide-note').textContent=c.note;
    // Toggle the SVG group's hidden state, restarting only the active scene's animation.
    scenes.forEach(scene=>scene.setAttribute('hidden',''));
    void film.offsetWidth;
    scenes[i].removeAttribute('hidden');
    progress();controls();
  }
  function jump(i,autoplay){stop();render(Math.max(0,Math.min(chapters.length-1,i)));if(autoplay)play()}
  launcher.onclick=()=>{
    if(dialog.open)return;
    resumeOnVisible=false;dialog.showModal();jump(0,!reduced.matches);
    $('guide-close').focus({preventScroll:true});
  };
  $('guide-close').onclick=()=>dialog.close();
  $('guide-play').onclick=()=>{resumeOnVisible=false;if(playing)stop();else play()};
  $('guide-replay').onclick=()=>jump(0,!reduced.matches);
  $('guide-prev').onclick=()=>jump(index-1,playing);
  $('guide-next').onclick=()=>{if(index===chapters.length-1)dialog.close();else jump(index+1,playing)};
  dialog.addEventListener('close',()=>{resumeOnVisible=false;stop();launcher.focus({preventScroll:true})});
  dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()});
  dialog.addEventListener('keydown',e=>{if(e.key==='ArrowRight'&&index<chapters.length-1){e.preventDefault();jump(index+1,playing)}else if(e.key==='ArrowLeft'&&index>0){e.preventDefault();jump(index-1,playing)}});
  document.addEventListener('visibilitychange',()=>{
    if(!dialog.open)return;
    if(document.hidden){resumeOnVisible=playing;stop()}
    else if(resumeOnVisible){resumeOnVisible=false;play()}
  });
  reduced.addEventListener('change',()=>{if(dialog.open&&reduced.matches){resumeOnVisible=false;stop()}});
  render(0);
})();
