const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = readFileSync('docs/index.html', 'utf8');
function open(query = '') {
  const errors = [];
  const console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, { url: 'https://example.org/awesome-ai2-thor/' + query, runScripts: 'dangerously', virtualConsole: console });
  assert.deepEqual(errors, [], 'generated page must initialize without script errors');
  return dom;
}
function data(dom) { return JSON.parse(dom.window.document.getElementById('catalog-data').textContent); }
function count(dom) { return dom.window.document.querySelectorAll('.entry').length; }
function input(dom, id, value) {
  const element = dom.window.document.getElementById(id);
  element.value = value;
  element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

test('default catalog includes every native resource, with no text-only papers', () => {
  const dom = open();
  const entries = data(dom);
  assert.equal(count(dom), entries.filter(e => e.scope === 'thor-native').length);
  assert.equal(dom.window.document.querySelectorAll('.room').length, 10);
  assert.equal(dom.window.document.querySelectorAll('.entry.must-read').length, 26);
  assert.equal(dom.window.document.querySelectorAll('.adjacent-label').length, 0);
  dom.window.close();
});

test('room selection filters and deselects, preserving shareable parameters', () => {
  const dom = open();
  const button = dom.window.document.querySelector('[data-room="navigation"]');
  button.click();
  assert.equal(count(dom), data(dom).filter(e => e.scope === 'thor-native' && e.section === 'navigation').length);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(new URL(dom.window.location.href).searchParams.get('room'), 'navigation');
  button.click();
  assert.equal(new URL(dom.window.location.href).searchParams.has('room'), false);
  dom.window.close();
});

test('search matches titles and editorial copy without interpreting HTML', () => {
  const dom = open();
  input(dom, 'search', 'procedurally');
  const expected = data(dom).filter(e => e.scope === 'thor-native' && (e.title + ' ' + e.short + ' ' + e.highlight).toLowerCase().includes('procedurally'));
  assert.equal(count(dom), expected.length);
  assert.ok(expected.length > 0);
  input(dom, 'search', '<img src=x onerror=alert(1)>');
  assert.equal(count(dom), 0);
  assert.equal(dom.window.document.querySelectorAll('#entry-list img').length, 0);
  dom.window.document.querySelector('.empty button').click();
  assert.equal(count(dom), data(dom).filter(e => e.scope === 'thor-native').length);
  dom.window.close();
});

test('environment and year filters compose and survive a URL reload', () => {
  const dom = open('?room=navigation&env=procthor&year=2024');
  const expected = data(dom).filter(e => e.scope === 'thor-native' && e.section === 'navigation' && e.env.includes('ProcTHOR') && Number(e.year) >= 2024);
  assert.equal(count(dom), expected.length);
  input(dom, 'search', 'navigation');
  const reload = open(dom.window.location.search);
  assert.equal(count(reload), count(dom));
  assert.equal(reload.window.document.getElementById('search').value, 'navigation');
  input(dom, 'year', 2026);
  assert.ok([...dom.window.document.querySelectorAll('.year-title')].every(e => e.textContent === '2026'));
  reload.window.close();dom.window.close();
});

test('text-only appendix is opt-in and cannot alter room counts or must-reads', () => {
  const dom = open();
  const rooms = [...dom.window.document.querySelectorAll('.room-count')].map(e => e.textContent);
  const include = dom.window.document.getElementById('include-adjacent');
  include.checked = true;include.dispatchEvent(new dom.window.Event('change'));
  assert.equal(count(dom), data(dom).length);
  assert.equal(dom.window.document.querySelectorAll('.adjacent-label').length, data(dom).filter(e => e.scope === 'alfworld-adjacent').length);
  assert.equal(dom.window.document.querySelectorAll('.must-read .adjacent-label').length, 0);
  assert.deepEqual([...dom.window.document.querySelectorAll('.room-count')].map(e => e.textContent), rooms);
  assert.equal(new URL(dom.window.location.href).searchParams.get('text'), '1');
  dom.window.close();
});

test('all rooms and filters use native keyboard-focusable controls', () => {
  const dom = open();
  for (const button of dom.window.document.querySelectorAll('.room,.chip')) {
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.type, 'button');
    button.focus();assert.equal(dom.window.document.activeElement, button);
  }
  assert.ok(html.includes('prefers-reduced-motion:reduce'));
  assert.ok(html.includes('animation:none;stroke-dashoffset:0'));
  dom.window.close();
});

test('invalid URL filters fall back safely', () => {
  const dom = open('?room=unknown&env=unknown&year=NaN');
  assert.equal(count(dom), data(dom).filter(e => e.scope === 'thor-native').length);
  dom.window.close();
});

