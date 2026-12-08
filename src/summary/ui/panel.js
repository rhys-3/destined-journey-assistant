import { escapeHtml } from '../utils.js';
import { renderTagEditor } from './tagEditor.js';
import { getActiveWorldbookName, isChatWorldbookBound } from '../worldbook.js';
import { renderVisibilityPanel } from './visibilityView.js';
import {
  CHOICE_GROUP_LABELS,
  SUMMARY_TAIL_MODES,
  SUMMARY_TAIL_LABELS,
  SUMMARY_INPUT_ESCAPE_MODES,
  SUMMARY_INPUT_ESCAPE_LABELS,
  SUMMARY_NATIVE_THINKING_LABELS,
} from '../archiveDefaults.js';

export const TAIL_MODE_HELP = Object.freeze({
  'no-prefill': '常规发给模型，兼容绝大多数官方接口与反代；平时优先选这项。',
  prefill: '在消息末尾预先填好一段 AI 开头，强约束输出标签格式；部分反代或模型不支持预填充时请换回「非预填充」。',
  tool: '把总结结果包装为一次函数工具调用返回，再自动还原为正文，可减少截断或格式跑偏；无需开启酒馆的函数调用，需开启「流式生成总结」（切换时若未开启会自动打开）。',
});

export const NATIVE_THINKING_HELP = Object.freeze({
  unlocked: '让模型按自身默认方式思考后再写总结，适合大多数模型与常规场景。',
  locked: '在提示词中用 "Ready" 迅速结束隐藏思考，并随请求附带 reasoning_effort: low（低推理强度），把检查过程留给可见的 <archive_plan> 规划单，适合容易在隐藏思考里卡住或触发审查的 Gemini 模型。',
});

export const INPUT_ESCAPE_HELP = Object.freeze({
  off: '保持剧情材料原文发送，不增加额外 token 消耗。',
  light: '在剧情与设定材料的相邻汉字间插入断竖线（¦）打散词组，并附带纯文本去符提醒；保留 XML 标签、英文和数字，额外 token 较少。',
  heavy: '将剧情与设定材料中的汉字转为 XML 十六进制码点（&#xXXXX;），不留中文明文但保留 XML 标签、英文和数字；绕过能力更强，但会明显增加输入 token。',
});

export function formatSummaryModeSummary(settings = {}) {
  const tail = SUMMARY_TAIL_LABELS[settings.tailMode] ?? SUMMARY_TAIL_LABELS['no-prefill'];
  const native = settings.lockNativeThinking ? SUMMARY_NATIVE_THINKING_LABELS.locked : SUMMARY_NATIVE_THINKING_LABELS.unlocked;
  const escape = settings.inputEscapeMode && settings.inputEscapeMode !== 'off'
    ? (SUMMARY_INPUT_ESCAPE_LABELS[settings.inputEscapeMode] ?? '关闭')
    : '输入转义关闭';
  return `${tail} · ${native} · ${escape}`;
}

