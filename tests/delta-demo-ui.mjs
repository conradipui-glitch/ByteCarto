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
 await send('Page.navigate',{url:pathToFileURL(path.join(root,'demo','p1.2.html')).href});
 await waitFor(()=>ev('document.querySelectorAll(".scenario").length===7'));
 await check('growth scenario actual engine delta +98304',async()=>{assert.equal(await ev('data[0].delta.apparentBytes'),98304);assert.match(await ev('document.querySelector("#headline").textContent'),/96/);assert.match(await ev('document.querySelector("#reconcile").textContent'),/96/)});
 await check('move and growth selected',async()=>{await click('[data-id="move"]');assert.equal(await ev('current'),"move");assert.match(await ev('document.querySelector("#changes").textContent'),/Перемещено/);assert.equal(await ev('data.find(x=>x.id===current).changeSum'),1024)});
 await check('hardlink logical vs physical and LCA',async()=>{await click('[data-id="hardlink"]');assert.equal(await ev('data.find(x=>x.id===current).delta.apparentBytes'),8192);assert.equal(await ev('data.find(x=>x.id===current).delta.allocatedBytes'),0);assert.match(await ev('document.querySelector("#ownership").textContent'),/корень/)});
 await check('path reuse and external links',async()=>{await click('[data-id="reuse"]');assert.match(await ev('document.querySelector("#changes").textContent'),/old → moved/);await click('[data-id="external"]');assert.equal(await ev('data.find(x=>x.id===current).after.externalAllocatedBytes'),8192)});
 await check('refused comparison hides deltas and chart',async()=>{for(const id of ["partial","root"]){await click('[data-id="'+id+'"]');assert.equal(await ev('data.find(x=>x.id===current).delta.apparentBytes'),null);assert.match(await ev('document.querySelector("#headline").textContent'),/запрещено/);assert.equal(await ev('document.querySelectorAll(".barrow").length'),0);assert.equal(await ev('Array.from(document.querySelectorAll(".change")).every(x=>x.textContent==="Δ недоступна")'),true)}});
 await check('themes and no mobile overflow',async()=>{await click('[data-id="hardlink"]');await click('#theme');assert.equal(await ev('document.documentElement.dataset.theme'),'light');await click('#theme');await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(250);assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth+1'));await send('Emulation.setDeviceMetricsOverride',{width:1450,height:960,deviceScaleFactor:1,mobile:false});await sleep(150)});
 await check('zero JS errors and remote page requests',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(seen.filter(x=>/^https?:/.test(x)),[])});
 if(process.env.SCREENSHOT_DIR){await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.writeFile(path.join(process.env.SCREENSHOT_DIR,'ByteCarto-p1.2-hardlink.png'),Buffer.from(shot.data,'base64'))}
 console.log('DELTA UI '+passed+' passed');
}finally{
 try{if(ws&&ws.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));await sleep(500);ws.close()}}catch{}
 if(child&&!child.killed){try{child.kill()}catch{}}
 await sleep(600);await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(e=>console.warn('Temp cleanup:',e.message));
}