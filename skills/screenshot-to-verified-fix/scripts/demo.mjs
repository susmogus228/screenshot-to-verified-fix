// Only synthetic, in-memory data. This demo never edits the HTML on disk.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { record } from './verify.mjs';

const dir = resolve(process.argv[2] ?? 'svf-evidence');
const c = JSON.parse(await readFile(new URL('../examples/checkout.json',import.meta.url),'utf8'));
const broken = await readFile(new URL('../examples/checkout.html',import.meta.url),'utf8');
const repaired = broken.replace('#pay{position:absolute;right:20px}', 'footer{flex-wrap:wrap}');
let page = broken;
const server = createServer((req, res) => {
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end(page);
});
await mkdir(dir,{mode:0o700});
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  c.url = 'http://127.0.0.1:' + server.address().port + '/';
  const file = join(dir,'checkout.json');
  const proof = join(dir,'proof');
  await writeFile(file,JSON.stringify(c,null,2),{flag:'wx'});
  if (await record('before',file,proof)!=='REPRODUCED') throw new Error('The demo did not reproduce');
  page = repaired;
  if (await record('after',file,proof)!=='CHECKS_PASSED') throw new Error('The demo did not pass');
  console.log('Open ' + join(proof,'report.md'));
} finally { server.close(); }
