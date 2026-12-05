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
 await send('Page.navigate',{url:pathToFileURL(path.join(root,'index.html')).href});
 await waitFor(()=>ev('document.querySelectorAll(".tile").length===8'));
 await check('synthetic scope and 8 map tiles',async()=>{assert.match(await ev('document.querySelector("#modeBadge").textContent'),/Демо/);assert.equal(await ev('document.querySelectorAll("#rows tr").length'),8)});
 await check('demo row delta reconciles',async()=>{assert.equal(await ev('sum(rows,"now")-sum(rows,"before")'),await ev('rows.reduce((s,x)=>s+delta(x),0)'));assert.equal(await ev('rows.filter(x=>delta(x)>0).length'),5)});
 await check('tile selection controls inspector',async()=>{await ev('select("codex")');assert.match(await ev('document.querySelector("#inspector h3").textContent'),/Codex/)});
 await check('growth and shrink maps',async()=>{await click('[data-mode="growth"]');assert.equal(await ev('document.querySelectorAll(".tile").length'),5);await click('[data-mode="shrink"]');assert.equal(await ev('document.querySelectorAll(".tile").length'),2);await click('[data-mode="size"]')});
 await check('growth page / search',async()=>{await click('[data-page="growth"]');assert.equal(await ev('document.querySelectorAll("#rows tr").length'),5);await ev('document.querySelector("#search").value="Codex";document.querySelector("#search").dispatchEvent(new Event("input"))');assert.equal(await ev('document.querySelectorAll("#rows tr").length'),1);await ev('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"))');await click('[data-page="overview"]')});
 await check('history shows two snapshots',async()=>{await click('[data-page="history"]');assert.equal(await ev('document.querySelectorAll(".snapshot").length'),2);await click('[data-page="overview"]')});
 const screenshot=async name=>{if(!process.env.SCREENSHOT_DIR)return;await fs.mkdir(process.env.SCREENSHOT_DIR,{recursive:true});const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await fs.writeFile(path.join(process.env.SCREENSHOT_DIR,name),Buffer.from(shot.data,'base64'))};
 await ev('select("models")');await screenshot('ByteCarto-v0.1-dark.png');
 await check('themes',async()=>{await click('#theme');assert.equal(await ev('document.documentElement.dataset.theme'),'light');await screenshot('ByteCarto-v0.1-light.png');await click('#theme');assert.equal(await ev('document.documentElement.dataset.theme'),'dark')});
 await check('responsive no horizontal page overflow',async()=>{await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(250);assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth+1'));await send('Emulation.setDeviceMetricsOverride',{width:1450,height:960,deviceScaleFactor:1,mobile:false});await sleep(150)});
 await check('redacted export',async()=>{const report=await ev('new Promise(resolve=>{const old=URL.createObjectURL,click=HTMLAnchorElement.prototype.click; URL.createObjectURL=b=>{b.text().then(x=>resolve(JSON.parse(x)));return old.call(URL,b)};HTMLAnchorElement.prototype.click=function(){};document.querySelector("#export").click();URL.createObjectURL=old;HTMLAnchorElement.prototype.click=click})');assert.equal(report.namesIncluded,false);assert.equal(report.groups.length,8);assert.ok(!JSON.stringify(report).includes("Codex"))});
 await check('real owned folder: metadata-only one-shot',async()=>{const fixture=path.join(temp,'owned-fixture');await fs.mkdir(path.join(fixture,'sub'),{recursive:true});await fs.writeFile(path.join(fixture,'top.bin'),Buffer.alloc(1024));await fs.writeFile(path.join(fixture,'sub','next.bin'),Buffer.alloc(2048));const doc=await send('DOM.getDocument');const q=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#folder'});await send('DOM.setFileInputFiles',{nodeId:q.nodeId,files:[fixture]});await waitFor(()=>ev('!isDemo'));assert.equal(await ev('sum(rows,"now")'),3072);assert.equal(await ev('fileCount'),2);assert.equal(await ev('rows.every(r=>r.before===null)'),true);assert.match(await ev('document.querySelector("#modeBadge").textContent'),/один снимок/);await click('[data-page="history"]');assert.equal(await ev('document.querySelectorAll(".snapshot").length'),1);await click('#backDemo');assert.equal(await ev('isDemo'),true)});
 await check('zero page JS errors / external requests',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(seen.filter(x=>/^https?:/.test(x)),[])});
 console.log('UI SMOKE '+passed+' passed');
}finally{
 try{if(ws&&ws.readyState===1){ws.send(JSON.stringify({id:++seq,method:'Browser.close'}));await sleep(500);ws.close()}}catch{}
 if(child&&!child.killed){try{child.kill()}catch{}}
 await sleep(600);await fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(e=>console.warn('Temp cleanup:',e.message));
}