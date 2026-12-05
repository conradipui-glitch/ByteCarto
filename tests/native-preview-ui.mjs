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
let child,ws,localServer;const seen=[],errors=[],pending=new Map();let seq=0,passed=0;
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
 const owned=path.join(temp,'native-ui-fixture');await fs.mkdir(path.join(owned,'cache'),{recursive:true});await fs.mkdir(path.join(owned,'node_modules'));await fs.writeFile(path.join(owned,'node_modules','model.bin'),'keep');
 for(let i=0;i<125;i++)await fs.writeFile(path.join(owned,'cache','file-'+i+'.bin'),Buffer.alloc(i+1));
 localServer=spawn(process.execPath,[path.join(root,'scripts','native-preview.mjs'),'--fixture',owned,'--no-open'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='';localServer.stdout.on('data',d=>output+=d);
 const url=await waitFor(()=>output.match(/BYTECARTO_PREVIEW (http:\/\/127\.0\.0\.1:\d+\/#\w+)/)?.[1]);
 await send('Page.navigate',{url});
 const vis=id=>ev('!document.querySelector('+JSON.stringify(id)+').hidden');
 const value=sel=>ev('document.querySelector('+JSON.stringify(sel)+').textContent');
 const attr=(sel,a)=>ev('document.querySelector('+JSON.stringify(sel)+').getAttribute('+JSON.stringify(a)+')');
 const screenshot=async name=>{if(!process.env.SCREENSHOT_DIR)return;await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.writeFile(path.join(process.env.SCREENSHOT_DIR,name),Buffer.from(shot.data,'base64'))};
 const openPicker=async()=>{await click('#pick-folder');await waitFor(()=>ev('document.querySelector("#scope-dialog").open&&document.querySelector("[data-place-id=fixture]")!==null'))};
 const chooseByLabel=label=>ev('Array.from(document.querySelectorAll(".scope-row")).find(x=>x.querySelector(".place-text b")?.textContent==='+JSON.stringify(label)+').querySelector("input").click()');
 const openFixture=async()=>{await click('[data-place-id=fixture] .browse-place');await waitFor(()=>ev('Array.from(document.querySelectorAll(".scope-row .place-text b")).some(x=>x.textContent==="node_modules")'))};
 await waitFor(async()=>/Нет области/.test(await value('#source-badge')));
 await check('no default scan, picker selection without acquisition',async()=>{assert.equal(await ev('document.querySelector("#start").disabled'),true);await openPicker();assert.equal(await vis('#collect-status'),false);assert.equal(await ev('document.querySelector("#scope-apply").disabled'),true);await click('#scope-all-disks');assert.equal(await value('#scope-count'),'1');await screenshot('ByteCarto-Scope-Selection.png');assert.equal(await vis('#collect-status'),false);await click('#scope-cancel');assert.equal(await ev('document.querySelector("#scope-dialog").open'),false);assert.match(await value('#source-badge'),/Нет области/)});
 await check('reopen and browse nested folders without scanning',async()=>{await openPicker();assert.equal(await value('#scope-count'),'0');await openFixture();assert.equal(await vis('#collect-status'),false);await chooseByLabel('cache');await chooseByLabel('node_modules');assert.equal(await value('#scope-count'),'2');await click('#scope-home');await click('[data-place-id=fixture] input');assert.equal(await value('#scope-count'),'1');await openFixture();assert.equal(await ev('Array.from(document.querySelectorAll(".scope-row")).find(x=>x.querySelector(".place-text b")?.textContent==="cache").querySelector("input").disabled'),true);await click('#scope-cancel')});
 await check('confirm only then collect and cancel',async()=>{await openPicker();await click('[data-place-id=fixture] input');assert.equal(await vis('#collect-status'),false);await click('#scope-apply');assert.equal(await vis('#collect-status'),true);assert.equal(await ev('document.querySelector("#mascot-scene").parentElement.id'),'setup-art');await click('#cancel-collect');await waitFor(async()=>/Нет области/.test(await value('#source-badge')));assert.equal(await ev('document.querySelector("#start").disabled'),true)});
 await check('second selection and ready result from two independent roots',async()=>{await openPicker();await click('#scope-clear');await openFixture();await chooseByLabel('cache');await chooseByLabel('node_modules');assert.equal(await value('#scope-count'),'2');await screenshot('ByteCarto-Scope-Multi.png');await click('#scope-apply');await waitFor(async()=>/Локальная область/.test(await value('#source-badge')));assert.equal(await ev('document.querySelector("#start").disabled'),false);assert.match(await value('#source-desc'),/126/);assert.equal(await ev('document.querySelectorAll("#scope-tags .scope-tag").length'),2);await click('#start');assert.equal(await vis('#results'),true);assert.equal(await value('#total-files'),'126');assert.equal(await ev('document.querySelectorAll(".group").length'),2)});
 await check('server pagination and selection without double count',async()=>{await click('[data-cat="cache"]');await waitFor(()=>ev('document.querySelectorAll("#files-cache .file-row").length===50'));await click('#files-cache .more');await waitFor(()=>ev('document.querySelectorAll("#files-cache .file-row").length===100'));await click('#select-all');assert.match(await value('#selected-count'),/126/);await click('#files-cache input');assert.match(await value('#selected-count'),/125/);await click('#make-plan');assert.match(await value('#plan-summary'),/125 файлов/);await click('#clear-all');assert.equal(await ev('document.querySelector("#make-plan").disabled'),true)});
 await check('Explorer action uses observed candidate',async()=>{assert.equal(await ev('document.querySelectorAll("#files-cache .reveal").length'),100);await click('#files-cache .reveal');await waitFor(()=>ev('!document.querySelector("#files-cache .reveal").disabled'));assert.equal(await ev('document.querySelectorAll("#files-cache .file-error").length'),0)});
 await check('same snapshot reused and source reset',async()=>{await click('#back-results');assert.match(await value('#source-badge'),/Локальная область/);await click('#start');assert.equal(await value('#total-files'),'126');await click('#back-results');await click('#demo-reset');await waitFor(async()=>/Демонстрация/.test(await value('#source-badge')));assert.equal(await ev('document.querySelector("#start").disabled'),false);assert.equal(await fs.readFile(path.join(owned,'node_modules','model.bin'),'utf8'),'keep')});
 await check('no JS exceptions and no non-loopback HTTP requests',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(seen.filter(x=>/^https?:/.test(x)&&!x.startsWith(new URL(url).origin+'/')),[])});
 console.log('NATIVE UI '+passed+' passed');
}finally{
 if(localServer&&localServer.exitCode===null){localServer.kill();await sleep(300)}
 try{if(ws&&ws.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));await sleep(500);ws.close()}}catch{}
 if(child&&!child.killed){try{child.kill()}catch{}}
 await sleep(600);await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(e=>console.warn('Temp cleanup:',e.message));
}
