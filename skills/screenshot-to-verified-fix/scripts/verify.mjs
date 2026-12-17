import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validate, openBrowser, probe } from './probe.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';
const store = (path, data) => writeFile(path, data, {flag:'wx', mode:0o600});
const safe = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/[\\|[\]()*_#!\x60]/g,'\\$&').replace(/\s+/g,' ');
const fullRun = r => r.checks.every(x=>x.pass);
const brief = r => r.checks.map(x=>(x.pass?'PASS ':'FAIL ')+x.detail).join(' / ');
const requireTrue = (yes,why) => { if (!yes) throw new Error(why); };

async function referenceOf(file) {
  if (!file) return null;
  const data = await readFile(file);
  const png = data.length>=33 && data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
    && data.toString('ascii',12,16)==='IHDR';
  return {sha256:digest(data), pixels:png?[data.readUInt32BE(16),data.readUInt32BE(20)]:null};
}

function makeTest(source,c) {
  return source + '\n\n' + [
    '// Re-run with node --test regression.test.mjs from a project with Playwright.',
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    'const scenario = ' + JSON.stringify(c,null,2) + ';',
    'if (process.env.SVF_ORIGIN) {',
    '  const target = local(process.env.SVF_ORIGIN);',
    "  assert.equal(target.pathname, '/');",
    '  const original = local(scenario.url);',
    '  scenario.url = target.origin + original.pathname + original.hash;',
    '}',
    'validate(scenario);',
    'for (const width of [scenario.width,...scenario.nearby]) {',
    "  test(scenario.issue.kind + ' at ' + width + 'px', {timeout:45000}, async () => {",
    '    const browser = await openBrowser();',
    '    try {',
    '      const {checks} = await probe(browser,scenario,width);',
    '      for (const result of checks) assert.ok(result.pass,result.detail);',
    '    } finally { await browser.close(); }',
    '  });',
    '}',''
  ].join('\n');
}

function report(c,base,after,status) {
  const lines=['# '+status,'', '**Reported** '+safe(c.observed),'','**Expected** '+safe(c.expected),'',
    'Chromium '+base.browser+' · '+c.height+' CSS px tall · DPR '+(c.dpr ?? 1)+' · two fresh contexts per width and phase.',
    '', 'The first result is the reported issue. Additional results are guard checks, in case order.',
    '', '| Width | Before | After |','| ---: | --- | --- |'];
  const before = base.rows;
  for (const [i,row] of before.entries()) {
    lines.push('| '+row.width+' | '+safe(brief(row))+' | '+(after?safe(brief(after[i])):'Pending')+' |');
  }
  for (const [i,row] of before.entries()) {
    const w=row.width;
    lines.push('', '## '+w+' CSS px'+(i===0?' (reported)':''),'',
      '| Before | After |','| --- | --- |','| ![Before at '+w+'](before/'+w+'.png) | '+
      (after?'![After at '+w+'](after/'+w+'.png)':'Pending')+' |');
  }
  lines.push('','The saved case defines the checks. Inspect both images against the original report before accepting the patch.',
    '', 'Case SHA-256 · '+base.caseHash);
  if (base.reference) {
    const {pixels,sha256} = base.reference;
    const match = sha256===base.rows[0].sha256;
    lines.push('', 'Reference SHA-256 · '+sha256, '',
      (pixels ? 'PNG '+pixels.join(' × ')+' physical pixels. ' : '') +
      (match ? 'The baseline PNG matches the supplied file byte for byte.' :
        'The files differ. Check crop, scale, state and content visually. A hash cannot judge visual similarity.'));
  }
  return lines.join('\n')+'\n';
}

export async function record(mode, file, destination, reference) {
  requireTrue(['before','after'].includes(mode) && file && destination && (!reference || mode==='before'),
    'Usage: node verify.mjs before CASE.json NEW_DIR [REFERENCE_IMAGE] | after CASE.json SAME_DIR');
  const out = resolve(destination);
  const raw = await readFile(file,'utf8');
  const c = validate(JSON.parse(raw.replace(/^\uFEFF/,'')));
  const caseHash = digest(json(c));
  const engine = await readFile(new URL('./probe.mjs',import.meta.url),'utf8');
  const test = makeTest(engine,c);
  const stamp = digest(engine + await readFile(new URL(import.meta.url),'utf8'));
  const phase = join(out,mode);
  let base;
  if (mode==='before') {
    const ref = await referenceOf(reference);
    await mkdir(out,{mode:0o700});
    base={caseHash,reference:ref,engineHash:stamp,testHash:digest(test)};
    await store(join(out,'case.json'),json(c));
    await store(join(out,'regression.test.mjs'),test);
  } else {
    base=JSON.parse(await readFile(join(out,'before.json'),'utf8'));
    requireTrue(base.status==='REPRODUCED','A stable failing baseline is required');
    requireTrue(JSON.stringify(base.rows.map(row=>row.width))===JSON.stringify([c.width,...c.nearby])
      && base.rows[0].checks[0].reproduced===true,'Baseline does not match this run');
    requireTrue(base.caseHash===caseHash && digest(await readFile(join(out,'case.json')))===caseHash,
      'Case changed. Start a fresh baseline.');
    requireTrue(base.engineHash===stamp && base.testHash===digest(test) &&
      digest(await readFile(join(out,'regression.test.mjs')))===base.testHash,'Probe or test changed');
    for (const row of base.rows) {
      requireTrue(row.sha256===digest(await readFile(join(out,'before',row.width+'.png'))),'Baseline screenshot changed');
    }
    try {
      await access(join(out,'after.json'));
      throw new Error('This evidence folder already has a final run');
    } catch (e) { if (e.code!=='ENOENT') throw e; }
  }
  // Preserve failed attempts. Allow retrying after another small patch.
  let folder=phase;
  for (let n=1;;n++) {
    try { await mkdir(folder,{mode:0o700}); break; }
    catch(e) { if (e.code!=='EEXIST' || mode!=='after' || n>100) throw e; folder=phase+'-'+n; }
  }
  const browser=await openBrowser();
  const rows=[];
  try {
    if (mode==='before') base.browser=browser.version();
    else requireTrue(base.browser===browser.version(),'Browser version changed');
    for (const width of [c.width,...c.nearby]) {
      let hash;
      const row=await probe(browser,c,width,async png=>{
        hash=digest(png);
        await store(join(folder,width+'.png'),png);
      });
      const repeat=await probe(browser,c,width);
      requireTrue(json(row)===json(repeat),'Inconsistent runs at '+width+'px. Stabilize the fixture.');
      if (mode==='after') requireTrue(row.path===base.rows[rows.length].path,'Route changed');
      rows.push({...row,sha256:hash});
      console.log(mode+' '+width+'px: '+brief(row));
    }
  } finally { await browser.close(); }
  if (mode==='before') {
    base.rows=rows;
    base.status=rows[0].checks[0].reproduced?'REPRODUCED':'NOT_REPRODUCED';
    await store(join(out,'before.json'),json(base));
    await store(join(out,'baseline.md'),report(c,base,null,base.status));
    return base.status;
  }
  const status=rows.every(fullRun)?'CHECKS_PASSED':'STILL_FAILING';
  const result={caseHash,rows,status};
  const sub=folder.slice(out.length+1);
  const md=report(c,base,rows,status).replaceAll('](after/',']('+sub+'/');
  await store(join(folder,'result.json'),json(result));
  if (status==='CHECKS_PASSED') {
    await store(join(out,'report.md'),md);
    await store(join(out,'after.json'),json({...result,folder:sub}));
  } else await store(join(out,sub+'.md'),md);
  return status;
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const args=process.argv.slice(2);
  if (args[0]==='--help') {
    console.log('node verify.mjs before CASE.json NEW_DIR [REFERENCE_IMAGE]\nnode verify.mjs after CASE.json SAME_DIR\nSee references/usage.md for cases and statuses.');
  } else {
    try {
      requireTrue(args.length===3 || args.length===4,'Expected before/after, case and output directory. See --help.');
      const status=await record(...args);
      console.log(status);
      process.exitCode={REPRODUCED:0,CHECKS_PASSED:0,NOT_REPRODUCED:2,STILL_FAILING:1}[status];
    } catch(e) {
      console.error('BLOCKED: '+e.message.split('\n')[0]);
      process.exitCode=3;
    }
  }
}
