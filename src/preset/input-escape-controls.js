import { INPUT_ESCAPE_MODES, INPUT_ESCAPE_LABELS, INPUT_ESCAPE_SECTIONS, FAKE_TOOL_ESCAPE_MODE } from './input-escape.js';

const MODE_DESCRIPTIONS = Object.freeze({
  [FAKE_TOOL_ESCAPE_MODE]: '将所选板块原文封装进一轮模拟档案读取工具调用发送，保留 100% 原始中文与玩家附图、几乎不增输入 token；需渠道支持函数调用，搭配「非预填充」或「工具一次／两次调用」尾部，并建议保持上方「低推理强度」开启。若报 400 或与反代「抗截断」冲突，可切回右侧三档转义。',
  light: '在所选板块的相邻汉字间插入可见断竖线（¦）打散词组，并附去符输出提醒，避免与人名、地名间隔号（·）混淆，保留 XML 标签、英文变量与数字；额外 token 较少。',
  heavy: '将所选板块内的汉字转为 XML 十六进制码点（&#xXXXX;），不留中文明文并保留 XML 标签、英文变量与数字；无需看图接口，但会明显增加输入 token。',
  image: '将所选叙事板块渲染为高清分页图片发送，未勾选板块保持明文（若勾选深度 0～2 则自动改用断竖线以防看错数值）；需所选接口支持看图。',
});

const SECTION_META = Object.freeze({
  history: {
    label: '历史记录与用户输入',
    hint: '上下文对话历史与本轮用户输入',
  },
  world: {
    label: '角色卡与基础世界书',
    hint: '角色设定、用户人设与角色定义前／后世界书',
  },
  writing: {
    label: '文风与 NSFW 板块',
    hint: '基调、主文风与 NSFW 露骨描写规则',
  },
  memory: {
    label: '总结记忆（深度 >900）',
    hint: '深度 900 以上世界书，如普通总结与大总结',
  },
  reference: {
    label: '参考规则（深度 3～900）',
    hint: '深度 3～900 世界书，多为系统、战斗与面板规则',
  },
  runtime: {
    label: '变量与即时规则（深度 0～2）',
    hint: '深度 0～2 世界书，多为 MVU 变量状态与更新规则（图片模式改用断竖线）',
  },
});

