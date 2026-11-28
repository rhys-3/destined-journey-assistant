import { captureContext, checkContext } from '../../platform/lifecycle.js';
import { safeErrorDetails } from '../errorHandler.js';
import { escapeHtml } from '../utils.js';
import { loadMaterialCatalog, readMaterialSelection, setMaterialChecked, setMaterialMode } from '../worldMaterials.js';

const entryKey = (book, uid) => JSON.stringify([book, uid]);
const searchText = text => text.normalize('NFKC').toLowerCase();

export function bindMaterialSelection(panel) {
  const root = panel.querySelector('[data-material-selection]');
  const modes = [...root.querySelectorAll('[data-material-mode]')];
  const notice = root.querySelector('[data-material-notice]');
  const manual = root.querySelector('[data-material-manual]');
  const refresh = root.querySelector('[data-material-refresh]');
  const search = root.querySelector('[data-material-search]');
  const count = root.querySelector('[data-material-count]');
  const list = root.querySelector('[data-material-catalog]');
  const pane = root.closest('[data-pane]');
  const context = captureContext();
  let active = false;
  let selection = null;
  let catalog = null;
  let pending = null;

  function isCurrent() {
    if (!active || !panel.isConnected) return false;
    try { checkContext(context); return true; }
    catch (error) { if (error.name === 'AbortError') return false; throw error; }
  }

  function showNotice(message = '', error = false) {
    notice.textContent = message;
    notice.hidden = !message;
    notice.classList.toggle('sa-material-error', error);
  }

  function renderMode() {
    for (const button of modes) {
      const mode = button.dataset.materialMode;
      const selected = selection?.mode === mode;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
      button.disabled = !selection || (mode === 'manual' && !!pending);
    }
    manual.hidden = selection?.mode !== 'manual';
    refresh.disabled = !!pending;
    search.disabled = !catalog;
    list.setAttribute('aria-busy', String(!!pending));
  }

  function selectedEntries() {
    return new Set((selection?.entries ?? []).map(({ book, uid }) => entryKey(book, uid)));
  }

  function renderCount(checked = selectedEntries()) {
    const available = (catalog ?? []).reduce((total, book) =>
      total + book.entries.filter(entry => checked.has(entryKey(book.name, entry.uid))).length, 0);
    const unavailable = checked.size - available;
    count.textContent = catalog ? `已选 ${available} 项${unavailable ? `，另有 ${unavailable} 项当前不可用` : ''}` : '';
  }

  function renderCatalog() {
    const checked = selectedEntries();
    renderCount(checked);
    const term = searchText(search.value.trim());
    const groups = [];
    for (const book of catalog ?? []) {
      const bookMatches = searchText(book.name).includes(term);
      const entries = bookMatches ? book.entries : book.entries.filter(entry => searchText(entry.name).includes(term));
      if (!bookMatches && !entries.length) continue;
      const name = escapeHtml(book.name);
      const rows = entries.map(entry => `<label class="sa-material-entry">
        <input type="checkbox" data-material-entry value="${escapeHtml(entry.uid)}" ${checked.has(entryKey(book.name, entry.uid)) ? 'checked' : ''}>
        <span>${escapeHtml(entry.name)}</span>${entry.enabled ? '' : '<small>世界书中停用</small>'}
      </label>`).join('');
      groups.push(`<section class="sa-material-book" data-material-book="${name}" aria-label="${name}">
        <h4>${name}</h4><p class="sa-material-sources">${escapeHtml(book.sources.join('、'))}</p>
        ${rows || '<p class="sa-empty">这本书没有可选条目。</p>'}
      </section>`);
    }
    list.innerHTML = groups.join('') || (catalog ? `<p class="sa-empty">${term ? '没有匹配的世界书或条目。' : '当前聊天没有可选的世界书条目。'}</p>` : '');
  }

  async function loadCatalog(activate = false) {
    if (!isCurrent() || pending) return;
    const request = {};
    pending = request;
    showNotice('正在读取世界书条目…');
    renderMode();
    try {
      const loaded = await loadMaterialCatalog();
      if (pending !== request || !isCurrent()) return;
      selection = activate ? setMaterialMode('manual', loaded) : readMaterialSelection();
      catalog = loaded;
      renderCatalog();
      showNotice(activate ? '已保存手选模式。' : '');
    } catch (error) {
      if (error.name !== 'AbortError' && pending === request && isCurrent()) {
        showNotice(`世界书资料未能加载或保存。${safeErrorDetails(error)}`, true);
      }
    } finally {
      if (pending === request) {
        pending = null;
        if (isCurrent()) renderMode();
      }
    }
  }

  for (const button of modes) button.onclick = () => {
    if (!isCurrent()) return;
    if (button.dataset.materialMode === 'manual') {
      if (selection.mode !== 'manual') void loadCatalog(true);
      return;
    }
    pending = null;
    if (selection.mode === 'auto') showNotice();
    else {
      try {
        selection = setMaterialMode('auto');
        showNotice('已保存自动模式。');
      } catch (error) { showNotice(`模式未能保存。${safeErrorDetails(error)}`, true); }
    }
    renderMode();
  };
  refresh.onclick = () => void loadCatalog();
  search.oninput = renderCatalog;
  list.onchange = event => {
    const input = event.target;
    if (!input.matches('[data-material-entry]')) return;
    const book = input.closest('[data-material-book]').dataset.materialBook;
    const uid = Number(input.value);
    if (!isCurrent()) return;
    try {
      selection = setMaterialChecked(book, uid, input.checked);
      renderCount();
      showNotice('已保存条目选择。');
    } catch (error) {
      input.checked = selectedEntries().has(entryKey(book, uid));
      showNotice(`条目选择未能保存。${safeErrorDetails(error)}`, true);
    }
  };
  root.querySelector('[data-material-preview]').onclick = () => {
    panel.querySelector('.sa-tab-item[data-tab="prompts"]').click();
    panel.querySelector('.sa-prompt-page.active [data-prompt-preview]').focus();
  };

  function open() {
    if (active || !pane.classList.contains('active')) return;
    active = true;
    if (!isCurrent()) return;
    showNotice();
    selection = null;
    try { selection = readMaterialSelection(); }
    catch (error) { showNotice(`资料选择未能读取。${safeErrorDetails(error)}`, true); }
    renderMode();
    if (selection?.mode === 'manual') void loadCatalog();
  }

  function close() {
    active = false;
    pending = null;
  }

  return { open, close };
}
