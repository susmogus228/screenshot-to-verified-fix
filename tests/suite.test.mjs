import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve, join } from 'node:path';
import { openBrowser, probe, validate } from '../skills/screenshot-to-verified-fix/scripts/probe.mjs';

const runFile = promisify(execFile);
const skill = resolve('skills/screenshot-to-verified-fix');
const runner = join(skill,'scripts/verify.mjs');
const read = file => readFile(file,'utf8');
const decode = async file => JSON.parse(await read(file));
const template = await decode(join(skill,'examples/checkout.json'));
const original = await read(join(skill,'examples/checkout.html'));
const repaired = original.replace('#pay{position:absolute;right:20px}', 'footer{flex-wrap:wrap}');

async function app(t) {
  const state = { html: original, writes: 0, hits: 0 };
  const server = createServer((req,res)=>{
    state.hits++;
    if (state.redirect) {
      res.writeHead(302,{Location:state.redirect});
      res.end();
      return;
    }
    if (req.method!=='GET') state.writes++;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(state.html);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  state.url='http://127.0.0.1:'+server.address().port+'/';
  return state;
}

async function invoke(expected,...args) {
  let result;
  const env = {...process.env};
  // Child tests are a separate Node test run, not a nested test worker.
  delete env.NODE_TEST_CONTEXT;
  delete env.SVF_ORIGIN;
  try { result = { ...await runFile(process.execPath,args,{timeout:65000,env}), code:0 }; }
  catch (err) { result = err; }
  assert.equal(result.code,expected,[result.stdout,result.stderr].join('\n'));
  return result.stdout+result.stderr;
}

async function fixture(t) {
  const site=await app(t);
  await mkdir('work',{recursive:true});
  const dir=await mkdtemp(resolve('work','trial-'));
  const file=join(dir,'case.json');
  const c={...template,url:site.url,nearby:[768]};
  await writeFile(file,JSON.stringify(c));
  return {site,c,file,dir,proof:join(dir,'proof'),spec:join(dir,'proof','regression.test.mjs')};
}

test('rejects unsafe and ambiguous case inputs before opening the browser',()=>{
  for (const url of ['https://example.org/','file:///tmp/a','http://user:pw@localhost/',
    'http://localhost.evil/','http://127.0.0.1/?token=example','http://0.0.0.0/']) {
    assert.throws(()=>validate({...template,url}));
  }
  for (const change of [{width:0},{nearby:[]},{nearby:[template.width]},{nearby:[390,390]},
    {steps:[{action:'evaluate',selector:'a'}]},{issue:{kind:'typo',target:'p'}},
    {issue:{kind:'inside',target:'button'}},{extra:'unknown'}]) {
    assert.throws(()=>validate({...template,...change}));
  }
  assert.equal(validate(template),template);
});

test('same exported test is red on original, green on fix and red on relapse',async t=>{
  const {site,file,proof,spec,dir}=await fixture(t);
  const image=join(dir,'synthetic-report.png');
  const browser=await openBrowser();
  try {
    const page=await browser.newPage({viewport:{width:320,height:520}});
    await page.goto(site.url);
    await page.screenshot({path:image});
  } finally {await browser.close();}
  assert.match(await invoke(0,runner,'before',file,proof,image),/REPRODUCED/);
  const base=await decode(join(proof,'before.json'));
  assert.deepEqual(base.reference.pixels,[320,520]);
  assert.equal(base.rows[0].checks[0].pass,false);
  assert.equal(base.rows[1].checks[0].pass,true);
  const portable=join(dir,'checkout.test.mjs');
  await writeFile(portable,await read(spec));
  assert.match(await invoke(1,'--test',portable),/overlap/);
  site.html=repaired;
  assert.match(await invoke(0,runner,'after',file,proof),/CHECKS_PASSED/);
  const replay=await invoke(0,'--test',portable);
  assert.match(replay,/separate at 320px/);
  assert.match(replay,/separate at 768px/);
  const report=await read(join(proof,'report.md'));
  for (const [,path] of report.matchAll(/!\[.*?\]\(([^)]+)\)/g)) {
    assert.equal((await readFile(join(proof,path))).subarray(1,4).toString(),'PNG');
  }
  site.html=original;
  await invoke(1,'--test',portable);
  await invoke(3,runner,'after',file,proof);
});

test('a neighboring failure does not prove a healthy primary viewport',async t=>{
  const {c,file,proof}=await fixture(t);
  await writeFile(file,JSON.stringify({...c,width:768,nearby:[320]}));
  assert.match(await invoke(2,runner,'before',file,proof),/NOT_REPRODUCED/);
  await invoke(3,runner,'after',file,proof);
  await invoke(3,runner,'before',file,proof);
});

test('does not accept changed case, test or image, hidden button, or new desktop bug',async t=>{
  const {site,file,c,proof,spec}=await fixture(t);
  await invoke(0,runner,'before',file,proof);
  await writeFile(file,JSON.stringify({...c,guards:[]}));
  assert.match(await invoke(3,runner,'after',file,proof),/Case changed/);
  await writeFile(file,JSON.stringify(c));
  const originalTest=await read(spec);
  await writeFile(spec,'// Empty check');
  assert.match(await invoke(3,runner,'after',file,proof),/test changed/);
  await writeFile(spec,originalTest);
  const image=join(proof,'before','320.png');
  const saved=await readFile(image);
  await writeFile(image,'oops');
  await invoke(3,runner,'after',file,proof);
  await writeFile(image,saved);
  site.html=repaired+'<style>#pay{display:none}</style>';
  assert.match(await invoke(3,runner,'after',file,proof),/Hidden target/);
  site.html=repaired+'<style>@media(min-width:600px){#pay{pointer-events:none}}</style>';
  assert.match(await invoke(1,runner,'after',file,proof),/STILL_FAILING/);
  site.html=repaired;
  await invoke(0,runner,'after',file,proof);
  assert.match(await read(join(proof,'report.md')),/\(after-2\/320.png\)/);
});

test('step replay, clipping, visibility, containment, overflow, center and text guards',async t=>{
  const site=await app(t);
  site.html=`<button id="open" onclick="document.querySelector('main').hidden=false">Open</button>`+
    '<main hidden><div id="box" style="width:70px;height:12px;overflow:hidden"><div id="word" style="width:140px;height:60px">Text</div></div>'+
    '<div style="width:1000px;height:2px"></div><button disabled id="save">Save</button></main>';
  const c={...template,url:site.url,steps:[{action:'click',selector:'#open'}],ready:'#box',
    issue:{kind:'unclipped',target:'#box'},
    guards:[{kind:'visible',target:'#box'},{kind:'inside',target:'#word',other:'#box'},
      {kind:'pageFits',target:'#box'},{kind:'reachable',target:'#save'},{kind:'text',target:'#save',value:'Save'}]};
  const browser=await openBrowser();
  try {
    const row=await probe(browser,c,375);
    assert.deepEqual(row.checks.map(x=>x.pass),[false,true,false,false,false,true]);
    site.html='<p id="note" style="height:18px;line-height:18px;width:100px;overflow:hidden">First line<br>Second line</p>';
    const textGuard={kind:'text',target:'#note',value:'First line Second line'};
    const clipped={...template,url:site.url,ready:'#note',issue:{kind:'unclipped',target:'#note'},guards:[textGuard]};
    const proof=await probe(browser,clipped,375);
    assert.deepEqual(proof.checks.map(x=>x.pass),[false,false]);
    assert.match(proof.checks[1].detail,/matches, content overflows/);
    site.html=site.html.replace('height:18px;', 'height:auto;');
    assert.deepEqual((await probe(browser,clipped,375)).checks.map(x=>x.pass),[true,true]);
    site.html='<button>First</button><button>Second</button>';
    await assert.rejects(probe(browser,{...template,url:site.url,ready:undefined,issue:{kind:'visible',target:'button'}},375),/one match/);
  } finally {await browser.close();}
});

test('blocks a local POST and a cross-origin image before delivery', async t=>{
  const site=await app(t);
  const browser=await openBrowser();
  try {
    for (const resource of ['<script>fetch("/change",{method:"POST"}).catch(()=>{})</script>',
      '<img src="http://127.0.0.1:1/other.png">']) {
      site.html=repaired+resource;
      await assert.rejects(probe(browser,{...template,url:site.url},320),/blocked/);
    }
    assert.equal(site.writes,0);
    const other=await app(t);
    site.redirect=other.url;
    await assert.rejects(probe(browser,{...template,url:site.url},320));
    assert.equal(other.hits,0);
  } finally {await browser.close();}
});