const renderSummaryModes = (settings) => {
  const tailMode = SUMMARY_TAIL_MODES.includes(settings.tailMode) ? settings.tailMode : 'no-prefill';
  const nativeKey = settings.lockNativeThinking ? 'locked' : 'unlocked';
  const escapeMode = SUMMARY_INPUT_ESCAPE_MODES.includes(settings.inputEscapeMode) ? settings.inputEscapeMode : 'off';
  return `<section class="sa-mode-section" data-summary-modes aria-label="总结发送模式与防拦截">
    <article class="sa-mode-card">
      <div class="sa-mode-head">
        <h4>发送方式</h4>
        <p class="sa-hint">决定总结提示词怎么收尾，以及用什么方式让模型交卷；同时作用于普通总结与大总结。</p>
      </div>
      <div class="sa-segmented" role="group" aria-label="总结发送方式">
        ${SUMMARY_TAIL_MODES.map(mode => `<button type="button" data-summary-tail-mode="${mode}" class="${tailMode === mode ? 'selected' : ''}" aria-pressed="${tailMode === mode}">${escapeHtml(SUMMARY_TAIL_LABELS[mode])}</button>`).join('')}
      </div>
      <p class="sa-mode-help" data-summary-tail-help>${escapeHtml(TAIL_MODE_HELP[tailMode])}</p>
    </article>
    <article class="sa-mode-card">
      <div class="sa-mode-head">
        <h4>原生思维链</h4>
        <p class="sa-hint">控制是否压制模型自带的隐藏思考过程（主要面向 Gemini 等带原生思考的模型）；同时作用于普通总结与大总结。</p>
      </div>
      <div class="sa-segmented" role="group" aria-label="总结原生思维链">
        ${[['unlocked', SUMMARY_NATIVE_THINKING_LABELS.unlocked], ['locked', SUMMARY_NATIVE_THINKING_LABELS.locked]].map(([key, label]) => `<button type="button" data-summary-native-thinking="${key}" class="${nativeKey === key ? 'selected' : ''}" aria-pressed="${nativeKey === key}">${escapeHtml(label)}</button>`).join('')}
      </div>
      <p class="sa-mode-help" data-summary-native-help>${escapeHtml(NATIVE_THINKING_HELP[nativeKey])}</p>
    </article>
    <article class="sa-mode-card">
      <div class="sa-mode-head">
        <h4>输入转义</h4>
        <p class="sa-hint">仅在发送总结请求时对剧情材料做编码，不改动本地聊天记录与世界书；平时不用开，遇到 PROHIBITED_CONTENT 报错或固定拒答时再按需开启。</p>
      </div>
      <div class="sa-segmented" role="group" aria-label="总结输入转义">
        ${SUMMARY_INPUT_ESCAPE_MODES.map(mode => `<button type="button" data-summary-input-escape="${mode}" class="${escapeMode === mode ? 'selected' : ''}" aria-pressed="${escapeMode === mode}">${escapeHtml(SUMMARY_INPUT_ESCAPE_LABELS[mode])}</button>`).join('')}
      </div>
      <p class="sa-mode-help" data-summary-escape-help>${escapeHtml(INPUT_ESCAPE_HELP[escapeMode])}</p>
    </article>
  </section>`;
};
/**
 * ui/panel.js
 * 设置面板 UI、HTML 构建、事件绑定
 * 依赖: config.js, utils.js, storage.js, summary.js, worldbook.js,
 *       ui/styles.js, ui/renderer.js, errorHandler.js
 */



// ---- 辅助渲染函数 ----

export function editablePromptBlock(block) {
  if(block.content!==undefined)return {...block,type:'prompt'};
  const content=block.type==='builtin_group'?['world_before','persona','character','personality','scenario','world_after','examples'].map(name=>'{{summary.'+name+'}}').join('\n\n'):block.type==='old_summary'?'<prior_memory>\n{{summary.history}}\n</prior_memory>':(block.leadText??'')+'\n<'+(block.xmlTag||'source_material')+'>\n{{summary.material}}\n</'+(block.xmlTag||'source_material')+'>';
  return {...block,type:'prompt',role:block.role||'user',content};
}
const renderBlock = raw => {
  const block=editablePromptBlock(raw),id=escapeHtml(block.id);
  const group = CHOICE_GROUP_LABELS[block.choiceGroup];
  const badge = group ? '<span class="sa-choice-badge">'+escapeHtml(group)+'</span>' : '';
  return '<div class="sa-block sa-prompt-entry '+(block.enabled?'':'sa-block-disabled')+'" data-block-id="'+id+'" data-block="'+escapeHtml(JSON.stringify(block))+'" draggable="true"><div class="sa-block-header"><span class="sa-block-drag" title="拖动排序；也可用 Alt 加方向键" role="button" tabindex="0" aria-label="拖动 '+escapeHtml(block.name)+'">⠿</span><button type="button" class="sa-block-name" data-block-edit="'+id+'">'+escapeHtml(block.name)+badge+'</button><span class="sa-role-badge">'+escapeHtml(block.role||'system')+'</span><label class="sa-block-enable" title="启用 '+escapeHtml(block.name)+'"><input type="checkbox" role="switch" aria-label="启用 '+escapeHtml(block.name)+'" data-block-enable="'+id+'" '+(block.enabled?'checked':'')+'></label></div></div>';
};

