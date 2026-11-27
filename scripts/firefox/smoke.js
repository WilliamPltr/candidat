// Isolated real-Firefox smoke test. Source manifest and normal user profiles are never changed.
import assert from 'node:assert/strict';
import { cp, readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { campaignProfile as profile, campaignDocuments as documents } from '../../tests/campaign-profile.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
const firefoxBinary=process.env.FIREFOX_BIN ?? (process.platform==='darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');
const folder=await mkdtemp(join(tmpdir(),'candidat-firefox-smoke-'));
let runner,ws,server;const logs=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try {
  const html=await readFile(resolve(root,'tests/pages/campaign-widgets.html'),'utf8');
  server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html)});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const reserve=tcpServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
  const extension=join(folder,'extension');await mkdir(extension);
  for(const dir of ['src','assets'])await cp(resolve(root,dir),join(extension,dir),{recursive:true});
  const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
  manifest.host_permissions=[...manifest.host_permissions,'http://127.0.0.1/*'];
  manifest.background.scripts=['src/background/smoke-bootstrap.js'];
  await writeFile(join(extension,'manifest.json'),JSON.stringify(manifest));
  await writeFile(join(extension,'src/background/smoke-bootstrap.js'),`import './index.js';\nawait browser.storage.local.set(${JSON.stringify({profile,documents})});\nawait browser.tabs.create({url:browser.runtime.getURL('src/options/options.html')});\n`);
  runner=spawn(process.execPath,[resolve(root,'node_modules/web-ext/bin/web-ext.js'),'run','--source-dir',extension,'--no-reload','--no-input',`--firefox=${firefoxBinary}`,'--arg=-headless','--arg=-remote-allow-system-access',`--arg=--remote-debugging-port=${port}`,`--start-url=${origin}/form`],{cwd:root,stdio:['ignore','pipe','pipe']});
  for(const stream of [runner.stdout,runner.stderr])stream.on('data',d=>logs.push(d.toString()));
  let connected=false;
  for(let attempt=0;attempt<100&&!connected;attempt++){
    ws=new WebSocket(`ws://127.0.0.1:${port}/session`);
    connected=await new Promise(r=>{ws.onopen=()=>r(true);ws.onerror=()=>r(false)});
    if(!connected){ws.close();await delay(100)}
  }
  if(!connected)throw new Error('Firefox BiDi did not start');
  let nextId=0;const pending=new Map();
  ws.onmessage=message=>{const data=JSON.parse(message.data);const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.type==='error'?p.reject(new Error(data.error+': '+data.message)):p.resolve(data.result)};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++nextId;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('BiDi request timeout: '+method))},15000);pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});ws.send(JSON.stringify({id,method,params}))});
  await send('session.new',{capabilities:{}});
  let options,form;
  for(let attempt=0;attempt<100&&(!options||!form);attempt++){
    const {contexts}=await send('browsingContext.getTree');options=contexts.find(c=>c.url.includes('/src/options/options.html'));form=contexts.find(c=>c.url===origin+'/form');if(!options||!form)await delay(100);
  }
  if(!options||!form)throw new Error('Firefox extension options or local form missing');
  const evaluate=async(context,expression)=>{const r=await send('script.evaluate',{expression,target:{context},awaitPromise:true});if(r.type==='exception')throw new Error(r.exceptionDetails.text);return r.result?.value};
  // Match Chromium's harness: activate only this headless test tab so Firefox does not
  // throttle every content-script timer in a hidden tab while the options page is selected.
  const hiddenBefore=await evaluate(form.context,'document.hidden');
  await evaluate(options.context,`(async()=>{const tab=(await browser.tabs.query({})).find(t=>t.url===${JSON.stringify(origin+'/form')});await browser.tabs.update(tab.id,{active:true});return true;})()`);
  const hiddenAfter=await evaluate(form.context,'document.hidden');
  console.log(JSON.stringify({testTabHiddenBefore:hiddenBefore,testTabHiddenAfter:hiddenAfter}));
  const report=JSON.parse(await evaluate(options.context,`(async()=>{const tabs=await browser.tabs.query({});const tab=tabs.find(t=>t.url===${JSON.stringify(origin+'/form')});return JSON.stringify(await browser.runtime.sendMessage({type:'FILL_PAGE',tabId:tab.id}));})()`));
  assert.equal(report.ok,true);assert.equal(report.report.filled,22);assert.equal(report.report.unknown,0);assert.equal(report.report.review,2);
  const values=JSON.parse(await evaluate(form.context,`JSON.stringify({maskedPhone:document.getElementById('masked-phone').value,phoneChanges:window.phoneChanges,receiptUploads:window.receiptUploads,receiptFiles:document.getElementById('receipt-cv').files.length,namedEnglish:document.getElementById('named-english').value,commitment:document.querySelector('input[name=intern-commitment]:checked')?.value,fullTime:document.querySelector('input[name=full-time]:checked')?.value,range:document.getElementById('availability-range').value,visa:document.getElementById('visa-status').value,subject:document.getElementById('subject').value,shadowResume:document.querySelector('test-resume').shadowRoot.querySelector('input').files[0]?.name,parserFiles:document.querySelector('test-parser').shadowRoot.querySelector('input').files.length,studyCountry:document.getElementById('study-country-required').value,first:document.getElementById('first').value,file:document.getElementById('cv').files[0]?.name,status:document.getElementById('degree-status').value,month:document.getElementById('degree-month').value,year:document.getElementById('degree-year').value,start:document.getElementById('year-display').textContent,languages:[...document.querySelectorAll('[id^=language-]')].filter(e=>e.tagName==='SELECT').map(e=>e.value),relocate:document.querySelector('#binary button').getAttribute('aria-pressed'),sources:[...document.querySelectorAll('input[type=checkbox][name]')].filter(e=>e.checked).map(e=>e.name),submissions:window.testSubmissions})`));
  assert.equal(values.maskedPhone,'+33 639980037');assert.equal(values.phoneChanges,1);assert.equal(values.receiptUploads,1);assert.equal(values.receiptFiles,0);assert.equal(values.namedEnglish,'C1 - Operational');assert.equal(values.commitment,'Yes');assert.equal(values.fullTime,'Yes');assert.equal(values.range,'2027-01-04 to 2027-06-30');assert.equal(values.visa,'Require relevant work visa');assert.equal(values.subject,'');assert.equal(values.shadowResume,'CV_TEST.pdf');assert.equal(values.parserFiles,0);assert.equal(values.studyCountry,'France');assert.equal(values.first,'Alex');assert.equal(values.file,'CV_TEST.pdf');assert.equal(values.status,'Expected');assert.equal(values.month,'June');assert.equal(values.year,'2027');assert.equal(values.start,'2023');assert.deepEqual(values.languages,['French','English','Spanish']);assert.equal(values.relocate,'true');assert.deepEqual(values.sources,['Company careers website']);assert.equal(values.submissions,0);
  await evaluate(options.context,`(async()=>{const tab=(await browser.tabs.query({})).find(t=>t.url===${JSON.stringify(origin+'/form')});await browser.runtime.sendMessage({type:'FILL_PAGE',tabId:tab.id});return true;})()`);
  assert.equal(await evaluate(form.context,'window.receiptUploads'),1,'processed upload is not sent again');
  assert.equal(await evaluate(form.context,'window.phoneChanges'),1,'formatted phone is not rewritten');
  assert.equal(await evaluate(form.context,'window.testSubmissions'),0);
  console.log(JSON.stringify({browser:'Firefox' ,report:report.report,checks:['identity','upload-group','degree-date-versus-status','segmented-year','three-language-blocks','pressed-binary-choice','safe-checkbox-source','readonly-picker-and-required-surrogate','subject-specialization-refused','component-heading-shadow-resume','optional-parser-untouched','explicit-internship-schedule','availability-range','visa-need-without-citizenship','named-language-and-explicit-cefr','processed-upload-receipt-and-no-repeat','international-phone-mask-and-no-repeat','zero-submissions'],ok:true},null,2));
  await send('session.end');
} catch(error){
  console.error(error.message);console.error(logs.join('').slice(-5000));process.exitCode=1;
} finally {
  ws?.close();if(runner){runner.kill('SIGINT');await Promise.race([new Promise(r=>runner.once('exit',r)),delay(3000)]);if(runner.exitCode===null)runner.kill('SIGTERM')}
  if(server)await new Promise(r=>server.close(r));await rm(folder,{recursive:true,force:true});
}
