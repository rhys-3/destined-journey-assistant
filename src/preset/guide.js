import { FLAVOR } from '../flavor.js';
import { PROMPT_VIEWER_ENTRY_IMG, PROMPT_VIEWER_OK_IMG } from './guide-assets.js';

// Anchors that live inside the Gemini-only area. When the current adapter is
// not Gemini that area is folded, so a jump must open it as well.
const GEMINI_AREA_ANCHORS = new Set(['gemini-tail', 'gemini-reasoning', 'input-escape']);

// Jump targets shared by the guide page and the welcome banner. Each target
// names a page, an element marked with data-anchor and the folds to open.
export const GUIDE_TARGETS = Object.freeze({
  models: { tab: 'tools', anchor: 'models' },
  variables: { tab: 'daily', anchor: 'variables' },
  length: { tab: 'daily', anchor: 'length' },
  summary: { tab: 'daily', anchor: 'after-body' },
  noise: { tab: 'tools', anchor: 'noise', disclosure: 'noise-controls' },
  inputEscape: { tab: 'tools', anchor: 'input-escape', disclosure: 'input-escape' },
  geminiTail: { tab: 'tools', anchor: 'gemini-tail' },
  streaming: { tab: 'tools', anchor: 'streaming' },
  globalSettings: { tab: 'custom-settings', anchor: 'preference' },
  settingTransfer: { tab: 'custom-settings', anchor: 'setting-transfer' },
  configurations: { tab: 'settings', anchor: 'configurations' },
  summaryPrompts: { tab: 'summary', summaryTab: 'prompts' },
  summaryBatch: { tab: 'summary', summaryTab: 'settings' },
  entries: { tab: 'advanced' },
});

const GUIDE_TABS = new Set(['daily', 'custom-settings', 'style', 'tools', 'summary', 'settings', 'advanced', 'guide']);