const renderBlocks = (blocks, containerId = "sa-blocks-container") => {
  const resetAction =
    containerId === "sa-mega-blocks-container"
      ? "data-action-reset-mega-blocks"
      : "data-action-reset-blocks";
  const addAction =
    containerId === "sa-mega-blocks-container"
      ? "data-action-add-mega-block"
      : "data-action-add-block";
  return (
    blocks.map((b, i) => renderBlock(b, i, blocks.length)).join("") +
    `<div class="sa-add-block-row">
      <button class="sa-add-block-btn" ${addAction}>＋ 添加自定义提示词板块</button>
      <button class="sa-btn sa-btn-sm sa-btn-danger" ${resetAction}>重置提示词</button>
    </div>`
  );
};

// ---- 面板 HTML 构建 ----

const buildPanelHtml = (settings) => `
<div class="sa-panel">
  <div class="sa-workspace-heading"><div><h3>剧情档案</h3><p class="sa-hint">整理剧情、管理记忆与生成规则；若使用外部总结插件，保持自动总结关闭并按插件要求决定是否关闭「回复摘要」。</p></div><label class="sa-enable"><input type="checkbox" id="sa-enabled" ${settings.enabled ? 'checked' : ''}>自动总结</label></div>
  <div class="sa-generation-actions"><button class="sa-btn sa-btn-primary" id="sa-start-summary">立即总结</button><button class="sa-btn" id="sa-start-custom-summary">指定楼层总结</button><span class="sa-hint">自动开关只控制后续自动任务。</span></div>
  <p class="sa-hint sa-binding-hint" data-binding-hint></p>
  <p id="sa-busy-reason" class="sa-task-reason" hidden></p>
  <div class="sa-tabs">
    <button class="sa-tab-item active" data-tab="status">记录与任务</button>
    <button class="sa-tab-item" data-tab="discussion">讨论记录</button>
    <button class="sa-tab-item" data-tab="settings">生成设置</button>
    <button class="sa-tab-item" data-tab="prompts">提示词</button>
    <button class="sa-tab-item" data-tab="worldbook">世界书</button>
  </div>
  <div class="sa-body">
    <div class="sa-tab-pane active" data-pane="status">
      <div class="sa-task-widget" data-task-widget hidden></div>
      ${renderVisibilityPanel(settings)}
      <div class="sa-status-bar"><div id="sa-status-info" class="sa-status">加载中...</div></div>
      <div class="sa-section">
        <div class="sa-section-header">
          <span>普通总结</span>
          <button class="sa-btn sa-btn-sm sa-btn-primary" id="sa-start-mega-summary" style="margin-left:auto">开始大总结</button>
        </div>
        <div class="sa-section-body">
          <div id="sa-entry-list" class="sa-entry-list"><div class="sa-empty">加载中...</div></div>
        </div>
      </div>
      <div class="sa-section" style="margin-top:16px">
        <div class="sa-section-header"><span>大总结</span></div>
        <div class="sa-section-body">
          <div id="sa-mega-entry-list" class="sa-entry-list"><div class="sa-empty">加载中...</div></div>
        </div>
      </div>
    </div>
    <div class="sa-tab-pane" data-pane="discussion">
      <div class="sa-section-header"><span>讨论记录</span><button type="button" class="sa-btn sa-btn-sm" data-discussion-refresh>刷新</button></div>
      <div data-discussion-records><div class="sa-empty">加载讨论记录…</div></div>
    </div>
    <div class="sa-tab-pane" data-pane="settings">
      <div class="sa-settings-layout">
        <div class="sa-settings-nav">
          <button class="sa-settings-nav-item active" data-sub-nav="core">自动与批次</button>
          <button class="sa-settings-nav-item" data-sub-nav="api">连接与模型</button>
          <button class="sa-settings-nav-item" data-sub-nav="tags">读取正文</button>
        </div>
        <div class="sa-settings-content">
          <div class="sa-settings-pane active" data-sub-pane="core">
            <h4 class="sa-group-title">普通总结</h4>
            <label class="sa-field">批次方案（触发 / 保留）<select class="sa-select" id="sa-batch-preset"><option value="with-summary" ${settings.batchPreset==='with-summary'?'selected':''}>已开启摘要 · 推荐 50 / 10</option><option value="without-summary" ${settings.batchPreset==='without-summary'?'selected':''}>未开启摘要 · 推荐 20 / 5</option><option value="custom" ${settings.batchPreset==='custom'?'selected':''}>自定义</option></select></label>
            <p class="sa-hint">请按自己的摘要使用情况选择。这里不会读取或修改摘要开关；修改前两项会切换为自定义。</p>
            <div class="sa-row sa-row-pair">
              <div class="sa-pair-item"><span class="sa-label">未总结消息达到多少楼时启动</span><input class="sa-input" id="sa-trigger-count" type="number" min="1" max="999" value="${settings.triggerFloorCount}"></div>
              <div class="sa-pair-item"><span class="sa-label">至少保留最近多少楼</span><input class="sa-input" id="sa-keep-count" type="number" min="1" max="999" value="${settings.keepFloorCount}"></div>
            </div>
            <p class="sa-hint">在 AI 回复结束后检查；为保留完整对话，可能多留一楼。</p>
            <div class="sa-batch-preview" data-batch-preview role="status" aria-live="polite"><p class="sa-preview-line">正在读取当前聊天…</p></div>
            <details class="sa-disclosure sa-batch-settings" data-batch-settings>
              <summary><span data-batch-settings-summary>分批设置 · 当前每批目标 ${settings.batchFloorCount} 楼</span><span class="sa-disclosure-arrow" aria-hidden="true">⌄</span></summary>
              <div class="sa-disclosure-content">
                <div class="sa-row sa-row-pair"><div class="sa-pair-item"><span class="sa-label">每批目标楼层数</span><input class="sa-input" id="sa-batch-count" type="number" min="1" max="999" value="${settings.batchFloorCount}"></div></div>
                <p class="sa-hint">适用于自动总结与立即总结；按完整 AI 回复收尾，实际楼层数会在目标附近浮动。</p>
                <p class="sa-hint">指定楼层总结一次生成，不受这里的每批目标限制。</p>
                <div class="sa-row"><label class="sa-enable"><input type="checkbox" id="sa-parallel-batches" ${settings.parallelBatches?'checked':''}>并发生成批次</label><label class="sa-concurrency-field">并发数<input class="sa-input" id="sa-batch-concurrency" type="number" min="1" max="8" value="${settings.batchConcurrency}" ${settings.parallelBatches?'':'disabled'}></label></div>
                <p class="sa-hint" data-batch-history-hint ${settings.parallelBatches?'':'hidden'}>同一组并发批次使用生成前已有的总结，不包含彼此刚生成的结果。需要逐批参考前一批结果时，请关闭并发。</p>
              </div>
            </details>
            <h4 class="sa-group-title">大总结</h4>
            <label class="sa-enable"><input type="checkbox" id="sa-auto-mega" ${settings.autoMegaSummary?'checked':''}>自动合并连续普通总结</label>
            <div class="sa-row sa-row-pair"><div class="sa-pair-item"><span class="sa-label">普通总结累计（条）</span><input class="sa-input" id="sa-mega-trigger" type="number" min="3" max="999" value="${settings.megaTriggerCount}"></div><div class="sa-pair-item"><span class="sa-label">合并最早连续（条）</span><input class="sa-input" id="sa-mega-batch" type="number" min="2" max="998" value="${settings.megaBatchCount}"></div></div>
            <p class="sa-hint">两项均可修改。默认累计 15 条时合并最早 10 条，保留最近 5 条普通总结。</p>
            <h4 class="sa-group-title">记忆与保存</h4>
            <div class="sa-checkbox-grid">
              <label><input type="checkbox" id="sa-include-old-summary" ${settings.includeOldSummary ? "checked" : ""}> 发送已有总结</label>
              <input type="checkbox" id="sa-auto-confirm" hidden ${settings.autoTriggerConfirm ? "checked" : ""}>
            </div>
            <h4 class="sa-group-title">材料前缀</h4>
            <div class="sa-row" style="margin-top:12px"><span class="sa-label">用户前缀</span><input class="sa-input" id="sa-user-prefix" type="text" placeholder="{{user}}" value="${escapeHtml(settings.userPrefix || "{{user}}")}"></div>
            <div class="sa-row"><span class="sa-label">AI前缀</span><input class="sa-input" id="sa-assistant-prefix" type="text" placeholder="AI" value="${escapeHtml(settings.assistantPrefix ?? 'AI')}"></div>
            <div class="sa-hint">前缀用于标注发给总结模型的楼层材料。用户默认 {{user}}，AI 默认 AI；可按自定义总结预设修改，支持 {{user}}、{{char}} 名称宏。</div>
          </div>
          <div class="sa-settings-pane" data-sub-pane="api">
            <div class="sa-row"><span class="sa-label">API 模式</span>
              <div class="sa-radio-group">
                <label><input type="radio" name="sa-api-mode" value="tavern" ${settings.apiMode === "tavern" ? "checked" : ""}> 酒馆主API</label>
                <label><input type="radio" name="sa-api-mode" value="custom" ${settings.apiMode === "custom" ? "checked" : ""}> 自定义API</label>
              </div>
            </div>
            <div id="sa-custom-api-fields" style="${settings.apiMode === "custom" ? "" : "display:none"}">
              <div class="sa-row"><span class="sa-label">API 地址</span><input class="sa-input" id="sa-api-url" type="text" placeholder="https://api.example.com/v1" value="${escapeHtml(settings.customApiUrl)}"></div>
              <div class="sa-row"><span class="sa-label">API 密钥</span><input class="sa-input" id="sa-api-key" type="password" placeholder="sk-..." value="${escapeHtml(settings.customApiKey)}"></div>
              <div class="sa-row"><span class="sa-label">模型</span><select class="sa-select" id="sa-api-model" style="flex:1">${settings.customApiModel ? `<option value="${escapeHtml(settings.customApiModel)}" selected>${escapeHtml(settings.customApiModel)}</option>` : '<option value="">请先获取模型列表</option>'}</select><button class="sa-btn sa-btn-sm" id="sa-fetch-models">获取列表</button></div>
              <div class="sa-row"><span class="sa-label">手动填写模型</span><input class="sa-input" id="sa-api-model-manual" value="${escapeHtml(settings.customApiModel)}" placeholder="模型名称"></div>
            </div>
            <div class="sa-hint">跟随当前连接，或为总结单独指定数值。两种连接模式均有效，修改将在下次任务生效。</div>
            <div class="sa-row sa-row-pair" style="margin-top:12px">
              <div class="sa-pair-item"><span class="sa-label">温度</span><select class="sa-select" id="sa-temperature-mode"><option value="follow" ${settings.temperature==='same_as_preset'?'selected':''}>跟随连接</option><option value="override" ${settings.temperature!=='same_as_preset'?'selected':''}>指定数值</option></select><input class="sa-input" id="sa-temperature" type="number" min="0" step="0.1" aria-label="总结温度" value="${settings.temperature==='same_as_preset'?1:settings.temperature}" ${settings.temperature==='same_as_preset'?'disabled':''}></div>
              <div class="sa-pair-item"><span class="sa-label">最大 Tokens</span><select class="sa-select" id="sa-max-tokens-mode"><option value="follow" ${settings.maxTokens==='same_as_preset'?'selected':''}>跟随连接</option><option value="override" ${settings.maxTokens!=='same_as_preset'?'selected':''}>指定数值</option></select><input class="sa-input" id="sa-max-tokens" type="number" min="1" aria-label="总结最大 Tokens" value="${settings.maxTokens==='same_as_preset'?32000:settings.maxTokens}" ${settings.maxTokens==='same_as_preset'?'disabled':''}></div>
            </div>
            <div class="sa-row"><label class="sa-enable"><input type="checkbox" id="sa-stream-generation" aria-describedby="sa-stream-generation-hint" ${settings.streamGeneration?'checked':''}>流式生成总结</label></div>
            <p class="sa-hint" id="sa-stream-generation-hint">接口不支持流式时可关闭；选择「一次工具调用」时需保持开启。</p>
            <div class="sa-mode-shortcut">
              <span class="sa-hint">当前发送模式：<strong data-api-mode-summary>${escapeHtml(formatSummaryModeSummary(settings))}</strong></span>
              <button type="button" class="sa-btn sa-btn-sm" data-jump-summary-modes>调整发送模式</button>
            </div>
          </div>
           <div class="sa-settings-pane" data-sub-pane="tags">
            ${renderTagEditor('includeTags','提取标签',settings.includeTags)}
            <div class="sa-hint">按出现顺序优先读取这些标签内的 AI 正文。没有匹配时，改从整楼读取。用户输入保留全文。</div>
            ${renderTagEditor('excludeTags','排除标签',settings.excludeTags)}
            <div class="sa-hint">从正文中移除这些标签及其内容。默认排除思考、变量更新和独立摘要，保留折叠标题。</div>
            <div class="sa-row" style="margin-top:12px">
              <label><input type="checkbox" id="sa-exclude-html-comments" ${settings.excludeHtmlComments !== false ? "checked" : ""}> 隐藏HTML注释 (&lt;!-- ... --&gt;)</label>
            </div>
            <div class="sa-hint">隐藏消息中被 &lt;!-- 和 --&gt; 包裹的内容。</div>
          </div>
        </div>
      </div>
    </div>
    <div class="sa-tab-pane" data-pane="worldbook">
      <section class="sa-section" data-material-selection>
        <div class="sa-section-header">总结世界书资料</div>
        <div class="sa-section-body">
          <div class="sa-material-actions">
            <div class="sa-btn-group" role="group" aria-label="世界书资料来源">
              <button type="button" class="sa-btn selected" data-material-mode="auto" aria-pressed="true">自动</button>
              <button type="button" class="sa-btn" data-material-mode="manual" aria-pressed="false">手选</button>
            </div>
            <button type="button" class="sa-btn" data-material-preview>前往请求预览</button>
          </div>
          <p class="sa-hint">自动使用酒馆扫描出的前后置资料。手选只使用勾选条目，选择按聊天保存。</p>
          <p class="sa-hint" data-material-notice role="status" hidden></p>
          <div data-material-manual hidden>
            <p class="sa-hint">勾选的条目每批都会用到。预览和生成都会展开其中的宏与模板。</p>
            <div class="sa-material-actions sa-material-filter">
              <input class="sa-input" type="search" placeholder="搜索世界书或条目" aria-label="搜索世界书或条目" data-material-search>
              <button type="button" class="sa-btn" data-material-refresh>刷新资料</button>
            </div>
            <p class="sa-hint" data-material-count aria-live="polite"></p>
            <div class="sa-material-catalog" data-material-catalog></div>
          </div>
        </div>
      </section>
      <section class="sa-section"><div class="sa-section-header">本聊天的总结世界书</div><div class="sa-section-body">
        <div class="sa-bound-book" id="sa-wb-bind-status">${isChatWorldbookBound() ? `已绑定：${escapeHtml(getActiveWorldbookName())}` : '尚未绑定'}</div>
        <p class="sa-hint">首次总结时，如未绑定世界书，会自动创建并绑定本聊天的独立总结书。也可手动选择酒馆已有的世界书；主动解绑后会暂停自动建书。</p>
        <div class="sa-btn-group"><button class="sa-btn" id="sa-view-worldbook">查看记忆</button><button class="sa-btn" id="sa-unbind-worldbook">解绑</button><button class="sa-btn sa-btn-danger" id="sa-delete-worldbook">删除总结书</button></div>
      </div></section>
      <section class="sa-section"><div class="sa-section-header">选择绑定其他世界书</div><div class="sa-section-body">
        <label class="sa-field">酒馆全部世界书<select class="sa-select" id="sa-wb-select"><option value="">加载中…</option></select></label>
        <button class="sa-btn sa-btn-sm" id="sa-refresh-worldbooks">刷新列表</button>
        <label class="sa-field">或新建世界书<input class="sa-input" id="sa-new-wb-name" type="text" placeholder="输入新名称；不选已有书且留空则自动命名"></label>
        <div class="sa-btn-group"><button class="sa-btn sa-btn-primary" id="sa-bind-worldbook">绑定世界书</button><button class="sa-btn" id="sa-switch-worldbook">迁移</button></div>
        <p class="sa-hint">“绑定”更换后续保存位置；“迁移”同时搬移当前总结记录。已有书的其他条目会保留。</p>
      </div></section>
    </div>
    <div class="sa-tab-pane" data-pane="prompts">
      <p class="sa-next-task-note">提示词及连接修改在下次任务生效。只保存 &lt;summary_result&gt; 内的最终正文。</p>
      ${renderSummaryModes(settings)}
      <p class="sa-hint sa-mode-sync-note">切换上方模式会自动同步普通总结与大总结的对应头尾条目；高级用户仍可在下方条目列表单独编辑、开关与排序。</p>
      <nav class="sa-prompt-nav" aria-label="提示词分类"><button class="active" data-prompt-page="normal">普通总结</button><button data-prompt-page="mega">大总结</button></nav>
      <div class="sa-prompt-page active" data-prompt-pane="normal">
        <div class="sa-prompt-toolbar"><span class="sa-hint">按顺序发送；点击条目编辑正文与角色。</span><button class="sa-btn" data-prompt-preview="normal">查看实际请求</button><button class="sa-btn" data-prompt-last="normal">上次发送</button></div>
        <div class="sa-section-header"><span>普通总结提示词</span></div>
        <div class="sa-section-body">
            <div id="sa-blocks-container" class="sa-blocks-container">${renderBlocks(settings.promptBlocks || [], "sa-blocks-container")}</div>
        </div>
      </div>
      <div class="sa-prompt-page" data-prompt-pane="mega">
        <div class="sa-prompt-toolbar"><span class="sa-hint">整合连续普通总结；可单独编辑与排序。</span><button class="sa-btn" data-prompt-preview="mega">查看实际请求</button><button class="sa-btn" data-prompt-last="mega">上次发送</button></div>
        <div class="sa-section-header"><span>大总结提示词</span></div>
        <div class="sa-section-body">
            <div id="sa-mega-blocks-container" class="sa-blocks-container">${renderBlocks(settings.megaPromptBlocks || [], "sa-mega-blocks-container")}</div>
        </div>
      </div>
      <div class="sa-prompt-library"><span class="sa-hint">右侧开关，拖动排序，点击条目弹窗编辑。</span><div class="sa-btn-group"><button class="sa-btn" data-edit-macros>自定义变量</button><button class="sa-btn" data-prompts-export>导出提示词</button><button class="sa-btn" data-prompts-import>导入提示词</button><input type="file" accept=".json,application/json" data-prompts-file hidden></div></div>
    </div>
  </div>
  <div class="sa-footer">
    <div class="sa-footer-left"><button class="sa-btn sa-btn-danger" id="sa-reset">重置总结参数</button></div>
    <span class="sa-hint">修改自动保存，结果显示在助手左下角。</span>
  </div>
</div>
`;

export { renderBlock, renderBlocks, buildPanelHtml };
