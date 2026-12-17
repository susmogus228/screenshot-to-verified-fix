// Shared by the recorder and the self-contained regression test.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

function insist(condition, reason) {
  if (!condition) throw new Error(reason);
}

function keys(object, allowed, label) {
  insist(object && typeof object === 'object' && !Array.isArray(object), 'Expected object for ' + label);
  for (const key of Object.keys(object)) insist(allowed.includes(key), 'Unknown field in ' + label + ': ' + key);
}

function text(value, name) {
  insist(typeof value === 'string' && value.trim() && value.length <= 800, 'Invalid ' + name);
}

function local(url) {
  const u = new URL(url);
  insist(u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    && !u.username && !u.password && !u.search, 'Use an HTTP loopback URL without credentials or query parameters');
  return u;
}

export function validate(c) {
  keys(c, ['url','observed','expected','width','height','nearby','dpr','steps','ready','issue','guards'], 'case');
  text(c.url,'url');
  local(c.url);
  text(c.observed,'observed');
  text(c.expected,'expected');
  const size = n => Number.isInteger(n) && n >= 160 && n <= 4096;
  insist(size(c.width) && size(c.height), 'Use a CSS viewport of 160 to 4096 pixels per dimension');
  insist([1, 1.25, 1.5, 2, 3, 4].includes(c.dpr ?? 1), 'Unsupported device pixel ratio');
  insist(Array.isArray(c.nearby) && c.nearby.length >= 1 && c.nearby.length <= 6
    && c.nearby.every(size) && new Set([c.width,...c.nearby]).size === c.nearby.length+1,
  'Specify one to six distinct comparison widths different from width');
  if (c.ready !== undefined) text(c.ready,'ready selector');
  const steps = c.steps === undefined ? [] : c.steps;
  insist(Array.isArray(steps) && steps.length <= 12, 'Invalid steps');
  for (const step of steps) {
    keys(step,['action','selector','value'],'step');
    insist(['click','fill','press','hover','scroll','wait'].includes(step.action),'Unsupported action');
    text(step.selector,'step selector');
    if (['fill','press'].includes(step.action)) text(step.value,'step value');
    else insist(step.value === undefined,'Unexpected value for ' + step.action);
  }
  const guards = c.guards === undefined ? [] : c.guards;
  insist(Array.isArray(guards) && guards.length <= 8, 'Invalid guards');
  for (const check of [c.issue, ...guards]) {
    keys(check,['kind','target','other','value'],'check');
    insist(['separate','inside','reachable','unclipped','pageFits','text','visible'].includes(check.kind),
      'Unknown check kind');
    text(check.target,'check target');
    if (['inside','separate'].includes(check.kind)) {
      text(check.other,'second selector');
      insist(check.target !== check.other, 'Use two distinct elements');
    } else insist(check.other === undefined, 'Unexpected other selector');
    if (check.kind === 'text') text(check.value,'expected text');
    else insist(check.value === undefined, 'Unexpected check value');
  }
  return c;
}

export async function openBrowser() {
  const fromProject = createRequire(resolve('package.json'));
  let chromium;
  try { ({ chromium } = fromProject('playwright')); }
  catch {
    try { ({ chromium } = fromProject('@playwright/test')); }
    catch { throw new Error('Run from a project with playwright or @playwright/test installed. See references/usage.md.'); }
  }
  return chromium.launch({ headless: true });
}

