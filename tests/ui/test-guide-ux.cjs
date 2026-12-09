// Usage guide, first-run banner, guide jumps and soft tips. Runs the shared
// harness of test-ui.cjs once per flavor with simulated host and storage APIs;
// no Tavern or model endpoint is contacted.
const fs = require('node:fs'), Module = require('node:module');
const base = fs.readFileSync('tests/ui/test-ui.cjs', 'utf8');
const start = base.indexOf('console.log(await evaluate'), end = base.indexOf("await cdp('Browser.close');", start);
if (start < 0 || end < start || !base.startsWith('(async () => {')) throw Error('Harness markers changed');
const NO_VARIABLE_ID = '0257f4b5-bfa7-4729-8d79-96e9abf760bc';

const run = async (cdp, evaluate, flavor) => {
  const fs = require('node:fs'), assert = require('node:assert/strict');
  const results = [];
  const check = async (name, expression, detail) => {
    const ok = await evaluate(expression);
    assert(ok, name + (detail ? ' ' + JSON.stringify(await evaluate(detail)) : ''));
    results.push(name);
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const waitReady = async () => {
    for (let i = 0; i < 60; i++) { if (await evaluate('window.testReady&&!!window.ui?.shadow?.querySelector(".panel")')) return; await wait(100); }
    throw Error('Harness did not restart');
  };
  const storageKey = `${flavor.elementIdPrefix}-ui:a980269e-8d77-4f5e-bad7-b2fe0a2cd470`;
  const setViewport = async (width, height) => {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 1, mobile: width < 720 });
    await evaluate(`ui.shadow.querySelector('.destined-root').classList.toggle('mobile-layout',${width}<720);ui.render()`);
    await wait(80);
  };
  const shot = async name => { const image = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`.ui-review/${name}.png`, Buffer.from(image.data, 'base64')); };
  // A clean browser profile is the first open: reload with empty UI storage.
  await evaluate(`localStorage.removeItem(${JSON.stringify(storageKey)})`);
  await cdp('Page.reload');
  await waitReady();
  await evaluate('ui.settle()');
  const before = await evaluate('JSON.stringify({data,stored,vars})');

  await check('首次打开在配置栏下方显示独立欢迎条，不改动内容区结构',
    `(()=>{const slot=ui.shadow.querySelector('.welcome-banner-slot');return !!slot&&slot.previousElementSibling?.classList.contains('configuration-shortcut')&&slot.nextElementSibling?.classList.contains('panel-layout')&&!!slot.querySelector('.welcome-banner [data-action="tab"][data-tab="guide"]')&&!!slot.querySelector('[data-action="dismiss-welcome"]')&&slot.textContent.includes('第一次用？')&&!ui.shadow.querySelector('.content .welcome-banner')&&ui.shadow.querySelector('.content').firstElementChild.classList.contains('section-head')})()`);
  await evaluate(`ui.shadow.querySelector('.welcome-banner [data-tab="guide"]').click()`);
  await check('欢迎条「使用指南」直达指南页并在指南页隐藏欢迎条',
    `ui.state.activeTab==='guide'&&!ui.shadow.querySelector('.welcome-banner')&&!!ui.shadow.querySelector('.guide-page[data-guide-page="${flavor.id}"]')&&ui.shadow.querySelector('.tabs button.active')?.dataset.tab==='guide'&&ui.shadow.querySelector('.tabs button:last-child')?.dataset.tab==='guide'`);

  const guideText = await evaluate(`ui.shadow.querySelector('.guide-page').textContent`);
  if (flavor.id === 'general') {
    assert(guideText.includes('主接口变量 / 额外接口变量 / 无变量') && !guideText.includes('主 API') && guideText.includes('织梦 Reverie'), 'general guide content');
  } else {
    assert(guideText.includes('「主 API」或「额外 API」') && guideText.includes('MVU') && !guideText.includes('无变量') && guideText.includes('命定·黄昏 Prime'), 'prime guide content');
  }
  results.push(`${flavor.id} 指南按版本显示变量模式与专属说明`);
  for (const text of ['新手 3 步快速开始', '3/3 条消息', '提示词查看器', '131072', '200 PROHIBITED_CONTENT', '400 拒绝当前输入', 'Gemini 输入防护', '伪造调用', '524 / 499 / Socket hang up', '502 / 499', 'Requests ending with a model turn', '「假流式」前缀', '「抗截断」前缀', '回复摘要和后台总结', '正文字数为什么不是越多越好', '全局设定和专项条目', '讨论模式怎么用', '编辑模式与预设条目', '配置管理与换版迁移', '常见报错码速查', '401 / 403', '404', '429', '503']) {
    assert(guideText.includes(text), 'guide text missing: ' + text);
  }
  assert(!/\bpg\b/iu.test(guideText), 'guide must not name a specific channel');
  await check('指南包含 3 步、3/3 结构图文卡、6 类症状、6 个默认折叠技巧与默认折叠的报错码速查',
    `ui.shadow.querySelectorAll('.guide-step').length===3&&!!ui.shadow.querySelector('[data-guide-structure]')&&ui.shadow.querySelectorAll('[data-guide-structure] img').length===2&&ui.shadow.querySelectorAll('.guide-symptom-card').length===6&&ui.shadow.querySelectorAll('details.guide-fold:not(.guide-codes)').length===6&&[...ui.shadow.querySelectorAll('details.guide-fold')].every(d=>!d.open)&&!!ui.shadow.querySelector('details.guide-codes .guide-code-table')`);
  await wait(120);
  await check('提示词查看器两张对照截图加载完成且可点击放大预览并关闭',
    `(()=>{const imgs=[...ui.shadow.querySelectorAll('[data-guide-structure] img')];if(!imgs.every(i=>i.complete&&i.naturalWidth>0))return false;ui.shadow.querySelector('[data-action="guide-zoom"][data-image="ok"]').click();const box=ui.shadow.querySelector('.guide-lightbox');const opened=!!box&&!!box.querySelector('img');box?.querySelector('.compact-close')?.click();return opened&&!ui.shadow.querySelector('.guide-lightbox');})()`);

  const jumpTo = async (selector, settle = 900) => {
    await evaluate(`(()=>{if(ui.state.activeTab!=='guide'){ui.state.activeTab='guide';ui.render();}const b=ui.shadow.querySelector(${JSON.stringify(selector)});if(!b)throw Error('Missing jump '+${JSON.stringify(selector)});b.click();})()`);
    await wait(settle);
  };
  const visible = anchor => `(()=>{const c=ui.shadow.querySelector('.content'),e=[...c.querySelectorAll('[data-anchor="${anchor}"]')].find(n=>n.tagName!=='BUTTON');if(!e)return false;const r=e.getBoundingClientRect(),b=c.getBoundingClientRect();return r.top>=b.top-4&&r.top<=b.bottom-24&&(r.top<=b.top+b.height*0.6||c.scrollTop>=c.scrollHeight-c.clientHeight-2);})()`;

  await evaluate(`ui.state.disclosures.delete('noise-controls');ui.state.disclosures.delete('input-escape')`);
  await jumpTo('[data-guide-symptom="routing"] [data-action="guide-jump"]');
  await check('「被路由降智」直达模型与工具并自动展开输入噪声、滚动定位',
    `ui.state.activeTab==='tools'&&ui.shadow.querySelector('details[data-noise-controls]').open&&${visible('noise')}`,
    `({tab:ui.state.activeTab,open:ui.shadow.querySelector('details[data-noise-controls]')?.open,scroll:ui.shadow.querySelector('.content').scrollTop})`);
  await jumpTo('[data-guide-symptom="input-block"] [data-action="guide-jump"]');
  await check('「拒绝输入」直达并自动展开 Gemini 输入转义',
    `ui.state.activeTab==='tools'&&ui.shadow.querySelector('details[data-input-escape-controls]').open&&${visible('input-escape')}`);
  await jumpTo('[data-guide-symptom="timeout"] [data-target="streaming"]');
  await check('「超时」可直达流式输出', `ui.state.activeTab==='tools'&&${visible('streaming')}`);
  await jumpTo('.guide-step [data-target="variables"]');
  await check('第 2 步直达日常调整变量处理模式', `ui.state.activeTab==='daily'&&${visible('variables')}`);
  await jumpTo('[data-guide-symptom="timeout"] [data-target="length"]');
  await check('「检查正文字数」直达字数卡片', `ui.state.activeTab==='daily'&&${visible('length')}`);
  await evaluate(`ui.state.activeTab='guide';ui.render();ui.shadow.querySelector('[data-disclosure="guide-global"]').open=true`);
  await jumpTo('[data-disclosure="guide-global"] [data-target="globalSettings"]');
  await check('技巧卡直达自定义设定的全局设定', `ui.state.activeTab==='custom-settings'&&${visible('preference')}`);
  await evaluate(`ui.state.activeTab='guide';ui.render();ui.shadow.querySelector('[data-disclosure="guide-configurations"]').open=true`);
  await jumpTo('[data-disclosure="guide-configurations"] [data-target="configurations"]');
  await check('技巧卡直达设置页配置管理', `ui.state.activeTab==='settings'&&${visible('configurations')}`);
  await jumpTo('[data-guide-symptom="prefill"] [data-target="summaryPrompts"]', 300);
  await check('「预填充不支持」直达总结设置的提示词子页',
    `ui.state.activeTab==='summary'&&(!ui.shadow.querySelector('.summary-slot .sa-tab-item')||ui.shadow.querySelector('.summary-slot .sa-tab-item.active')?.dataset.tab==='prompts')`);

  // Non-Gemini adapters fold the Gemini-only area; switching back expands it.
  await evaluate(`(async()=>{await ui.selectModelAdapter('Claude');await ui.settle();ui.state.disclosures.delete('gemini-protection');ui.state.activeTab='tools';ui.render();})()`);
  await check('非 Gemini 适配自动折叠 Gemini 专属区，噪声仍在其下方',
    `(()=>{const f=ui.shadow.querySelector('details.gemini-protection-fold[data-disclosure="gemini-protection"]');return !!f&&!f.open&&f.querySelector('summary small').textContent.includes('无需调整')&&!ui.shadow.querySelector('section[data-gemini-protection]')&&f.nextElementSibling?.matches('details[data-noise-controls]')&&f.querySelector('[data-action="input-escape-enabled"]').disabled})()`);
  await jumpTo('[data-guide-symptom="input-block"] [data-action="guide-jump"]');
  await check('非 Gemini 时直达输入转义会一并展开父级专属区且控件保持禁用',
    `ui.shadow.querySelector('details.gemini-protection-fold').open&&ui.shadow.querySelector('details[data-input-escape-controls]').open&&ui.shadow.querySelector('[data-action="input-escape-enabled"]').disabled`);
  await evaluate(`(async()=>{ui.state.disclosures.delete('gemini-protection');await ui.selectModelAdapter('Gemini');await ui.settle();ui.state.activeTab='tools';ui.render();})()`);
  await check('切回 Gemini 后专属区直接展开', `!!ui.shadow.querySelector('section[data-gemini-protection]')&&!ui.shadow.querySelector('.gemini-protection-fold')`);

  // Length tips: strictly above 3000, live with drafts, never blocking a save.
  await evaluate(`ui.state.activeTab='daily';ui.render()`);
  const modern = await evaluate(`!!ui.shadow.querySelector('[data-action="length-number"]')`);
  const typeLength = async value => {
    await evaluate(`(()=>{const e=ui.shadow.querySelector(${JSON.stringify(modern ? '[data-action="length-number"][data-boundary="minimum"]' : '[data-action="field-number"][data-field="hanzi"]')});e.focus();e.value=${JSON.stringify(String(value))};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate('ui.settle()');
  };
  if (modern) { await evaluate(`(async()=>{await ui.setLengthMode('minimum');ui.renderActiveContent();})()`); await evaluate('ui.settle()'); }
  const savedLength = modern ? 'vars.managed_values.min_hanzi' : 'vars.managed_values.min_hanzi';
  await typeLength(3000);
  await check('正文字数 3000 不提示', `!ui.shadow.querySelector('[data-length-tip]')&&${savedLength}==='3000'`);
  await typeLength(3001);
  await check('正文字数 3001 实时显示温和软提示且照常保存',
    `(()=>{const t=ui.shadow.querySelector('[data-length-tip]');return !!t&&t.classList.contains('soft-tip')&&t.textContent.includes('1500～3000')&&!t.textContent.includes('工具')&&${savedLength}==='3001'&&ui.shadow.activeElement?.dataset.action===${JSON.stringify(modern ? 'length-number' : 'field-number')}})()`);
  await evaluate('ui.renderActiveContent()');
  await check('重新渲染后保留字数软提示', `!!ui.shadow.querySelector('[data-length-tip]')`);
  // Tool tails come from newer presets; add them like the main UI suite does.
  await evaluate(`(async()=>{
    const toolPrompts=[{id:'22349298-676f-4e54-b9d5-1804242dd414',name:'🔌 Gemini工具一次调用',enabled:false,role:'system',position:{type:'relative'},content:'<|命定_工具输出|>\\nTool once'},{id:'9439d30d-d279-4fdc-be8e-d81ef68bb31b',name:'🔌 Gemini工具两次调用',enabled:false,role:'system',position:{type:'relative'},content:'<|命定_工具输出|>\\nTool split'}];
    window.guideToolFixture={data:structuredClone(data),stored:structuredClone(stored),vars:structuredClone(vars)};
    for(const target of [data,stored]){const anchor=target.prompts.findIndex(p=>p.id==='8f1a8391-1cb6-46fc-bc47-11bcb0fc256f');target.prompts.splice(anchor+1,0,...structuredClone(toolPrompts));target.settings.should_stream=true;}
    ui.reconcilePreset('guide tool fixture');await ui.selectModelAdapter('Gemini');await ui.setGeminiTail('tool-split');await ui.settle();
    ui.shadow.querySelector('.dj-dialog-actions button')?.click();
    ui.state.activeTab='daily';ui.render();
  })()`);
  await typeLength(3500);
  await check('Gemini 工具输出叠加高字数时提示超时与假流式/两次调用',
    `(()=>{const t=ui.shadow.querySelector('[data-length-tip]');return !!t&&t.textContent.includes('工具输出')&&t.textContent.includes('「假流式」前缀')&&t.textContent.includes('工具两次调用')&&${savedLength}==='3500'})()`);
  await typeLength(2400);
  await check('字数回落后软提示实时消失', `!ui.shadow.querySelector('[data-length-tip]')&&${savedLength}==='2400'`);
  await evaluate(`(async()=>{await ui.settle();data=guideToolFixture.data;stored=guideToolFixture.stored;vars=guideToolFixture.vars;ui.reloadScriptConfig();ui.reconcilePreset('guide tool fixture restored');ui.render();})()`);

  // Global settings: enabled characters strictly above 1000.
  await evaluate(`(async()=>{await ui.setGlobalPreference('甲'.repeat(1000));await ui.settle();ui.state.activeTab='custom-settings';ui.render();})()`);
  await check('全局设定启用条目共 1000 字不提示，说明引导归位', `!ui.shadow.querySelector('[data-setting-length-tip]')&&ui.shadow.querySelector('[data-setting-list="global_settings"] .setting-hint').textContent.includes('世界书')&&ui.shadow.querySelector('[data-setting-list="global_settings"] .setting-hint').textContent.includes('编辑模式')`);
  await evaluate(`(()=>{const e=ui.shadow.querySelector('[data-setting-list="global_settings"] [data-action="setting-text"]');e.focus();e.value='甲'.repeat(1001);e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await evaluate('ui.settle()');
  await check('全局设定超过 1000 字实时显示软提示且照常保存',
    `(()=>{const t=ui.shadow.querySelector('[data-setting-length-tip]');return !!t&&t.classList.contains('soft-tip')&&t.textContent.includes('1001')&&vars.managed_values.global_settings[0].text.length===1001&&ui.shadow.activeElement?.dataset.action==='setting-text'})()`);
  await evaluate(`(()=>{const e=ui.shadow.querySelector('[data-setting-list="global_settings"] [data-action="setting-enabled"]');e.click();})()`);
  await evaluate('ui.settle()');
  await check('停用条目不计入全局设定字数', `!ui.shadow.querySelector('[data-setting-length-tip]')`);

  // Editing affordances.
  await evaluate(`ui.state.editorUnlocked=false;ui.state.activeTab='advanced';ui.render()`);
  await check('预设条目页未解锁时提供「开启编辑模式」快捷按钮', `!!ui.shadow.querySelector('[data-action="enable-edit-mode"]')&&!!ui.shadow.querySelector('.edit-mode-switch[title]')`);
  await evaluate(`ui.shadow.querySelector('[data-action="enable-edit-mode"]').click()`);
  await check('快捷按钮直接开启编辑模式', `ui.state.editorUnlocked&&ui.shadow.querySelector('[data-action="edit-mode"]').checked&&!ui.shadow.querySelector('[data-action="enable-edit-mode"]')`);
  await evaluate(`ui.state.activeTab='daily';ui.render()`);
  await check('编辑模式页面提示说明编辑与新增入口', `ui.shadow.querySelector('.section-head p').textContent.includes('「编辑」')&&ui.shadow.querySelector('.section-head p').textContent.includes('新增条目')`);
  await evaluate(`ui.state.activeTab='style';ui.render()`);
  await check('文风板块内联提示无需手写 XML 标签，且基调弹窗拖选到遮罩外不会误关', `ui.shadow.querySelector('[data-placement-block="base-tone"] .nsfw-section-help').textContent.includes('<base_tone>')&&ui.shadow.querySelector('[data-placement-block="main-style"] .nsfw-section-help').textContent.includes('<main_writing_style>')`);
  await evaluate(`ui.shadow.querySelector('[data-action="new-style"][data-group="base-tone"]').click()`);
  const dragBox = await evaluate(`(()=>{const ta=ui.shadow.querySelector('.style-editor textarea'),layer=ui.shadow.querySelector('.editor-layer');ta.value='12345';const tr=ta.getBoundingClientRect(),lr=layer.getBoundingClientRect();return{x1:tr.left+60,y1:tr.top+20,x2:lr.left+4,y2:tr.top+20};})()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragBox.x1, y: dragBox.y1, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragBox.x2, y: dragBox.y2, button: 'left', buttons: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragBox.x2, y: dragBox.y2, button: 'left', buttons: 0, clickCount: 1 });
  await wait(50);
  await check('自定义基调弹窗内拖选文本到遮罩松手不会关闭弹窗', `!!ui.shadow.querySelector('.style-editor')&&ui.shadow.querySelector('.style-editor textarea').value==='12345'`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragBox.x2, y: dragBox.y2, button: 'left', buttons: 1, clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragBox.x2, y: dragBox.y2, button: 'left', buttons: 0, clickCount: 1 });
  await wait(50);
  await check('直接点击遮罩空白处仍正常关闭自定义基调弹窗', `!ui.shadow.querySelector('.style-editor')`);
  await evaluate(`ui.state.editorUnlocked=false;ui.render()`);

  // Layout at desktop and phone widths.
  for (const [width, height] of [[1280, 960], [390, 844], [320, 640]]) {
    await setViewport(width, height);
    await evaluate(`ui.state.activeTab='guide';ui.render();ui.shadow.querySelector('.content').scrollTop=0`);
    await shot(`guide-${flavor.id}-${width}`);
    await evaluate(`for(const d of ui.shadow.querySelectorAll('.guide-page details'))d.open=true`);
    await wait(60);
    const layout = await evaluate(`(()=>{const c=ui.shadow.querySelector('.content'),p=ui.shadow.querySelector('.panel').getBoundingClientRect(),boxes=[...ui.shadow.querySelectorAll('.guide-page,.guide-code-table,.guide-symptom-card,.guide-step,.guide-actions,.welcome-banner')];return{overflow:c.scrollWidth>c.clientWidth+1,outside:p.left<0||p.right>innerWidth+1||p.bottom>innerHeight+1,inner:boxes.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)}})()`);
    assert(!layout.overflow && !layout.outside && !layout.inner.length, `guide ${width}: ${JSON.stringify(layout)}`);
    await evaluate(`ui.shadow.querySelector('details.guide-codes').scrollIntoView({block:'start'})`);
    await shot(`guide-${flavor.id}-${width}-codes`);
    await evaluate(`for(const d of ui.shadow.querySelectorAll('.guide-page details'))d.open=false;ui.state.activeTab='daily';ui.render()`);
    const banner = await evaluate(`(()=>{const b=ui.shadow.querySelector('.welcome-banner'),h=ui.shadow.querySelector('.panel-head');return{present:!!b,overflow:!!b&&b.scrollWidth>b.clientWidth+1,head:h.scrollWidth>h.clientWidth+1,space:ui.shadow.querySelector('.content').clientHeight}})()`);
    assert(banner.present && !banner.overflow && !banner.head && banner.space >= 90, `banner ${width}: ${JSON.stringify(banner)}`);
    const discussion = await evaluate(`(()=>{const b=ui.shadow.querySelector('.panel-title-row .destined-discussion-button');if(!b)return{present:false};const r=b.getBoundingClientRect(),row=ui.shadow.querySelector('.panel-title-row').getBoundingClientRect();return{present:true,height:r.height,inside:r.right<=row.right+1&&r.left>=row.left-1,label:b.querySelector('.destined-discussion-label')?.textContent}})()`);
    if (discussion.present) assert(discussion.height <= 32 && discussion.inside, `discussion ${width}: ${JSON.stringify(discussion)}`);
    await evaluate(`ui.state.activeTab='tools';ui.state.disclosures.delete('noise-controls');ui.state.disclosures.delete('input-escape');ui.render();ui.shadow.querySelector('.content').scrollTop=0`);
    const tools = await evaluate(`(()=>{const c=ui.shadow.querySelector('.content');return{overflow:c.scrollWidth>c.clientWidth+1,folded:!ui.shadow.querySelector('details[data-noise-controls]').open&&!ui.shadow.querySelector('details[data-input-escape-controls]').open}})()`);
    assert(!tools.overflow && tools.folded, `tools ${width}: ${JSON.stringify(tools)}`);
    if (width === 1280) { await wait(120); await evaluate(`ui.shadow.querySelector('.content').scrollTop=0;new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`); await shot(`guide-${flavor.id}-tools-${width}`); }
  }
  results.push(`${flavor.id} 指南、欢迎条与模型与工具折叠态在 1280 / 390 / 320px 零溢出`);
  await setViewport(1280, 960);

  // Dismissal is browser-local only and survives a reload.
  await evaluate(`ui.state.activeTab='daily';ui.render()`);
  await evaluate(`ui.shadow.querySelector('[data-action="dismiss-welcome"]').click()`);
  await check('点击「知道了」关闭欢迎条并只写入浏览器本地存储',
    `!ui.shadow.querySelector('.welcome-banner')&&JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)})).welcomeDismissed===true&&!JSON.stringify(vars).includes('welcomeDismissed')&&!JSON.stringify(data).includes('welcomeDismissed')`);
  await evaluate(`ui.state.activeTab='tools';ui.render();ui.state.activeTab='daily';ui.render()`);
  await check('关闭后切换页面不再出现', `!ui.shadow.querySelector('.welcome-banner')`);
  await cdp('Page.reload');
  await waitReady();
  await check('刷新后欢迎条保持关闭', `!ui.shadow.querySelector('.welcome-banner')&&!!ui.shadow.querySelector('.welcome-banner-slot')`);
  await check('浏览器没有未处理错误', 'window.errors.length===0', 'window.errors');
  assert.notEqual(before, '', 'fixture snapshot');
  fs.writeFileSync(`.ui-review/guide-ux-${flavor.id}-results.json`, JSON.stringify(results, null, 2));
  console.log(`${flavor.id} 使用指南 UX（模拟宿主）：`, JSON.stringify(results, null, 2));
};

async function runFlavor(flavor) {
  let source = base.replace('(async () => {', 'module.exports=(async () => {');
  if (flavor.id === 'general') {
    // The general preset carries a third variable-mode entry and the <|字数要求|> length macro.
    const generalLength = '{{#setvar 字数}}\\n<length_control requirement="<|字数要求|>" count_scope="narrative_and_dialogue">\\n普通叙事与角色对白<|字数要求|>个可见文字字符。\\n</length_control>{{/setvar}}{{trim}}';
    source = source.replace('if (modernLength) {', `preset.prompts.push({id:${JSON.stringify(NO_VARIABLE_ID)},name:'🧩 无变量',content:'{{setvar::变量模式::none}}{{trim}}',enabled:false,role:'system',position:{type:'relative'},extra:{destined_ui:{version:3,block:'variable',group:'variable-mode',label:'无变量'}}});\npreset.prompts.find(p=>p.id==='31f1341f-e48c-415e-b917-207d46ea5e77').content=${JSON.stringify(generalLength)}.replaceAll('\\\\n','\\n');\nif (modernLength) {`);
    const marker = "write:false}).outputFiles[0].text;";
    if (!source.includes(marker)) throw Error('Harness build marker changed');
    source = source.replace(marker, `write:false,define:{__ASSISTANT_FLAVOR__:${JSON.stringify(JSON.stringify(flavor))},__ASSISTANT_FLAVOR_INJECTED__:'"1"'}}).outputFiles[0].text;`);
  }
  source = source.slice(0, source.indexOf('console.log(await evaluate')) + `await (${run.toString()})(cdp,evaluate,${JSON.stringify({ id: flavor.id, elementIdPrefix: flavor.elementIdPrefix })});\n` + source.slice(source.indexOf("await cdp('Browser.close');"));
  source = source.replaceAll('.ui-review/preview.html', `.ui-review/guide-${flavor.id}-preview.html`).replace("path.resolve('.ui-review/chrome-profile')", `path.resolve('.ui-review/chrome-guide-${flavor.id}-profile')`);
  const runner = new Module(__filename, module); runner.filename = __filename; runner.paths = module.paths; runner._compile(source, __filename);
  await runner.exports;
  if (process.exitCode) throw Error(`${flavor.id} guide UX checks failed`);
}

(async () => {
  const { FLAVORS } = await import('../../src/flavor.js');
  const only = process.argv.find(arg => arg.startsWith('--flavor='))?.slice('--flavor='.length);
  for (const flavor of [FLAVORS.prime, FLAVORS.general]) if (!only || only === flavor.id) await runFlavor(flavor);
})().catch(error => { console.error(error); process.exitCode = 1; });
