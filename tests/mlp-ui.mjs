import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const candidates=[process.env.BROWSER_EXE, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
let browser;for(const p of candidates){try{await fs.access(p);browser=p;break}catch{}}
if(!browser)throw Error('Set BROWSER_EXE to installed Chromium/Edge');
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'bytecarto-ui-test-'));
let child,ws;const seen=[],errors=[],pending=new Map();let seq=0,passed=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,timeout=10000){const t=Date.now();while(Date.now()-t<timeout){try{const v=await fn();if(v)return v}catch{}await sleep(120)}throw Error('Timed out')}
async function check(label,fn){await fn();console.log('PASS '+label);passed++}
try{
 child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{stdio:'ignore',windowsHide:true});
 const port=await waitFor(async()=>Number((await fs.readFile(path.join(temp,'profile','DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]));
 const pages=await waitFor(async()=>{const r=await fetch('http://127.0.0.1:'+port+'/json/list');const p=await r.json();return p.find(x=>x.type==='page')});
 ws=new WebSocket(pages.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const r=pending.get(m.id);pending.delete(m.id);m.error?r.reject(new Error(m.error.message)):r.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown'){errors.push(m.params.exceptionDetails.text)}else if(m.method==='Network.requestWillBeSent'){seen.push(m.params.request.url)}});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));setTimeout(()=>{if(pending.delete(id))reject(Error('CDP timeout: '+method))},15000).unref()});
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value};
 const click=sel=>ev('document.querySelector('+JSON.stringify(sel)+').click()');
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Emulation.setDeviceMetricsOverride',{width:1450,height:960,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:pathToFileURL(path.join(root,'demo','mlp.html')).href});
 await waitFor(()=>ev('document.readyState==="complete"&&typeof document.querySelector("#toggle-tasks")?.onclick==="function"&&document.querySelector("#source-name").textContent==="Демо-диск"'));
 const vis=id=>ev('!document.querySelector('+JSON.stringify(id)+').hidden');
 const value=sel=>ev('document.querySelector('+JSON.stringify(sel)+').textContent');
 const attr=(sel,a)=>ev('document.querySelector('+JSON.stringify(sel)+').getAttribute('+JSON.stringify(a)+')');
 const screenshot=async name=>{if(!process.env.SCREENSHOT_DIR)return;await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.writeFile(path.join(process.env.SCREENSHOT_DIR,name),Buffer.from(shot.data,'base64'))};
 await check('setup and task choice',async()=>{assert.equal(await vis('#setup'),true);await click('#toggle-tasks');assert.equal(await ev('document.querySelector("#start").disabled'),true);await click('#toggle-tasks');assert.equal(await ev('document.querySelector("#start").disabled'),false);await screenshot('ByteCarto-MLP-start.png')});
 await check('animated guide: modal, pause, chapters, replay and no scan side effects',async()=>{
   await click('#open-guide');assert.equal(await ev('document.querySelector("#guide-dialog").open'),true);assert.equal(await value('#guide-count'),'01 / 05');
   assert.equal(await attr('#guide-film','data-playing'),'true');assert.equal(await vis('#setup'),true);
   await waitFor(()=>ev('parseFloat(document.querySelector(".guide-chapter[aria-current] .guide-chapter-track span").style.width)>0'));
   await click('#guide-play');const progress=await ev('document.querySelector(".guide-chapter[aria-current] .guide-chapter-track span").style.width');
   await sleep(350);assert.equal(await ev('document.querySelector(".guide-chapter[aria-current] .guide-chapter-track span").style.width'),progress);
   await click('#guide-next');assert.equal(await value('#guide-count'),'02 / 05');assert.equal(await attr('#guide-film','data-static'),'true');assert.equal(await attr(".guide-scene:not([hidden])","data-guide-art"),"1");
   await screenshot('ByteCarto-Guide-Map.png');
   await click('[aria-label="Глава 4: Решение"]');assert.equal(await value('#guide-count'),'04 / 05');assert.match(await value('#guide-title'),/мусор/);
   await click('#guide-prev');assert.equal(await value('#guide-count'),'03 / 05');
   await click('#guide-replay');assert.equal(await value('#guide-count'),'01 / 05');assert.equal(await attr('#guide-film','data-playing'),'true');
   await click('#guide-close');assert.equal(await ev('document.querySelector("#guide-dialog").open'),false);await waitFor(async()=>await attr('#guide-film','data-playing')==='false'&&await ev('document.activeElement.id')==='open-guide');
 });
 await check('guide auto-advances, reduced motion and responsive modal stay within viewport',async()=>{
   await click('#open-guide');await waitFor(async()=>await value('#guide-count')==='02 / 05',12000);await click('#guide-close');
   await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
   await click('#open-guide');assert.equal(await attr('#guide-film','data-playing'),'false');assert.equal(await attr('#guide-film','data-static'),'true');
   await click('#guide-next');assert.equal(await value('#guide-count'),'02 / 05');
   for(const [width,height] of [[1450,960],[800,480],[390,660]]){
     await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     const layout=await ev(`(()=>{const d=document.querySelector('#guide-dialog'),r=d.getBoundingClientRect();return {contained:r.top>=-1&&r.left>=-1&&r.bottom<=innerHeight+1&&r.right<=innerWidth+1,overflow:d.scrollWidth>d.clientWidth+1}})()`);
     assert.equal(layout.contained,true,JSON.stringify({width,height,layout}));assert.equal(layout.overflow,false);
   }
   await screenshot('ByteCarto-Guide-Compact.png');
   await click('[aria-label="Глава 5: Будущее"]');assert.match(await value('#guide-note'),/в разработке/);await click('#guide-next');assert.equal(await ev('document.querySelector("#guide-dialog").open'),false);
   await send('Emulation.setEmulatedMedia',{features:[]});await send('Emulation.setDeviceMetricsOverride',{width:1450,height:960,deviceScaleFactor:1,mobile:false});
 });
 await check('scan progress and cancellation',async()=>{await click('#start');await waitFor(async()=>Number(await attr('#progress','aria-valuenow'))>0);await screenshot('ByteCarto-MLP-scan.png');await click('#cancel');await sleep(300);assert.equal(await vis('#setup'),true)});
 await check('skins, winter option and theme',async()=>{await ev('document.querySelector("#skin").value="raccoon";document.querySelector("#skin").dispatchEvent(new Event("change"))');await click('#winter');await click('#theme');assert.equal(await attr('html','data-skin'),'raccoon');assert.equal(await attr('html','data-winter'),'true');assert.equal(await attr('html','data-theme'),'dark');await click('#start');await waitFor(async()=>Number(await attr('#progress','aria-valuenow'))>0);assert.equal(await ev('getComputedStyle(document.querySelector(".raccoon")).display'),'block');assert.equal(await ev('getComputedStyle(document.querySelector(".winter-hat")).display'),'block');await screenshot('ByteCarto-MLP-raccoon.png')});
 await waitFor(()=>vis('#results'),10000);
 await check('demo group results and no default selection',async()=>{assert.equal(await value('#total-files'),'12');assert.equal(await ev('document.querySelectorAll(".group").length'),3);assert.equal(await ev('document.querySelector("#make-plan").disabled'),true)});
 await check('expand and individual selection',async()=>{await click('[data-cat="cache"]');assert.equal(await vis('#files-cache'),true);assert.equal(await ev('document.querySelectorAll("#files-cache .file-row").length'),4);await click('#files-cache input');assert.equal(await ev('document.querySelector("[data-group=cache]").indeterminate'),true);assert.equal(await ev('document.querySelector("#make-plan").disabled'),false)});
 await check('all selection, plan, clear',async()=>{await click('#select-all');assert.match(await value('#selected-count'),/Выбрано: 12/);await click('#make-plan');assert.equal(await vis('#plan'),true);assert.match(await value('#plan-summary'),/не определено/);await click('#clear-all');assert.equal(await vis('#plan'),false);assert.equal(await ev('document.querySelector("#make-plan").disabled'),true);await click('#theme');await ev('document.querySelector("#skin").value="robot";document.querySelector("#skin").dispatchEvent(new Event("change"))');await screenshot('ByteCarto-MLP-results.png')});
 await check('growth and return',async()=>{await click('#nav-growth');assert.equal(await vis('#growth'),true);assert.match(await value('#growth'),/демонстрация/);await click('#go-clean');assert.equal(await vis('#results'),true)});
 await check('real owned folder: metadata-only and unchanged',async()=>{await click('#back-results');const fixture=path.join(temp,'mlp-owned');await fs.mkdir(path.join(fixture,'cache'),{recursive:true});await fs.mkdir(path.join(fixture,'node_modules'));await fs.writeFile(path.join(fixture,'cache','a.bin'),'abc');await fs.writeFile(path.join(fixture,'node_modules','b.bin'),'xyz');await fs.writeFile(path.join(fixture,'keep.txt'),'keep');const doc=await send('DOM.getDocument');const q=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#folder'});await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:[fixture]});await waitFor(async()=>/Выбранная папка/.test(await value('#source-badge')));await click('#start');await waitFor(()=>vis('#results'));assert.equal(await value('#total-files'),'2');assert.equal(await fs.readFile(path.join(fixture,'cache','a.bin'),'utf8'),'abc');assert.equal(await fs.readFile(path.join(fixture,'node_modules','b.bin'),'utf8'),'xyz');assert.equal(await fs.readFile(path.join(fixture,'keep.txt'),'utf8'),'keep')});
 await check('empty result and demo reset',async()=>{await click('#back-results');await click('[name=task][value=cache]');await click('[name=task][value=projects]');await click('#start');await waitFor(()=>vis('#results'));assert.equal(await value('#total-files'),'0');assert.equal(await ev('document.querySelector("#make-plan").disabled'),true);await click('#back-results');await click('#demo-reset');assert.match(await value('#source-badge'),/Демонстрация/)});
 await check('responsive no horizontal overflow',async()=>{await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(200);assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth+1'))});
 await check('zero JS errors and external requests',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(seen.filter(x=>/^https?:/.test(x)),[])});
 console.log('MLP UI '+passed+' passed');
}finally{
 try{if(ws&&ws.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));await sleep(500);ws.close()}}catch{}
 if(child&&!child.killed){try{child.kill()}catch{}}
 await sleep(600);await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(e=>console.warn('Temp cleanup:',e.message));
}