async function measure(page, check) {
  // A hidden or missing control never earns a pass by occupying zero pixels.
  const pick = async s => {
    const locator = page.locator(s);
    insist(await locator.count() === 1, 'Expected one match for ' + s);
    insist(await locator.isVisible(), 'Hidden target: ' + s);
    return locator;
  };
  const a = await pick(check.target);
  const b = check.other ? await pick(check.other) : null;
  const second = b ? await b.elementHandle() : null;
  return a.evaluate((el, { kind, other, value }) => {
    const fail = message => { throw new Error(message); };
    const round = n => Math.round(n * 100) / 100;
    function bounds(node) {
      const r = node.getBoundingClientRect();
      if (!node.isConnected || !r.width || !r.height || (node.checkVisibility &&
          !node.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }))) {
        fail('Target is detached or invisible');
      }
      return r;
    }
    if (other === el) fail('Both selectors matched the same element');
    const r = bounds(el);
    const s = other && bounds(other);
    const rect = x => [x.x,x.y,x.width,x.height].map(round);
    const result = (pass, detail, reproduced = !pass) => ({
      pass, reproduced, detail, boxes: s ? [rect(r),rect(s)] : [rect(r)]
    });
    const inset = (a,b) => Math.min(a.left-b.left, a.top-b.top, b.right-a.right, b.bottom-a.bottom);
    const frame = {left:0,top:0,right:document.documentElement.clientWidth,bottom:innerHeight};
    const inFrame = inset(r,frame) >= -0.5;
    const clips = (node, box) => {
      for (let p=node.parentElement;p;p=p.parentElement) {
        const style = getComputedStyle(p);
        const pr = p.getBoundingClientRect();
        if (style.overflowX !== 'visible' && (box.left < pr.left-0.5 || box.right > pr.right+0.5)) return true;
        if (style.overflowY !== 'visible' && (box.top < pr.top-0.5 || box.bottom > pr.bottom+0.5)) return true;
      }
      return false;
    };
    const center = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    const hit = center && (center === el || el.contains(center));
    const blocked = !!el.closest(':disabled,[aria-disabled="true"],[inert]');
    switch (kind) {
      case 'separate': {
        const dx = Math.max(0,Math.min(r.right,s.right)-Math.max(r.left,s.left));
        const dy = Math.max(0,Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top));
        const visible = inFrame && inset(s,frame)>=-0.5 && !clips(el,r) && !clips(other,s);
        return result(visible && (dx <= 0.5 || dy <= 0.5),
          'overlap ' + round(dx*dy) + ' px²' + (visible ? '' : ', clipped or offscreen'), dx>0.5 && dy>0.5);
      }
      case 'inside': {
        const margin = inset(r,s);
        return result(margin >= -0.5 && inFrame && !clips(el,r), 'minimum inset ' + round(margin) + ' px',margin < -0.5);
      }
      case 'reachable':
        return result(!!hit && !blocked && inFrame && !clips(el,r),
          (hit ? 'center hits target' : 'center blocked') + (blocked ? ', disabled' : '') +
          (!inFrame || clips(el,r) ? ', clipped or offscreen' : ''));
      case 'unclipped': {
        const x=el.scrollWidth-el.clientWidth, y=el.scrollHeight-el.clientHeight;
        if (!el.clientWidth || !el.clientHeight) fail('Use a measurable block for unclipped');
        return result(x<=1 && y<=1 && inFrame && !clips(el,r), 'excess ' + x + ' × ' + y + ' px',x>1 || y>1);
      }
      case 'pageFits': {
        const excess = document.documentElement.scrollWidth-frame.right;
        return result(excess<=1 && inFrame && !clips(el,r),'horizontal page excess ' + excess + ' px',excess>1);
      }
      case 'text': {
        const matches = el.innerText.replace(/\s+/g,' ').trim() === value;
        const overflow = el.clientWidth && (el.scrollWidth>el.clientWidth+1 || el.scrollHeight>el.clientHeight+1);
        return result(matches && inFrame && !clips(el,r) && !overflow,
          (matches ? 'inner text matches' : 'inner text differs') + (overflow ? ', content overflows' : ''),
          !matches);
      }
      case 'visible':
        return result(inFrame && !clips(el,r), 'viewport inset ' + round(inset(r,frame)) + ' px');
      default: fail('Unsupported check');
    }
  }, {kind: check.kind, other:second, value:check.value});
}

export async function probe(browser, c, width, capture) {
  validate(c);
  const origin = local(c.url).origin;
  const ctx = await browser.newContext({
    viewport:{width, height:c.height}, deviceScaleFactor:c.dpr ?? 1, locale:'en-US',
    timezoneId:'UTC', colorScheme:'light', reducedMotion:'reduce',
    serviceWorkers:'block', acceptDownloads:false
  });
  ctx.setDefaultTimeout(5000);
  try {
    const blocked = new Set();
    await ctx.route('**/*', async route => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.origin === origin && ['GET','HEAD'].includes(req.method())) {
        try {
          // A browser redirect could otherwise leave the original route handler.
          const response = await route.fetch({maxRedirects:0, timeout:10000});
          if (response.status()<300 || response.status()>=400) {
            if (response.status()>=400) blocked.add('missing resource');
            return await route.fulfill({response});
          }
        } catch { blocked.add('fetch'); }
      }
      blocked.add('request');
      return route.abort('blockedbyclient');
    });
    await ctx.routeWebSocket('**/*', ws => ws.close());
    const page = await ctx.newPage();
    const response = await page.goto(c.url, {waitUntil:'load',timeout:12000});
    insist(response?.ok(), 'Local page did not load with a successful status');
    for (const step of c.steps ?? []) {
      const loc = page.locator(step.selector);
      switch (step.action) {
        case 'click': await loc.click(); break;
        case 'fill': await loc.fill(step.value); break;
        case 'press': await loc.press(step.value); break;
        case 'hover': await loc.hover(); break;
        case 'scroll': await loc.scrollIntoViewIfNeeded(); break;
        case 'wait': await loc.waitFor({state:'visible'}); break;
      }
    }
    if (c.ready) await page.locator(c.ready).waitFor({state:'visible'});
    insist(new URL(page.url()).origin === origin && ctx.pages().length===1,'Unexpected navigation or popup');
    await page.evaluate(async () => {
      await Promise.race([document.fonts.ready,new Promise((_, reject) => setTimeout(()=>reject(Error('Fonts timed out')),4000))]);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    const checks = [c.issue,...(c.guards ?? [])];
    const read = async () => {
      const results = [];
      for (const item of checks) results.push(await measure(page,item));
      return results;
    };
    const first = await read();
    const png = await page.screenshot({ animations:'disabled',caret:'hide',scale:'css', timeout:6000 });
    const second = await read();
    insist(JSON.stringify(first) === JSON.stringify(second),'Unstable geometry or result around the screenshot');
    insist(!blocked.size,'A request failed or was blocked (redirect, origin or method). Use a self-contained local fixture.');
    if (capture) await capture(png);
    return {width,checks:second, path:new URL(page.url()).pathname};
  } finally { await ctx.close(); }
}