/** Presentation only; state persistence and fetch transformation live in input-escape.js. */
export function createInputEscapeControls(ctx) {
  function renderGeminiReasoningControl() {
    const value = ctx.readGeminiReasoningControl();
    const disabled = !value.supported || ctx.state.workspaceBusy ? 'disabled' : '';
    return `<article class="card input-escape-controls" data-gemini-reasoning-controls data-anchor="gemini-reasoning" aria-label="Gemini 推理强度">
      <div class="card-title">
        <div>
          <h4>Gemini 随请求发送低推理强度（low）</h4>
          <p>仅在 Gemini 适配时生效，默认开启。随剧情与讨论请求附带 <code>reasoning_effort: low</code>，压制 Gemini 原生思考，减少对齐拒答和思考过久导致的超时；关闭后改为跟随酒馆当前设置（后台总结可在「总结 → 提示词」中单独设置）。若报 <code>Budget 0</code> 一类思考预算错误，请检查连接配置里的附加参数，而不是这个开关。</p>
        </div>
        <label class="switch" title="${value.enabled ? '关闭' : '开启'}">
          <input type="checkbox" role="switch" aria-label="Gemini 随请求发送低推理强度" data-action="gemini-low-reasoning" ${value.enabled ? 'checked' : ''} ${disabled}>
          <span></span>
        </label>
      </div>
      ${value.supported ? '' : '<p class="warning">仅在 Gemini 适配时生效；请先切换到 Gemini 适配。</p>'}
      <p class="field-error" data-gemini-reasoning-error role="status">${ctx.escapeHtml(value.error)}</p>
    </article>`;
  }

  function renderInputEscapeControls() {
    const value = ctx.readInputEscapeControl();
    const isFakeTool = value.mode === FAKE_TOOL_ESCAPE_MODE;
    const disabled = !value.supported || ctx.state.workspaceBusy ? 'disabled' : '';
    const capDisabled = !value.supported || ctx.state.workspaceBusy || value.mode !== 'image' ? 'disabled' : '';
    const modeHelp = MODE_DESCRIPTIONS[value.mode] ?? '';
    const selectedCount = INPUT_ESCAPE_SECTIONS.filter(key => value.sections?.[key]).length;
    const status = !value.supported
      ? '仅 Gemini 适配生效'
      : value.enabled
        ? `已开启 · ${INPUT_ESCAPE_LABELS[value.mode] ?? value.mode} · ${selectedCount}/${INPUT_ESCAPE_SECTIONS.length} 板块`
        : '已关闭 · 遇到 PROHIBITED_CONTENT 或拒绝输入时临时开启';
    const foldOpen = ctx.state.disclosures.has('input-escape');
    const foldTitle = 'Gemini 输入防护（伪造调用／输入转义）';
    const cardTitle = 'Gemini 输入防护';
    const cardIntro = '仅在 Gemini 适配时生效，平时不用开；遇到 <code>PROHIBITED_CONTENT</code> 报错、还没开始写就被拒绝或固定道歉这类输入拦截时开启。支持函数调用的渠道优先试「伪造调用」（保留原始明文、几乎不增输入消耗，无需再做字符转义）；若渠道不支持函数调用、报 400 或与反代「抗截断」冲突，再按轻度 → 重度 → 图片逐级尝试。剧情与讨论模式均生效，不改动本地聊天记录（后台总结可在「总结 → 提示词」中单独开启轻度／重度转义）。';
    const scopeLabel = isFakeTool ? '封装范围' : '转义范围';
    const scopeHint = isFakeTool
      ? '默认全选以减少漏拦；若明确只有某几个板块触发拦截，可取消其余勾选留在普通消息中'
      : '默认全选以减少漏转义；若明确只有某几个板块触发外审，可取消其余勾选保留明文';
    const reasoningEnabled = ctx.readGeminiReasoningControl?.().enabled !== false;
    const currentTail = ctx.getGeminiTail?.();
    const fakeToolTips = [];
    if (isFakeTool && value.supported && !reasoningEnabled) {
      fakeToolTips.push('<p class="soft-tip" data-fake-tool-tip="low-reasoning">提示：当前已关闭「低推理强度」，部分 Gemini 模型（如 4n）使用伪造调用时原生思考可能明显变长，建议保持上方「低推理强度」开启。</p>');
    }
    if (isFakeTool && value.supported && currentTail === 'prefill') {
      fakeToolTips.push('<p class="soft-tip" data-fake-tool-tip="prefill">提示：多数反代与新模型不支持「预填充」结尾，使用「伪造调用」时建议搭配「非预填充」或「工具一次／两次调用」尾部。</p>');
    }
    return `<details class="settings-fold input-escape-fold" data-input-escape-controls data-disclosure="input-escape" data-anchor="input-escape" ${foldOpen ? 'open' : ''}>
      <summary><span><strong>${foldTitle}</strong><small data-input-escape-summary>${ctx.escapeHtml(status)}</small></span><span class="fold-chevron" aria-hidden="true">⌄</span></summary>
      <div class="fold-body"><article class="card input-escape-controls" aria-label="${cardTitle}">
      <div class="card-title">
        <div>
          <h4>${cardTitle}</h4>
          <p>${cardIntro}</p>
        </div>
        <label class="switch" title="${value.enabled ? '关闭' : '开启'}">
          <input type="checkbox" role="switch" aria-label="${cardTitle}" data-action="input-escape-enabled" ${value.enabled ? 'checked' : ''} ${disabled}>
          <span></span>
        </label>
      </div>
      ${value.supported ? '' : '<p class="warning">仅在 Gemini 适配时生效；请先切换到 Gemini 适配。</p>'}
      <div class="input-escape-mode-controls">
        <div class="segmented" aria-label="防护方式">
          ${INPUT_ESCAPE_MODES.map(mode => `<button type="button" data-action="input-escape-mode" data-value="${mode}" class="${value.mode === mode ? 'selected' : ''}" aria-pressed="${value.mode === mode}" ${disabled}>${INPUT_ESCAPE_LABELS[mode]}</button>`).join('')}
        </div>
        <span class="input-escape-mode-help">${ctx.escapeHtml(modeHelp)}</span>
      </div>
      ${fakeToolTips.join('')}
      <div class="input-escape-sections" role="group" aria-label="${scopeLabel}">
        <div class="input-escape-sections-head">
          <span>${scopeLabel}</span>
          <small>${scopeHint}</small>
        </div>
        <div class="input-escape-section-grid">
          ${INPUT_ESCAPE_SECTIONS.map(key => {
            const meta = SECTION_META[key];
            const checked = value.sections?.[key] === true;
            const lastSelected = checked && selectedCount <= 1;
            const boxDisabled = disabled || lastSelected ? 'disabled' : '';
            const title = lastSelected ? '至少保留一个板块；无需防护请关闭上方开关' : meta.hint;
            return `<label class="input-escape-section-item" title="${ctx.escapeHtml(title)}">
              <input type="checkbox" data-action="input-escape-section" data-section="${key}" aria-label="${ctx.escapeHtml(meta.label)}" ${checked ? 'checked' : ''} ${boxDisabled}>
              <span><strong>${ctx.escapeHtml(meta.label)}</strong><small>${ctx.escapeHtml(meta.hint)}</small></span>
            </label>`;
          }).join('')}
        </div>
      </div>
      <div class="input-escape-option-row">
        <label class="input-escape-checkbox">
          <input type="checkbox" data-action="input-escape-max-three" aria-label="图片最多三张" ${value.maxThreeImages ? 'checked' : ''} ${capDisabled}>
          <span>限制图片最多 3 张</span>
        </label>
        <span class="input-escape-mode-help">${value.mode === 'image' ? '适配最多支持 3 张图的渠道；默认关闭，开启后自动调整排版压缩至 3 张以内。' : '切换到「图片转义」后可启用此项。'}</span>
      </div>
      <p class="field-error" data-input-escape-error role="status">${ctx.escapeHtml(value.error)}</p>
    </article></div>
    </details>`;
  }

  return { renderGeminiReasoningControl, renderInputEscapeControls };
}
