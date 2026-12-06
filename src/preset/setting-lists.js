import { FLAVOR } from '../flavor.js';
import {
  SETTING_LISTS,
  validateSettingItems,
  legacySettingItems,
  settingTextError,
  readSettingTemplate,
  serializeCustomSettingsBackup,
  parseCustomSettingsImport,
  mergeSettingItems,
  formatCustomSettingsImportSummary,
} from './setting-items.js';

export function createSettingLists(ctx) {
  const drafts = new Map();
  const undo = new Map();
  let importUndo = null;
  let contextKey = '';
  let composing = false;
  let contextEpoch = 0;
  const currentKey = () => {
    const context = ctx.getContext();
    return JSON.stringify([getLoadedPresetName(), context?.characterId, context?.groupId, context?.chatId]);
  };

  function clearSettingDrafts() {
    drafts.clear();
    undo.clear();
    importUndo = null;
    composing = false;
    contextEpoch += 1;
    contextKey = currentKey();
  }

  function syncSettingContext() {
    const key = currentKey();
    if (contextKey && contextKey !== key) {
      // Uncommitted list changes belong to the previous editing context.
      for (const name of drafts.keys()) {
        if (Object.hasOwn(ctx.savedScriptConfig.managed_values, name)) ctx.state.config.managed_values[name] = ctx.clone(ctx.savedScriptConfig.managed_values[name]);
        else delete ctx.state.config.managed_values[name];
      }
      clearSettingDrafts();
    }
    contextKey = key;
    return key;
  }

  function getSettingItems(key) {
    syncSettingContext();
    const draft = drafts.get(key);
    if (draft) return ctx.clone(draft.items);
    return ctx.sanitizeManagedValues(ctx.state.config.managed_values, ctx.state.preset)[key] ?? [];
  }

  function hasSettingDraftErrors() {
    syncSettingContext();
    return [...drafts.values()].some(draft => draft.error || draft.composing);
  }

  function isSettingComposing() {
    syncSettingContext();
    return composing;
  }

  function setSettingItems(key, items, debounce = true) {
    const origin = syncSettingContext();
    const epoch = contextEpoch;
    const definition = SETTING_LISTS[key];
    if (!definition) return Promise.reject(new Error('未知的设定列表。'));
    const template = readSettingTemplate(ctx.state.preset, key);
    if (!template.ok || !template.managed) return Promise.reject(new Error(template.error || '设定列表尚未完成迁移，请稍候或重新打开助手。'));
    if (ctx.state.config.configuration_error) return Promise.reject(new Error(ctx.state.config.configuration_error));
    const next = validateSettingItems(items);
    const error = next.map(item => settingTextError(item.text, key)).find(Boolean) ?? '';
    const draft = { items: next, error, composing: false };
    drafts.set(key, draft);
    if (error) return Promise.reject(new Error(error));
    const task = ctx.enqueueScriptConfigSave(definition.label, `setting-list:${key}`, () => !ctx.destroyed && currentKey() === origin && contextEpoch === epoch, config => {
      config.managed_values[key] = ctx.clone(next);
    });
    if (!debounce) ctx.debounceTimers.get(`config:setting-list:${key}`)?.flush();
    return task.then(result => {
      if (!result?.superseded && currentKey() === origin && drafts.get(key) === draft) drafts.delete(key);
      return result;
    }).catch(error => {
      if (currentKey() === origin && drafts.get(key) === draft) {
        draft.error = `保存失败：${error.message}`;
        updateListError(key, draft.error);
      }
      throw error;
    });
  }

  function updateListError(key, message) {
    const error = [...(ctx.shadow?.querySelectorAll('[data-setting-error]') ?? [])].find(node => node.dataset.settingError === key);
    if (error) error.textContent = message;
  }

  function resizeSettingInput(input) {
    input.style.height = 'auto';
    input.style.height = `${Math.max(66, input.scrollHeight)}px`;
  }

  function resizeSettingInputs() {
    for (const input of ctx.shadow?.querySelectorAll('[data-action="setting-text"]') ?? []) resizeSettingInput(input);
  }

  function renderSettingList(key) {
    const definition = SETTING_LISTS[key];
    const template = readSettingTemplate(ctx.state.preset, key);
    const available = template.ok && template.managed && !ctx.state.config.configuration_error;
    const items = getSettingItems(key);
    const escape = ctx.escapeHtml;
    const action = (name, label, id = '', disabled = false) => `<button type="button" class="text-button" data-action="setting-${name}" data-key="${key}" data-id="${escape(id)}" ${disabled || !available ? 'disabled' : ''}>${label}</button>`;
    const rows = items.map((item, index) => `<div class="setting-row${item.enabled ? '' : ' setting-row-muted'}" data-setting-id="${escape(item.id)}">
      <textarea rows="2" aria-label="${definition.label}第${index + 1}条" data-action="setting-text" data-key="${key}" data-id="${escape(item.id)}" placeholder="写下一两句话…" ${available ? '' : 'disabled'}>${escape(item.text)}</textarea>
      <div class="setting-row-actions"><label class="setting-enabled"><input type="checkbox" aria-label="启用${definition.label}第${index + 1}条" data-action="setting-enabled" data-key="${key}" data-id="${escape(item.id)}" ${item.enabled ? 'checked' : ''} ${available ? '' : 'disabled'}>启用</label>
      ${action('up', '上移', item.id, index === 0)}${action('down', '下移', item.id, index === items.length - 1)}${action('delete', '删除', item.id)}</div></div>`).join('');
    const message = drafts.get(key)?.error || (available ? '' : template.error || ctx.state.config.configuration_error || '设定列表尚未完成迁移。');
    const hint = key === 'global_settings' ? '适合放少量需要全程持续生效的硬性规则，可覆盖其它世界设定与角色设定。长篇世界设定建议放进世界书；文风、专项描写规则建议开启顶部「编辑模式」，到对应板块新建条目。' : '补充对用户角色的描述要求。';
    return `<div class="setting-list" data-setting-list="${key}"><p class="setting-hint">${hint}</p>${rows || '<p class="setting-empty">暂无设定，点击下方添加。</p>'}${key === 'global_settings' ? settingLengthTip(items) : ''}<div class="setting-list-actions">${action('add', '＋ 添加')}${undo.has(key) ? action('undo', '撤销删除') : ''}${key === 'user_additional_settings' ? action('reset', '恢复默认') : ''}</div><div class="field-error" data-setting-error="${key}" role="status">${escape(message)}</div></div>`;
  }

  // Long global settings are allowed; the tip only suggests moving bulk text elsewhere.
  const SETTING_LENGTH_TIP_THRESHOLD = 1000;

  function enabledSettingLength(items) {
    return items.filter(item => item.enabled).reduce((total, item) => total + String(item.text ?? '').length, 0);
  }

  function settingLengthTip(items) {
    const total = enabledSettingLength(items);
    if (!(total > SETTING_LENGTH_TIP_THRESHOLD)) return '';
    return `<p class="soft-tip" data-setting-length-tip role="note">已启用的全局设定共约 ${total} 字，每轮都会发送。长篇世界设定建议移到世界书，文风或专项规则可用「编辑模式」在对应板块单独建条目，让模型更专注。</p>`;
  }

  function updateSettingLengthTip(key, items) {
    if (key !== 'global_settings') return;
    const list = [...(ctx.shadow?.querySelectorAll('[data-setting-list]') ?? [])].find(node => node.dataset.settingList === key);
    if (!list) return;
    const html = settingLengthTip(items);
    const existing = list.querySelector('[data-setting-length-tip]');
    if (existing) {
      if (html) existing.outerHTML = html;
      else existing.remove();
    } else if (html) list.querySelector('.setting-list-actions')?.insertAdjacentHTML('beforebegin', html);
  }

  function renderList(key, focusId = '') {
    const current = [...(ctx.shadow?.querySelectorAll('[data-setting-list]') ?? [])].find(node => node.dataset.settingList === key);
    if (!current) return;
    const content = ctx.shadow.querySelector('.content');
    const scroll = content?.scrollTop;
    current.outerHTML = renderSettingList(key);
    resizeSettingInputs();
    if (content && scroll !== undefined) content.scrollTop = scroll;
    if (focusId) [...ctx.shadow.querySelectorAll('[data-action="setting-text"]')].find(node => node.dataset.key === key && node.dataset.id === focusId)?.focus({ preventScroll: true });
  }

  function isTransferAvailable() {
    if (ctx.state.config.configuration_error) return false;
    return Object.keys(SETTING_LISTS).every(key => {
      const template = readSettingTemplate(ctx.state.preset, key);
      return template.ok && template.managed;
    });
  }

  function renderCustomSettingsTransferCard() {
    const available = isTransferAvailable();
    const disabled = available && !ctx.state.workspaceBusy ? '' : 'disabled';
    const globalCount = getSettingItems('global_settings').filter(item => item.text.trim()).length;
    const additionalCount = getSettingItems('user_additional_settings').filter(item => item.text.trim()).length;
    const escape = ctx.escapeHtml;
    const undoBtn = importUndo
      ? `<button type="button" class="text-button" data-action="setting-import-undo" ${disabled}>撤销上次导入</button>`
      : '';
    return `<article class="card setting-transfer-card" data-setting-transfer>
      <div class="card-title">
        <div>
          <h4>导入与导出自定义设定</h4>
          <p>更换新版预设时，先在旧预设点击「导出」，切到新预设再点击「导入」，即可带走全部全局设定与用户附加设定（保留逐条开关与顺序）。也支持直接选择旧版预设 JSON 文件自动提取。</p>
        </div>
      </div>
      <div class="setting-transfer-actions">
        <button type="button" class="secondary-button" data-action="setting-export" ${disabled}>导出自定义设定</button>
        <button type="button" class="secondary-button" data-action="setting-import" ${disabled}>导入自定义设定</button>
        ${undoBtn}
        <span class="setting-transfer-meta">当前：全局 ${globalCount} 条 · 用户附加 ${additionalCount} 条</span>
        <input type="file" accept=".json,application/json" data-action="setting-import-file" aria-label="选择自定义设定或旧预设文件" hidden>
      </div>
      <div class="field-error" data-setting-transfer-error role="status">${escape('')}</div>
    </article>`;
  }

  function updateTransferMeta() {
    const meta = ctx.shadow?.querySelector('[data-setting-transfer] .setting-transfer-meta');
    if (!meta) return;
    const globalCount = getSettingItems('global_settings').filter(item => item.text.trim()).length;
    const additionalCount = getSettingItems('user_additional_settings').filter(item => item.text.trim()).length;
    meta.textContent = `当前：全局 ${globalCount} 条 · 用户附加 ${additionalCount} 条`;
  }

  function updateTransferCard() {
    const current = ctx.shadow?.querySelector('[data-setting-transfer]');
    if (!current) return;
    current.outerHTML = renderCustomSettingsTransferCard();
  }

  function updateTransferError(message) {
    const node = ctx.shadow?.querySelector('[data-setting-transfer-error]');
    if (node) node.textContent = message || '';
  }

  function commitBothSettingLists(nextGlobal, nextAdditional, label) {
    const origin = syncSettingContext();
    const epoch = contextEpoch;
    if (!isTransferAvailable()) return Promise.reject(new Error('当前预设的自定义设定条目未就绪，请先检查预设结构。'));
    const validGlobal = validateSettingItems(nextGlobal, 'global_settings');
    const validAdditional = validateSettingItems(nextAdditional, 'user_additional_settings');
    for (const key of Object.keys(SETTING_LISTS)) {
      ctx.debounceTimers.get(`config:setting-list:${key}`)?.flush();
      drafts.delete(key);
      undo.delete(key);
    }
    const task = ctx.enqueueScriptConfigSave(label, null, () => !ctx.destroyed && currentKey() === origin && contextEpoch === epoch, config => {
      config.managed_values.global_settings = ctx.clone(validGlobal);
      config.managed_values.user_additional_settings = ctx.clone(validAdditional);
    });
    renderList('global_settings');
    renderList('user_additional_settings');
    updateTransferCard();
    return task.then(result => {
      if (currentKey() === origin) {
        renderList('global_settings');
        renderList('user_additional_settings');
        updateTransferCard();
      }
      return result;
    });
  }

  function exportCustomSettings() {
    updateTransferError('');
    try {
      const backup = serializeCustomSettingsBackup(getSettingItems('global_settings'), getSettingItems('user_additional_settings'));
      if (!backup.global_settings.length && !backup.user_additional_settings.length) {
        const message = '当前没有可导出的自定义设定内容。';
        updateTransferError(message);
        if (typeof toastr !== 'undefined') toastr.info(message, ctx.BUTTON_NAME);
        return null;
      }
      const doc = ctx.shadow?.ownerDocument ?? document;
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = doc.createElement('a');
      link.href = url;
      link.download = `${FLAVOR.exportLabel}-自定义设定.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const summary = `已导出自定义设定（全局 ${backup.global_settings.length} 条、用户附加 ${backup.user_additional_settings.length} 条）`;
      ctx.setSaveStatus('saved', summary);
      if (typeof toastr !== 'undefined') toastr.success(summary, ctx.BUTTON_NAME);
      return backup;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateTransferError(message);
      ctx.showErrorToast(error);
      return null;
    }
  }

  async function importCustomSettingsData(raw) {
    updateTransferError('');
    if (!isTransferAvailable()) {
      const error = new Error('当前预设的自定义设定条目未就绪，无法导入。');
      updateTransferError(error.message);
      throw error;
    }
    const parsed = parseCustomSettingsImport(raw, () => ctx.createPromptId());
    if (!parsed.global_settings.length && !parsed.user_additional_settings.length) {
      const message = '所选文件中没有可导入的自定义设定条目。';
      updateTransferError(message);
      if (typeof toastr !== 'undefined') toastr.info(message, ctx.BUTTON_NAME);
      return null;
    }
    const mode = await ctx.dialogs.form({
      title: '导入自定义设定',
      message: formatCustomSettingsImportSummary(parsed),
      choices: [
        ['覆盖当前', 'replace'],
        ['追加合并', 'merge'],
        ['取消', null],
      ],
      cancelValue: null,
    });
    if (!mode) return null;
    const prevGlobal = getSettingItems('global_settings');
    const prevAdditional = getSettingItems('user_additional_settings');
    let nextGlobal;
    let nextAdditional;
    let toastMessage;
    if (mode === 'merge') {
      const mergedGlobal = mergeSettingItems(prevGlobal, parsed.global_settings, () => ctx.createPromptId());
      const mergedAdditional = mergeSettingItems(prevAdditional, parsed.user_additional_settings, () => ctx.createPromptId());
      nextGlobal = mergedGlobal.items;
      nextAdditional = mergedAdditional.items;
      toastMessage = `已追加合并自定义设定：新增全局 ${mergedGlobal.added} 条、用户附加 ${mergedAdditional.added} 条`;
    } else {
      nextGlobal = parsed.global_settings;
      nextAdditional = parsed.user_additional_settings;
      toastMessage = `已覆盖导入自定义设定：全局 ${nextGlobal.length} 条、用户附加 ${nextAdditional.length} 条`;
    }
    importUndo = { global_settings: ctx.clone(prevGlobal), user_additional_settings: ctx.clone(prevAdditional) };
    try {
      await commitBothSettingLists(nextGlobal, nextAdditional, '导入自定义设定');
      ctx.setSaveStatus('saved', toastMessage);
      if (typeof toastr !== 'undefined') toastr.success(toastMessage, ctx.BUTTON_NAME);
      return { mode, global_settings: nextGlobal, user_additional_settings: nextAdditional };
    } catch (error) {
      importUndo = null;
      updateTransferCard();
      updateTransferError(error instanceof Error ? error.message : String(error));
      ctx.showErrorToast(error);
      throw error;
    }
  }

  async function importCustomSettingsFile(file) {
    if (!file) return null;
    updateTransferError('');
    try {
      const text = await file.text();
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error('文件不是有效的 JSON 格式，请重新选择。');
      }
      return await importCustomSettingsData(raw);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateTransferError(message);
      ctx.showErrorToast(error);
      return null;
    }
  }

  async function undoCustomSettingsImport() {
    if (!importUndo) return;
    const snapshot = importUndo;
    importUndo = null;
    try {
      await commitBothSettingLists(snapshot.global_settings, snapshot.user_additional_settings, '撤销自定义设定导入');
      const message = '已恢复导入前的自定义设定';
      ctx.setSaveStatus('saved', message);
      if (typeof toastr !== 'undefined') toastr.info(message, ctx.BUTTON_NAME);
    } catch (error) {
      importUndo = snapshot;
      updateTransferCard();
      ctx.showErrorToast(error);
    }
  }

  function handleSettingAction(action, target) {
    if (action === 'setting-export') return exportCustomSettings();
    if (action === 'setting-import') {
      const input = ctx.shadow?.querySelector('[data-action="setting-import-file"]');
      if (input) { input.value = ''; input.click(); }
      return;
    }
    if (action === 'setting-import-undo') return undoCustomSettingsImport();
    const key = target.dataset.key;
    const items = getSettingItems(key);
    const index = items.findIndex(item => item.id === target.dataset.id);
    let focusId = '';
    if (action === 'setting-add') {
      focusId = ctx.createPromptId();
      items.push({ id: focusId, text: '', enabled: true });
    } else if (action === 'setting-reset') {
      undo.delete(key);
      items.splice(0, items.length, ...legacySettingItems(ctx.USER_ADDITIONAL_DEFAULT, 'additional-default'));
    } else if (action === 'setting-undo') {
      const removed = undo.get(key);
      if (!removed) return;
      items.splice(Math.min(removed.index, items.length), 0, removed.item);
      focusId = removed.item.id;
      undo.delete(key);
    } else if (index >= 0) {
      if (action === 'setting-delete') {
        undo.set(key, { index, item: items[index] });
        items.splice(index, 1);
        focusId = items[Math.min(index, items.length - 1)]?.id;
      } else if (action === 'setting-enabled') items[index].enabled = target.checked;
      else if (action === 'setting-up' || action === 'setting-down') {
        const next = index + (action === 'setting-up' ? -1 : 1);
        if (next < 0 || next >= items.length) return;
        [items[index], items[next]] = [items[next], items[index]];
        focusId = items[next].id;
      } else return;
    } else return;
    const task = setSettingItems(key, items, false);
    renderList(key, focusId);
    updateTransferCard();
    return task.catch(ctx.showErrorToast);
  }

  function handleSettingInput(target, isComposing = false) {
    const key = target.dataset.key;
    const items = getSettingItems(key);
    const item = items.find(item => item.id === target.dataset.id);
    if (!item) return;
    item.text = target.value;
    resizeSettingInput(target);
    updateSettingLengthTip(key, items);
    if (isComposing) {
      drafts.set(key, { items, error: '', composing: true });
      return;
    }
    const error = settingTextError(item.text, key);
    updateListError(key, error);
    updateTransferMeta();
    return setSettingItems(key, items).catch(failure => {
      if (!error) ctx.showErrorToast(failure);
    });
  }

  function handleSettingComposition(event) {
    if (event.target.dataset?.action !== 'setting-text') return;
    composing = event.type === 'compositionstart';
    if (!composing) handleSettingInput(event.target);
  }

  return {
    getSettingItems,
    setSettingItems,
    clearSettingDrafts,
    syncSettingContext,
    hasSettingDraftErrors,
    isSettingComposing,
    renderSettingList,
    renderCustomSettingsTransferCard,
    exportCustomSettings,
    importCustomSettingsData,
    importCustomSettingsFile,
    undoCustomSettingsImport,
    resizeSettingInputs,
    handleSettingAction,
    handleSettingInput,
    handleSettingComposition,
  };
}