test('family diagram parses with Mermaid and rejects invalid syntax', async () => {
  const dom = new JSDOM('');
  global.window = dom.window;global.document = dom.window.document;
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
  for (const file of ['README.md', 'README.zh-CN.md']) {
    const code = readFileSync(file, 'utf8').match(/```mermaid\n([\s\S]+?)```/)[1];
    const parsed = await mermaid.parse(code);
    assert.equal(parsed.diagramType, 'flowchart-v2');
  }
  await assert.rejects(() => mermaid.parse('flowchart LR\n A[broken'));
  dom.window.close();
});

test('bilingual EN/ZH toggle translates chrome and copy while keeping paper titles verbatim', () => {
  const dom = open();
  const doc = dom.window.document;
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(doc.querySelector('[data-room="platforms"] .room-name').textContent, 'Foyer');
  doc.getElementById('lang-toggle').click();
  assert.equal(doc.documentElement.lang, 'zh-CN');
  assert.equal(new URL(dom.window.location.href).searchParams.get('lang'), 'zh');
  assert.equal(doc.querySelector('[data-room="platforms"] .room-name').textContent, '玄关');
  assert.equal(doc.querySelector('[data-room="navigation"] .room-name').textContent, '客厅');
  const firstEntry = data(dom).find(e => e.scope === 'thor-native' && e.title.startsWith('AI2-THOR:'));
  const card = doc.getElementById(firstEntry.anchor);
  assert.equal(card.querySelector('.entry-title').textContent, firstEntry.title);
  assert.equal(card.querySelector('.entry-short').textContent, firstEntry.highlight_zh);
  const reloaded = open('?lang=zh');
  assert.equal(reloaded.window.document.documentElement.lang, 'zh-CN');
  assert.equal(reloaded.window.document.getElementById('hero-title').textContent, 'THOR 家族图谱');
  doc.getElementById('lang-toggle').click();
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(new URL(dom.window.location.href).searchParams.has('lang'), false);
  reloaded.window.close();
  dom.window.close();
});

test('manual theme toggle cycles dark/light/auto and persists in localStorage', () => {
  const dom = open();
  const doc = dom.window.document;
  const btn = doc.getElementById('theme-toggle');
  assert.equal(doc.documentElement.dataset.theme, undefined);
  btn.click();
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(dom.window.localStorage.getItem('thor-theme'), 'dark');
  btn.click();
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(dom.window.localStorage.getItem('thor-theme'), 'light');
  btn.click();
  assert.equal(doc.documentElement.dataset.theme, undefined);
  assert.equal(dom.window.localStorage.getItem('thor-theme'), null);
  assert.ok(html.includes(':root[data-theme="dark"]'));
  assert.ok(html.includes(':root[data-theme="light"]'));
  dom.window.close();
});

test('floorplan updates dynamic room counts, live status bar, and route hover linkage', () => {
  const dom = open();
  const doc = dom.window.document;
  const envBtn = doc.querySelector('.chip[data-env="ProcTHOR"]');
  envBtn.click();
  const navRoom = doc.querySelector('[data-room="navigation"]');
  const navNow = Number(navRoom.querySelector('.rc-now').textContent);
  const expectedNav = data(dom).filter(e => e.scope === 'thor-native' && e.section === 'navigation' && e.env.includes('ProcTHOR')).length;
  assert.equal(navNow, expectedNav);
  assert.ok(navRoom.querySelector('.rc-of').textContent.startsWith('/'));
  const zeroRooms = [...doc.querySelectorAll('.room.is-empty')];
  assert.ok(zeroRooms.length > 0);
  const mobileChip = doc.querySelector('[data-room-chip="navigation"]');
  assert.ok(mobileChip.textContent.includes(`${expectedNav}/`));

  const status = doc.getElementById('plan-status');
  const defaultNote = status.textContent;
  navRoom.dispatchEvent(new dom.window.Event('focus'));
  assert.ok(status.textContent.includes('Navigation'));
  assert.ok(status.textContent.includes('Living room'));
  navRoom.dispatchEvent(new dom.window.Event('blur'));
  assert.equal(status.textContent, defaultNote);

  envBtn.click(); // reset to overview so routes are visible
  const firstRoute = doc.querySelector('.route');
  const firstLink = firstRoute.querySelector('a');
  firstLink.dispatchEvent(new dom.window.FocusEvent('focusin', { bubbles: true }));
  assert.equal(doc.getElementById('plan').classList.contains('has-route-hover'), true);
  assert.ok(doc.querySelectorAll('.room.is-route-hit').length >= 2);
  firstLink.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true }));
  assert.equal(doc.getElementById('plan').classList.contains('has-route-hover'), false);
  dom.window.close();
});

