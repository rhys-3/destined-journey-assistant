module.exports = async (evaluate, { click, fill, check, cancel, pause }) => {
  const worldbookTab = '.sa-tab-item[data-tab="worldbook"]';
  const auto = '[data-material-mode="auto"]';
  const manual = '[data-material-mode="manual"]';
  const search = '[data-material-search]';
  const primaryBook = '命定之诗与黄昏之歌v99.97';
  const primary = `[data-material-book="${primaryBook}"]`;
  const landmark = `${primary} [data-material-entry][value="31"]`;
  const tide = `${primary} [data-material-entry][value="32"]`;
  await evaluate(`((primaryBook) => {
    const original = {
      getContext: SillyTavern.getContext, getWorldbook, getCharWorldbookNames: window.getCharWorldbookNames,
      getChatWorldbookName: window.getChatWorldbookName, formatRegex: window.formatAsTavernRegexedString,
      chatVars: structuredClone(chatVars), globalBooks: [...globalBooks],
    };
    const before = { type: 'before_character_definition' };
    const deep = { type: 'at_depth' };
    const entries = {
      [primaryBook]: [
        { uid: 31, name: '[本体][势力]势力概览', enabled: true, position: before, content: '石桥东面是谷仓。' },
        { uid: 32, name: '潮汐提醒', enabled: false, position: before, content: '黄昏时渡口退潮。' },
        { uid: 33, name: '总结10-11楼', enabled: true, position: before, content: '过往总结。' },
        { uid: 34, name: '[本体][世界设定]世界主设定', enabled: true, position: deep, content: '世界背景。' },
      ],
      '测试附加资料': [{ uid: 31, name: '沿途地形', enabled: true, position: deep, content: '沿途有松林。' }],
      '测试聊天资料': [{ uid: 31, name: '码头笔记', enabled: true, position: deep, content: '码头有木梯。' }],
      '测试全局资料': [{ uid: 31, name: '南岸航线', enabled: true, position: deep, content: '南岸连通石桥。' }],
    };
    Object.assign(books, entries);
    globalBooks.push(primaryBook, '测试全局资料');
    window.getCharWorldbookNames = () => ({ primary: primaryBook, additional: ['测试附加资料'] });
    window.getChatWorldbookName = () => '测试聊天资料';
    window.formatAsTavernRegexedString = text => text;
    const chatA = original.getContext().chatId;
    const chatB = 'manual-materials-other-chat';
    const chats = {};
    let current = chatA;
    SillyTavern.getContext = () => ({ ...original.getContext(), chatId: current, substituteParams: text => text });
    window.materialFixture = {
      chatA, chatB, reads: 0, delay: false, failure: false,
      async switchChat(next) {
        chats[current] = chatVars;
        current = next;
        chatVars = chats[next] ?? {};
        for (const handler of handlers.get('CHAT_CHANGED')) await handler();
      },
      async restore() {
        SillyTavern.getContext = original.getContext;
        window.getWorldbook = original.getWorldbook;
        window.getCharWorldbookNames = original.getCharWorldbookNames;
        window.getChatWorldbookName = original.getChatWorldbookName;
        window.formatAsTavernRegexedString = original.formatRegex;
        chatVars = original.chatVars;
        globalBooks = original.globalBooks;
        for (const name of Object.keys(entries)) delete books[name];
        for (const handler of handlers.get('CHAT_CHANGED')) await handler();
        delete window.materialFixture;
      },
    };
    window.getWorldbook = async name => {
      if (!Object.hasOwn(entries, name)) return original.getWorldbook(name);
      materialFixture.reads++;
      if (materialFixture.failure) throw Error('测试目录读取失败');
      if (materialFixture.delay && name === primaryBook) {
        await new Promise(resolve => { materialFixture.finishRead = resolve; });
      }
      return original.getWorldbook(name);
    };
  })(${JSON.stringify(primaryBook)})`);
  const element = selector => `ui.shadow.querySelector(${JSON.stringify(selector)})`;
  const pressed = selector => `${element(selector)}.getAttribute('aria-pressed')==='true'`;
  const checked = selector => `${element(selector)}?.checked`;
  try {
    await click(worldbookTab);
    await check('默认自动，打开世界书页不读取候选条目', `${pressed(auto)}&&materialFixture.reads===0`);
    await evaluate('materialFixture.failure=true');
    await click(manual);
    await check('资料读取失败时显示原因并保留自动模式', `${pressed(auto)}&&${element('[data-material-notice]')}.textContent.includes('测试目录读取失败')`);
    await evaluate('materialFixture.failure=false');
    await click(manual);
    await check('手选按书分组，同一本书展示两种来源并剔除历史总结', `${pressed(manual)}&&${element(primary)}.textContent.includes('角色主世界书、全局世界书')&&${element('[data-material-book="测试附加资料"]')}.textContent.includes('角色附加世界书')&&${element('[data-material-book="测试聊天资料"]')}.textContent.includes('聊天世界书')&&${element('[data-material-book="测试全局资料"]')}.textContent.includes('全局世界书')&&!${element(primary)}.textContent.includes('总结10-11楼')`);

    await fill(search, primaryBook);
    await check('按世界书名称查找可以保留书中全部候选条目', `ui.shadow.querySelectorAll('[data-material-book]').length===1&&!!${element(landmark)}&&!!${element(tide)}`);
    await check('初次手选预勾配套角色主书的势力概览，停用条目仍可手选', `${checked(landmark)}&&!${checked(tide)}&&${element(primary)}.textContent.includes('世界书中停用')`);
    await click(landmark);
    await click(tide);
    await fill(search, '潮汐');
    await check('按条目查找保留勾选并即时保存', `${checked(tide)}&&!${element(landmark)}&&${element('[data-material-count]')}.textContent.includes('已选 1 项')`);
    await fill(search, '找不到这项资料');
    await check('搜索无匹配时说明空态', `${element('[data-material-catalog]')}.textContent.includes('没有匹配的世界书或条目')`);
    await click('[data-material-preview]');
    await check('资料预览复用提示词页的实际请求入口', `${element('.sa-tab-item.active')}.dataset.tab==='prompts'&&ui.shadow.activeElement.hasAttribute('data-prompt-preview')`);
    await click('[data-prompt-preview="normal"]');
    await check('实际请求使用勾选的资料并省略取消勾选的资料', `${element('.dj-dialog textarea')}.value.includes('黄昏时渡口退潮。')&&!${element('.dj-dialog textarea')}.value.includes('石桥东面是谷仓。')`);
    await cancel();

    await click(worldbookTab);
    await fill(search, '潮汐');
    await click(tide);
    await check('可以保存空手选', `${pressed(manual)}&&${element('[data-material-count]')}.textContent.includes('已选 0 项')`);
    await click(auto);
    await click(manual);
    await check('从自动切回手选时仍保留之前保存的空选择', `${pressed(manual)}&&!${checked(tide)}&&${element('[data-material-count]')}.textContent.includes('已选 0 项')`);

    await click(auto);
    await evaluate('materialFixture.delay=true');
    await click(manual);
    await check('离开面板前确实有一份目录读取未完成', `${pressed(auto)}&&typeof materialFixture.finishRead==='function'`);
    await click('.tabs [data-tab="daily"]');
    await evaluate('materialFixture.delay=false; materialFixture.finishRead(); delete materialFixture.finishRead');
    await click('.tabs [data-tab="summary"]');
    await check('离开并重开同一总结面板时，未完成的切换不会提交', pressed(auto));
    await click(manual);

    await evaluate('materialFixture.switchChat(materialFixture.chatB)');
    await click(worldbookTab);
    await check('其他聊天独立使用默认自动模式', pressed(auto));
    await evaluate('materialFixture.delay=true');
    await click(manual);
    await check('异步读取期间以自动为当前模式', `${pressed(auto)}&&typeof materialFixture.finishRead==='function'`);
    await evaluate('materialFixture.delay=false; materialFixture.switchChat(materialFixture.chatA)');
    await evaluate('materialFixture.finishRead()');
    await pause(50);
    await click(worldbookTab);
    await check('回到原聊天仍保存空手选，迟到目录未覆盖当前聊天', `${pressed(manual)}&&${element('[data-material-count]')}.textContent.includes('已选 0 项')`);
    await evaluate('materialFixture.switchChat(materialFixture.chatB)');
    await click(worldbookTab);
    await check('离开聊天后迟到的目录没有提交手选模式', pressed(auto));
  } finally {
    await evaluate('materialFixture.restore()');
  }
};