/** Presentation and navigation only; the guide never writes preset or script data. */
export function createGuide(ctx) {
  const esc = value => ctx.escapeHtml(value);

  function jumpButton(label, key, primary = false) {
    const target = GUIDE_TARGETS[key];
    if (!target) return '';
    const attrs = [
      ['tab', target.tab],
      ['anchor', target.anchor ?? ''],
      ['disclosure', target.disclosure ?? ''],
      ['summary-tab', target.summaryTab ?? ''],
    ].filter(([, value]) => value).map(([name, value]) => ` data-${name}="${esc(value)}"`).join('');
    return `<button type="button" class="guide-jump${primary ? ' guide-jump-primary' : ''}" data-action="guide-jump" data-target="${esc(key)}"${attrs}>${esc(label)}</button>`;
  }

  function variableStep() {
    if (FLAVOR.id === 'general') {
      return {
        title: '确认变量处理模式',
        body: '在「日常调整 → 变量处理模式」选择「主接口变量 / 额外接口变量 / 无变量」。这里只切换预设条目，角色卡自带的世界书与 MVU 请按角色卡说明自行设置；没有变量的卡选「无变量」即可。',
      };
    }
    return {
      title: '确认变量处理模式',
      body: '在「日常调整 → 变量处理模式」选择「主 API」或「额外 API」。助手会自动同步当前绑定世界书里的变量条目；选「主 API」时 MVU 设为「随 AI 输出」，选「额外 API」时 MVU 设为「额外模型解析」，两边保持一致。',
    };
  }

  function flavorNote() {
    if (FLAVOR.id === 'general') {
      return '织梦 Reverie 适用于任意角色卡：变量、世界书与状态栏都以角色卡自己的说明为准，助手只调整预设条目，不会改动角色卡的世界书。';
    }
    return '命定·黄昏 Prime 配合命定之诗角色卡使用：骰子、战斗与角色面板等规则来自角色卡世界书，助手负责预设条目与变量条目的同步；面板或变量不更新时，先核对变量处理模式与 MVU 设置是否一致。';
  }

  function renderSteps() {
    const steps = [
      {
        title: '选对模型适配',
        body: '在「模型与工具」确认当前使用的模型（Gemini / Claude / DeepSeek / 自定义）。切换后对应的头部、思维链与尾部会一起换好。',
        actions: jumpButton('前往模型选择', 'models', true),
      },
      { ...variableStep(), actions: jumpButton('前往变量处理模式', 'variables', true) },
      {
        title: '微调偏好即可开玩',
        body: '按喜好调整正文字数（建议 1500～3000 字）、叙事人称、难度与主文风。防护类开关平时保持默认，遇到问题再看下方「遇到问题怎么调」。',
        actions: jumpButton('前往正文字数', 'length', true),
      },
    ];
    return `<section class="guide-section" data-guide-section="start"><h4 class="guide-section-title">新手 3 步快速开始</h4><ol class="guide-steps">${steps.map((step, index) => `<li class="guide-step"><span class="guide-step-index" aria-hidden="true">${index + 1}</span><div class="guide-step-body"><strong>${esc(step.title)}</strong><p>${esc(step.body)}</p><div class="guide-actions">${step.actions}</div></div></li>`).join('')}</ol><p class="guide-flavor-note" data-guide-flavor="${esc(FLAVOR.id)}">${esc(flavorNote())}</p></section>`;
  }

  function renderPromptStructureCard() {
    return `<article class="guide-structure-card" data-guide-structure>
      <strong class="guide-symptom-title">先排查：破限失效、输出格式错乱或效果达不到？（提示词查看器应为 3/3 条消息）</strong>
      <p>本预设依靠自带的「消息后处理」脚本，将发送内容整理为 <strong>3 条消息</strong>（通常为 <code>system → user → system</code>；使用预填充尾部时第 3 条为 <code>assistant</code>）。如果装了其他会改动提示词、正则或消息格式的插件／脚本，或者关闭了预设自带的「消息后处理」，这个结构会被破坏，进而导致破限失效、输出格式错误或各种设定效果达不到。</p>
      <p><strong>排查方法</strong>：点击酒馆左下角魔术棒菜单 → 打开「提示词查看器」，核对顶部是否为 <strong>3/3 条消息</strong>。若条数不对或结构被打散，请逐一关闭其他影响预设格式的插件、脚本或酒馆自带后处理，自行排查冲突。</p>
      <div class="guide-gallery">
        <figure class="guide-figure">
          <button type="button" class="guide-figure-btn" data-action="guide-zoom" data-image="entry" aria-label="放大查看提示词查看器入口截图">
            <img src="${PROMPT_VIEWER_ENTRY_IMG}" alt="在酒馆魔术棒菜单中打开提示词查看器" loading="lazy">
          </button>
          <figcaption>1. 魔术棒菜单打开「提示词查看器」（点击图片可放大）</figcaption>
        </figure>
        <figure class="guide-figure">
          <button type="button" class="guide-figure-btn" data-action="guide-zoom" data-image="ok" aria-label="放大查看正常的 3/3 条消息结构截图">
            <img src="${PROMPT_VIEWER_OK_IMG}" alt="提示词查看器中正常的 3/3 条消息结构（system / user / system）" loading="lazy">
          </button>
          <figcaption>2. 正常应恰好显示 3/3 条消息（头 / 正文 / 尾）</figcaption>
        </figure>
      </div>
    </article>`;
  }

  function openGuideImage(kind) {
    const items = {
      entry: { src: PROMPT_VIEWER_ENTRY_IMG, caption: '在酒馆左下角魔术棒菜单中打开「提示词查看器」' },
      ok: { src: PROMPT_VIEWER_OK_IMG, caption: '正常应恰好显示 3/3 条消息（通常为 system → user → system）' },
    };
    const item = items[kind];
    const root = ctx.shadow?.querySelector('.destined-root');
    if (!item || !root) return;
    root.querySelector('.guide-lightbox')?.remove();
    const doc = root.ownerDocument;
    const box = doc.createElement('div');
    box.className = 'guide-lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', item.caption);
    box.innerHTML = `<div class="guide-lightbox-card"><div class="guide-lightbox-head"><span>${esc(item.caption)}</span><button type="button" class="icon-button compact-close" aria-label="关闭预览">×</button></div><div class="guide-lightbox-body"><img src="${item.src}" alt="${esc(item.caption)}"></div></div>`;
    let downOnBackdrop = false;
    const close = () => { box.remove(); };
    box.addEventListener('pointerdown', e => { downOnBackdrop = e.target === box; });
    box.addEventListener('mousedown', e => { downOnBackdrop = e.target === box; });
    box.addEventListener('click', e => {
      if (e.target.closest('.compact-close')) return close();
      const allowed = e.detail === 0 || downOnBackdrop;
      downOnBackdrop = false;
      if (e.target === box && allowed) close();
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    root.append(box);
    box.querySelector('.compact-close')?.focus({ preventScroll: true });
  }

  function renderSymptoms() {
    const cards = [
      {
        id: 'routing',
        title: '回复变短、变笨、忽略设定，或报 131072',
        cause: '请求特征被渠道标记，或被路由到了小模型。',
        fix: '开启「输入噪声」，先用「固定」模式；没有改善再试「每次随机」或调整段数。',
        actions: jumpButton('前往输入噪声', 'noise', true),
      },
      {
        id: 'output-cut',
        title: '回复写到一半中断，或报 200 PROHIBITED_CONTENT',
        cause: '输出外审拦截了已经生成的内容。',
        fix: 'Gemini 尾部改用「工具一次调用」或「工具两次调用」，并保持「低推理强度」开启。用反代时优先选无前缀或「假流式」前缀保活，不要同时选反代的「抗截断」前缀。',
        actions: jumpButton('前往 Gemini 尾部', 'geminiTail', true),
      },
      {
        id: 'input-block',
        title: '还没开始写就被拒，或报 400 拒绝当前输入',
        cause: '输入外审拦截了这次发送的内容。',
        fix: '开启「Gemini 输入防护」，支持函数调用的渠道优先试「伪造调用」（保留原文、几乎不增消耗）；若报 400 或渠道不支持函数调用，再按轻度 → 重度 → 图片逐级尝试。',
        actions: jumpButton('前往输入防护', 'inputEscape', true),
      },
      {
        id: 'timeout',
        title: '卡住很久后报 524 / 499 / Socket hang up',
        cause: '等待完整回复的时间太长，连接没有数据被断开。',
        fix: '确认「流式输出」已开启；反代换成「假流式」前缀保活；正文字数不要定得太高（超过 3000 字更容易超时），或改用「工具两次调用」。',
        actions: jumpButton('检查正文字数', 'length', true) + jumpButton('前往 Gemini 尾部', 'geminiTail') + jumpButton('流式输出', 'streaming'),
      },
      {
        id: 'proxy-conflict',
        title: '开了工具输出后反复报 502 / 499',
        cause: '常见于和反代「抗截断」前缀冲突：两边都在套工具调用。',
        fix: '反代改用无前缀或「假流式」前缀；或者把 Gemini 尾部切回「非预填充」。',
        actions: jumpButton('前往 Gemini 尾部', 'geminiTail', true),
      },
      {
        id: 'prefill',
        title: '报 400 Requests ending with a model turn are not supported',
        cause: '当前接口不支持以预填充结尾的请求。',
        fix: '正文改用「非预填充」或工具输出；后台总结同理，在「总结设置 → 提示词」里改掉预填充。',
        actions: jumpButton('前往 Gemini 尾部', 'geminiTail', true) + jumpButton('前往总结提示词', 'summaryPrompts'),
      },
    ];
    return `<section class="guide-section" data-guide-section="symptoms"><h4 class="guide-section-title">遇到问题怎么调？</h4><p class="guide-section-help">破限或格式异常先查下方 3/3 消息结构；其他常见报错按症状对号入座，点按钮直达对应设置并自动展开。</p>${renderPromptStructureCard()}<div class="guide-symptoms">${cards.map(card => `<article class="guide-symptom-card" data-guide-symptom="${card.id}"><strong class="guide-symptom-title">${esc(card.title)}</strong><dl><dt>可能原因</dt><dd>${esc(card.cause)}</dd><dt>怎么调</dt><dd>${esc(card.fix)}</dd></dl><div class="guide-actions">${card.actions}</div></article>`).join('')}</div></section>`;
  }

  function fold(id, title, body, actions = '') {
    const key = `guide-${id}`;
    return `<details class="settings-fold guide-fold" data-disclosure="${key}" ${ctx.state.disclosures.has(key) ? 'open' : ''}><summary><span><strong>${esc(title)}</strong></span><span class="fold-chevron" aria-hidden="true">⌄</span></summary><div class="fold-body guide-fold-body">${body.map(text => `<p>${esc(text)}</p>`).join('')}${actions ? `<div class="guide-actions">${actions}</div>` : ''}</div></details>`;
  }

  function renderTips() {
    return `<section class="guide-section" data-guide-section="tips"><h4 class="guide-section-title">实用功能与常见误区</h4>${[
      fold('summary', '回复摘要和后台总结有什么区别？', [
        '「回复摘要」是模型在每条正文末尾顺手写的 60～150 字事件摘要，用来压缩较早的上下文；「后台总结」是助手另外调用模型，把多楼剧情归档进总结世界书。',
        '两者互相独立，可以同时开、互相补充：开了回复摘要时，总结设置的批次方案选「已开启摘要 · 推荐 50 / 10」；没开时选「未开启摘要 · 推荐 20 / 5」。',
        '如果你不用助手自带的后台总结，而是改用外部总结插件，保持后台总结关闭即可，并按外部插件的需求决定是否关闭「日常调整」里的「回复摘要」。',
      ], jumpButton('前往回复摘要', 'summary') + jumpButton('前往批次方案', 'summaryBatch')),
      fold('length', '正文字数为什么不是越多越好？', [
        '字数定得太高，模型容易注水、拖沓，等待时间也会明显变长；叠加工具输出时更容易超时。',
        '一般 1500～3000 字就够用。超过 3000 字时，字数卡片下方会给出温和提醒，但不会阻止保存。',
      ], jumpButton('前往正文字数', 'length')),
      fold('global', '全局设定和专项条目怎么选？', [
        '「全局设定」每轮都会发送，适合放少量需要一直生效的硬性规则，建议保持精简。',
        '长篇世界设定更适合放进世界书；文风、专项描写规则可以开启顶部「编辑模式」，到对应板块点「＋ 新增条目」单独建条目。',
      ], jumpButton('前往全局设定', 'globalSettings')),
      fold('discussion', '讨论模式怎么用？', [
        '面板标题旁的「讨论」按钮和酒馆魔术棒菜单里的「讨论」都能开关讨论模式。开启后可以在场外和模型聊剧情、提建议。',
        '讨论内容不会触发 MVU 变量更新，也不会进入后台总结；聊完再点一次即可回到剧情。',
      ]),
      fold('editor', '编辑模式与预设条目', [
        '打开标题栏的「编辑模式」后，可以在各板块直接新增、修改、删除条目，也能改条目简介；点条目右侧「编辑」修改正文。',
        '「预设条目」按酒馆发送顺序列出全部条目，支持多关键词搜索；开启编辑模式后可以拖动手柄调整顺序。',
      ], jumpButton('打开预设条目', 'entries')),
      fold('configurations', '配置管理与换版迁移', [
        '「设置 → 配置管理」可以保存多套配置随时切换，切换前会自动留一个恢复点。',
        '更换新版预设时，在「自定义设定」顶部导出全局设定和用户附加设定，换到新预设后再导入；也可以直接选择旧版预设 JSON 自动提取。',
      ], jumpButton('前往配置管理', 'configurations') + jumpButton('前往导入导出', 'settingTransfer')),
    ].join('')}</section>`;
  }

  function renderCodes() {
    const rows = [
      ['200 PROHIBITED_CONTENT', '输出外审截断', 'Gemini 尾部改用工具输出，保持低推理强度'],
      ['400 拒绝输入', '输入外审拦截', '开启 Gemini 输入防护（优先试伪造调用，不行再切轻度／重度／图片转义）'],
      ['400 预填充不支持', '接口不支持以预填充结尾', '切回非预填充或工具输出'],
      ['400 Budget 0', '推理预算被误设为 0（该模型仅支持思考模式）', '检查酒馆推理强度，并清空连接配置附加参数中的 thinking_budget: 0'],
      ['131072 / 回复变短', '疑似被标记或路由到小模型', '开启输入噪声'],
      ['499 / 524 / Socket hang up', '等待太久被断开', '开流式、反代用「假流式」前缀、降低字数或改用工具两次调用'],
      ['502', '常与反代「抗截断」前缀冲突或被广告拦截插件挡住', '反代改用无前缀或「假流式」前缀；检查浏览器广告拦截白名单'],
      ['401 / 403', '密钥无效、节点地区受限或账号需验证', '检查 API Key、代理节点与账号状态，与预设无关'],
      ['404', '聊天补全来源、接口地址或模型名不对', '核对连接配置（通常为自定义兼容 OpenAI）及模型名'],
      ['429', '当日次数或 Token 额度用完，或共享节点限流', '稍后再试、核对额度或切换节点，与预设无关'],
      ['503', '上游高负载、断连或同渠道反代页面/脚本重复开启', '稍后重试、只保留单个反代页面与脚本，与预设无关'],
    ];
    const open = ctx.state.disclosures.has('guide-codes');
    return `<details class="settings-fold guide-fold guide-codes" data-disclosure="guide-codes" ${open ? 'open' : ''}><summary><span><strong>常见报错码速查</strong><small>401 / 403 / 404 / 429 / 503 多与渠道、账号或网络有关，不必反复改预设开关</small></span><span class="fold-chevron" aria-hidden="true">⌄</span></summary><div class="fold-body"><div class="guide-code-table" role="table" aria-label="常见报错码速查"><div class="guide-code-row guide-code-head" role="row"><span role="columnheader">报错</span><span role="columnheader">通常意味着</span><span role="columnheader">先这样处理</span></div>${rows.map(([code, meaning, action]) => `<div class="guide-code-row" role="row"><span role="cell"><code>${esc(code)}</code></span><span role="cell">${esc(meaning)}</span><span role="cell">${esc(action)}</span></div>`).join('')}</div></div></details>`;
  }

  function renderGuidePage() {
    return `${ctx.renderSectionHeader('使用指南', '第一次用先看 3 步上手；遇到报错按症状找对应设置。')}<div class="guide-page" data-guide-page="${esc(FLAVOR.id)}">${renderSteps()}${renderSymptoms()}${renderTips()}${renderCodes()}</div>`;
  }

  function renderWelcomeBanner() {
    if (ctx.state.activeTab === 'guide' || ctx.isWelcomeDismissed()) return '';
    return `<div class="welcome-banner" role="note"><span class="welcome-text">第一次用？查看 3 步快速上手与常见排障</span><span class="welcome-actions"><button type="button" class="welcome-button welcome-primary" data-action="tab" data-tab="guide">使用指南</button><button type="button" class="welcome-button" data-action="dismiss-welcome">知道了</button></span></div>`;
  }

  function syncWelcomeBanner() {
    const slot = ctx.shadow?.querySelector('.welcome-banner-slot');
    if (!slot) return;
    const html = renderWelcomeBanner();
    if (slot.innerHTML !== html) slot.innerHTML = html;
  }

  function dismissWelcomeBanner() {
    ctx.dismissWelcome();
    syncWelcomeBanner();
  }

  function findTarget(content, anchor, disclosures) {
    const candidates = [...content.querySelectorAll('[data-anchor]')].filter(item => item.tagName !== 'BUTTON');
    if (anchor) {
      const match = candidates.find(item => item.dataset.anchor === anchor);
      if (match) return match;
    }
    for (const id of disclosures) {
      const match = [...content.querySelectorAll('[data-disclosure]')].find(item => item.dataset.disclosure === id);
      if (match) return match;
    }
    return null;
  }

  function highlight(element) {
    if (!element?.isConnected) return;
    const view = window.parent;
    const reduced = view.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    element.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.focus({ preventScroll: true });
    element.classList.remove('jump-highlight');
    void element.offsetWidth;
    element.classList.add('jump-highlight');
    clearTimeout(element._jumpHighlightTimer);
    element._jumpHighlightTimer = setTimeout(() => element.classList.remove('jump-highlight'), 1800);
  }

  function guideJump({ tab, anchor = '', disclosure = '', summaryTab = '' } = {}) {
    if (!GUIDE_TABS.has(tab) && !ctx.authorLayout().pages.some(page => page.id === tab && !page.hidden)) return;
    const disclosures = String(disclosure).split(/\s+/u).filter(Boolean);
    // Only a non-Gemini adapter folds the Gemini area; leave that fold's state alone otherwise.
    if (ctx.detectModelAdapter() !== 'Gemini' && (GEMINI_AREA_ANCHORS.has(anchor) || disclosures.includes('input-escape'))) disclosures.push('gemini-protection');
    for (const id of disclosures) ctx.state.disclosures.add(id);
    ctx.state.activeTab = tab;
    ctx.renderActiveContent(false);
    const content = ctx.shadow?.querySelector('.content');
    if (!content) return;
    // Opening after rendering also covers folds the previous page reported closed.
    for (const id of disclosures) {
      for (const item of content.querySelectorAll('details[data-disclosure]')) if (item.dataset.disclosure === id && !item.open) item.open = true;
    }
    if (tab === 'summary' && summaryTab) {
      content.querySelector(`.summary-slot .sa-tab-item[data-tab="${summaryTab}"]`)?.click();
    }
    const target = tab === 'summary' ? null : findTarget(content, anchor, disclosures.filter(id => id !== 'gemini-protection'));
    if (!target) return;
    // Render restores the scroll position over the next two frames; scroll after that.
    const frame = window.parent.requestAnimationFrame.bind(window.parent);
    frame(() => frame(() => highlight(target)));
  }

  return { renderGuidePage, renderWelcomeBanner, syncWelcomeBanner, dismissWelcomeBanner, guideJump, openGuideImage };
}