test('year sparkline exact mode, quick toggles, sort, active filter pills, and year quick-jump work together', () => {
  const dom = open();
  const doc = dom.window.document;
  assert.equal(doc.getElementById('year-jump').hidden, false);
  assert.ok(doc.querySelectorAll('#year-jump a').length >= 3);

  const bar2024 = doc.querySelector('.spark-bar[data-year="2024"]');
  bar2024.click();
  assert.equal(new URL(dom.window.location.href).searchParams.get('year'), '2024');
  assert.equal(new URL(dom.window.location.href).searchParams.get('year_mode'), 'exact');
  assert.ok([...doc.querySelectorAll('.year-title')].every(e => e.textContent === '2024'));
  assert.equal(doc.getElementById('year-jump').hidden, true);

  input(dom, 'year', 2025);
  assert.equal(new URL(dom.window.location.href).searchParams.has('year_mode'), false);
  assert.equal(new URL(dom.window.location.href).searchParams.get('year'), '2025');

  doc.getElementById('filter-must').click();
  assert.equal(new URL(dom.window.location.href).searchParams.get('must'), '1');
  assert.ok([...doc.querySelectorAll('.entry')].every(li => li.classList.contains('must-read')));

  doc.getElementById('filter-code').click();
  assert.equal(new URL(dom.window.location.href).searchParams.get('code'), '1');
  const codeIds = new Set(data(dom).filter(e => e.links.code || e.links.official_code || e.links.sgclip_code).map(e => e.anchor));
  assert.ok([...doc.querySelectorAll('.entry')].every(li => codeIds.has(li.id)));

  const pills = doc.querySelectorAll('#active-filters .filter-pill');
  assert.equal(pills.length, 3);
  assert.equal(doc.getElementById('filters-badge').textContent, '(3)');
  pills[0].click(); // remove year pill
  assert.equal(doc.querySelectorAll('#active-filters .filter-pill').length, 2);

  const sortEl = doc.getElementById('sort');
  sortEl.value = 'title';
  sortEl.dispatchEvent(new dom.window.Event('change'));
  assert.equal(new URL(dom.window.location.href).searchParams.get('sort'), 'title');
  const titles = [...doc.querySelectorAll('.entry-title')].map(el => el.textContent);
  const sortedTitles = [...titles].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(titles, sortedTitles);

  sortEl.value = 'added';
  sortEl.dispatchEvent(new dom.window.Event('change'));
  assert.equal(new URL(dom.window.location.href).searchParams.get('sort'), 'added');
  assert.ok(doc.querySelectorAll('.year-title')[0].textContent.startsWith('Added '));

  doc.querySelector('#active-filters .text-button').click();
  assert.equal(doc.getElementById('active-filters').hidden, true);
  assert.equal(count(dom), data(dom).filter(e => e.scope === 'thor-native').length);
  dom.window.close();
});

test('multi-field AND search, XSS-safe mark highlighting, shortcuts, BibTeX, anchor copy, and topic tags', () => {
  const dom = open();
  const doc = dom.window.document;
  const copied = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', {
    value: { writeText: text => { copied.push(text); return Promise.resolve(); } },
    configurable: true,
  });

  // Search by arXiv ID
  input(dom, 'search', '1712.05474');
  assert.equal(count(dom), 1);
  assert.ok(doc.querySelector('.entry-title').textContent.startsWith('AI2-THOR:'));

  // Multi-token AND search + <mark> highlight
  input(dom, 'search', 'procthor procedural');
  assert.ok(count(dom) >= 1);
  assert.ok(doc.querySelectorAll('#entry-list mark.hl').length >= 1);

  // BibTeX copy
  const bibBtn = doc.querySelector('.bib-btn');
  bibBtn.click();
  assert.ok(copied.length === 1 && /^@(inproceedings|article|misc)\{/.test(copied[0]) && copied[0].includes('title = {{'));
  assert.equal(bibBtn.textContent, 'Copied');

  // Anchor copy
  const anchorBtn = doc.querySelector('.anchor-copy');
  anchorBtn.click();
  assert.ok(copied.length === 2 && copied[1].includes('#'));

  // Escape clears and blurs search; '/' focuses search
  const searchEl = doc.getElementById('search');
  searchEl.focus();
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(searchEl.value, '');
  assert.notEqual(doc.activeElement, searchEl);
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
  assert.equal(doc.activeElement, searchEl);

  // Clicking a topic tag chip populates search
  const tagChip = doc.querySelector('.tag-chip');
  const tagText = tagChip.textContent;
  tagChip.click();
  assert.equal(searchEl.value, tagText);
  assert.ok(count(dom) >= 1);
  dom.window.close();
});
