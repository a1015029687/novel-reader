// ============================================================
//  inject.js  —  桌面增强注入脚本 v6（修复窗口边框交互）
//  核心修复：1.移除 transparent:true（Windows 上与 frame:true 不兼容，
//             导致无法拖拽移动窗口、无法通过边框调整大小）
//           2.页面导航后不重新注入
//           3.阅读样式与页面原生样式冲突
//  10大模块：透明度/字号/颜色/字体/菜单栏隐身/鼠标隐身/
//            钉屏/老板键/6种伪装/阅读进度书签
// ============================================================

(function() {
  // ===== 防止重复注入（仅在当前页面生命周期内有效） =====
  if (window.__desktopInjected) return;
  window.__desktopInjected = true;

  // ===== 读取主进程注入的设置 =====
  var S = window.__dtSettings || {};

  // ===== 页面类型检测 =====
  var pathParts = window.location.pathname.replace(/^\/|\/$/g, '').split('/');
  var isChapterPage = pathParts.length === 3 && pathParts[0] === 'novel' && !isNaN(pathParts[1]) && !isNaN(pathParts[2]);


  // ===== 颜色主题预设 =====
  var COLOR_THEMES = {
    default:   { name: '默认',    text: '#333333', bg: '#faf8f5', label: '⬜' },
    codeDark:  { name: '代码暗色', text: '#d4d4d4', bg: '#1e1e1e', label: '⬛' },
    pdfYellow: { name: 'PDF米黄',  text: '#3b3226', bg: '#f5e6c8', label: '🟨' },
    wordWhite: { name: 'Word纯白', text: '#000000', bg: '#ffffff', label: '⬜' },
    mailGray:  { name: '邮件淡灰', text: '#333333', bg: '#f2f2f2', label: '🔲' },
    eyeGreen:  { name: '护眼绿',   text: '#2c3625', bg: '#c7edcc', label: '🟩' },
  };

  var FONT_FAMILIES = {
    default:  { name: '默认',   value: 'Georgia, "Noto Serif SC", serif' },
    songti:   { name: '宋体',   value: 'SimSun, STSong, serif' },
    fangsong: { name: '仿宋',   value: 'FangSong, STFangsong, serif' },
    yahei:    { name: '微软雅黑', value: '"Microsoft YaHei", sans-serif' },
    consolas: { name: 'Consolas', value: 'Consolas, "Courier New", monospace' },
    courier:  { name: 'Courier New', value: '"Courier New", monospace' },
  };

  // ===== 1. 全局样式 =====
  var css = document.createElement('style');
  css.id = 'desktop-theme-css';
  css.textContent = '\
    /* ===== 主题变量（仅影响 inject.js 自己的 UI 组件） ===== */\
    :root {\
      --dt-bg: #faf8f5; --dt-text: #333; --dt-header-bg: white; --dt-card-bg: white;\
      --dt-border: #e8e4df; --dt-accent: #c8a882; --dt-muted: #aaa; --dt-link: #c8a882;\
    }\
    /*\
     * ★ 关键原则：绝不直接修改 body 的 background/color！\
     *   章节页有自己完善的主题系统（.theme-night/.theme-sepia）\
     *   书架页/详情页使用 Django 原始样式\
     *   inject.js 只通过 CSS 变量控制自己创建的 UI 组件颜色\
     */\
    body.dt-theme-night {\
      --dt-bg: #1a1a1a; --dt-text: #d4d4d4; --dt-header-bg: #222; --dt-card-bg: #262626;\
      --dt-border: #333; --dt-accent: #c8a882; --dt-muted: #888; --dt-link: #c8a882;\
    }\
    body.dt-theme-sepia {\
      --dt-bg: #f4ecd8; --dt-text: #5b4636; --dt-header-bg: #efe4d0; --dt-card-bg: #efe4d0;\
      --dt-border: #d9cab4; --dt-accent: #a88960; --dt-muted: #8a7560; --dt-link: #a88960;\
    }\
    /* ===== 浮动工具栏 ===== */\
    .dt-toolbar {\
      position: fixed; bottom: 16px; right: 16px; z-index: 9999;\
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\
      transition: opacity 0.3s, transform 0.3s; user-select: none;\
    }\
    .dt-toolbar.dt-hidden { opacity: 0; transform: translateY(20px); pointer-events: none; }\
    .dt-toolbar-btn {\
      width: 42px; height: 42px; border-radius: 21px; background: rgba(200,168,130,0.92); color: white;\
      border: none; cursor: pointer; font-size: 18px; display: flex; align-items: center;\
      justify-content: center; box-shadow: 0 2px 10px rgba(0,0,0,0.2); transition: transform 0.2s, background 0.2s; outline: none;\
    }\
    body.dt-theme-night .dt-toolbar-btn { background: rgba(200,168,130,0.85); }\
    .dt-toolbar-btn:hover { transform: scale(1.08); background: rgba(180,148,110,0.95); }\
    .dt-toolbar-btn:active { transform: scale(0.95); }\
    /* 面板 */\
    .dt-panel {\
      position: absolute; bottom: 50px; right: 0; width: 260px;\
      background: rgba(255,255,255,0.96); border-radius: 12px;\
      box-shadow: 0 4px 20px rgba(0,0,0,0.15); padding: 8px 0;\
      display: none; font-size: 13px; backdrop-filter: blur(10px); max-height: 70vh; overflow-y: auto;\
    }\
    body.dt-theme-night .dt-panel { background: rgba(38,38,38,0.96); color: #d4d4d4; }\
    .dt-panel.dt-show { display: block; }\
    .dt-panel-item {\
      display: flex; align-items: center; padding: 9px 14px; cursor: pointer;\
      color: #444; transition: background 0.15s; gap: 10px;\
    }\
    .dt-panel-item:hover { background: rgba(200,168,130,0.12); }\
    body.dt-theme-night .dt-panel-item { color: #d4d4d4; }\
    .dt-panel-icon { font-size: 16px; width: 22px; text-align: center; flex-shrink: 0; }\
    .dt-panel-text { flex: 1; }\
    .dt-panel-key { font-size: 11px; color: #aaa; background: rgba(0,0,0,0.06); padding: 2px 6px; border-radius: 4px; flex-shrink: 0; }\
    body.dt-theme-night .dt-panel-key { color: #888; background: rgba(255,255,255,0.1); }\
    .dt-panel-divider { height: 1px; background: rgba(0,0,0,0.08); margin: 4px 14px; }\
    body.dt-theme-night .dt-panel-divider { background: rgba(255,255,255,0.1); }\
    .dt-panel-item.dt-active { color: #c8a882; font-weight: 500; }\
    /* ===== 设置面板 ===== */\
    .dt-settings-overlay {\
      position: fixed; top: 0; left: 0; width: 100%; height: 100%;\
      background: rgba(0,0,0,0.4); z-index: 10000; display: none;\
      justify-content: center; align-items: center; backdrop-filter: blur(2px);\
    }\
    .dt-settings-overlay.dt-show { display: flex; }\
    .dt-settings-box {\
      background: white; border-radius: 16px; width: 420px; max-height: 85vh;\
      overflow-y: auto; box-shadow: 0 8px 40px rgba(0,0,0,0.2);\
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\
    }\
    body.dt-theme-night .dt-settings-box { background: #2a2a2a; color: #d4d4d4; }\
    .dt-settings-header { display: flex; align-items: center; justify-content: space-between; padding: 16px 20px 12px; border-bottom: 1px solid #eee; }\
    body.dt-theme-night .dt-settings-header { border-bottom-color: #444; }\
    .dt-settings-title { font-size: 16px; font-weight: 600; color: #333; }\
    body.dt-theme-night .dt-settings-title { color: #d4d4d4; }\
    .dt-settings-close { width: 28px; height: 28px; border-radius: 14px; border: none; background: #f0f0f0; color: #666; font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; }\
    .dt-settings-close:hover { background: #e0e0e0; }\
    body.dt-theme-night .dt-settings-close { background: #444; color: #ccc; }\
    .dt-settings-body { padding: 8px 0; }\
    .dt-settings-group { }\
    .dt-settings-group-title { font-size: 11px; font-weight: 600; color: #999; text-transform: uppercase; letter-spacing: 0.5px; padding: 10px 20px 4px; }\
    body.dt-theme-night .dt-settings-group-title { color: #777; }\
    .dt-settings-row { display: flex; align-items: center; justify-content: space-between; padding: 9px 20px; }\
    .dt-settings-row:hover { background: rgba(0,0,0,0.02); }\
    body.dt-theme-night .dt-settings-row:hover { background: rgba(255,255,255,0.03); }\
    .dt-settings-label { font-size: 13px; color: #444; flex: 1; }\
    body.dt-theme-night .dt-settings-label { color: #ccc; }\
    .dt-settings-desc { font-size: 11px; color: #aaa; margin-top: 2px; }\
    /* 开关 */\
    .dt-switch { position: relative; width: 44px; height: 24px; border-radius: 12px; background: #ddd; cursor: pointer; transition: background 0.25s; flex-shrink: 0; }\
    .dt-switch.dt-on { background: #c8a882; }\
    .dt-switch-thumb { position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 10px; background: white; transition: transform 0.25s; box-shadow: 0 1px 3px rgba(0,0,0,0.2); }\
    .dt-switch.dt-on .dt-switch-thumb { transform: translateX(20px); }\
    /* 滑块 */\
    .dt-slider { -webkit-appearance: none; width: 120px; height: 4px; border-radius: 2px; background: #ddd; outline: none; flex-shrink: 0; }\
    .dt-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; border-radius: 8px; background: #c8a882; cursor: pointer; }\
    .dt-slider-val { font-size: 12px; color: #888; min-width: 36px; text-align: right; flex-shrink: 0; }\
    /* 选项组 */\
    .dt-radio-group { display: flex; gap: 6px; flex-wrap: wrap; }\
    .dt-radio { padding: 4px 10px; border-radius: 6px; font-size: 12px; border: 1px solid #ddd; cursor: pointer; transition: all 0.2s; color: #666; background: white; }\
    .dt-radio.dt-selected { border-color: #c8a882; background: rgba(200,168,130,0.1); color: #c8a882; font-weight: 500; }\
    body.dt-theme-night .dt-radio { border-color: #555; color: #aaa; background: #333; }\
    body.dt-theme-night .dt-radio.dt-selected { border-color: #c8a882; background: rgba(200,168,130,0.15); color: #c8a882; }\
    /* 下拉 */\
    .dt-select { font-size: 12px; border: 1px solid #ddd; border-radius: 6px; padding: 4px 8px; background: white; color: #444; outline: none; cursor: pointer; flex-shrink: 0; }\
    body.dt-theme-night .dt-select { background: #333; color: #ccc; border-color: #555; }\
    /* 颜色选择器 */\
    .dt-color-picker { width: 28px; height: 28px; border: 2px solid #ddd; border-radius: 6px; cursor: pointer; padding: 0; flex-shrink: 0; }\
    .dt-color-picker::-webkit-color-swatch-wrapper { padding: 2px; }\
    .dt-color-picker::-webkit-color-swatch { border: none; border-radius: 3px; }\
    /* 按钮 */\
    .dt-btn { padding: 6px 14px; border-radius: 6px; font-size: 12px; border: 1px solid #ddd; background: white; color: #444; cursor: pointer; transition: all 0.15s; }\
    .dt-btn:hover { border-color: #c8a882; color: #c8a882; }\
    body.dt-theme-night .dt-btn { background: #333; color: #ccc; border-color: #555; }\
    /* 角标 —— 放在右上角 header 下方，不遮挡导入按钮 */\
    .dt-badge {\
      position: fixed; top: 70px; right: 8px; z-index: 9998; font-size: 11px;\
      color: #999; background: rgba(255,255,255,0.8); padding: 3px 8px; border-radius: 6px;\
      font-family: -apple-system, sans-serif; transition: opacity 0.3s; backdrop-filter: blur(6px);\
    }\
    .dt-badge.dt-hidden { opacity: 0; }\
    .dt-badge.dt-badge-off { display: none; }\
    body.dt-theme-night .dt-badge { color: #888; background: rgba(30,30,30,0.8); }\
    /* 缩放指示器 */\
    .dt-zoom-indicator {\
      position: fixed; top: 50%; left: 50%;\
      transform: translate(-50%, -50%); z-index: 10001;\
      font-size: 16px; color: white; background: rgba(0,0,0,0.7); padding: 10px 24px;\
      border-radius: 10px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\
      pointer-events: none; opacity: 0; transition: opacity 0.3s;\
    }\
    .dt-zoom-indicator.dt-show { opacity: 1; }\
    /* 工具栏缩放按钮组 */\
    .dt-zoom-controls {\
      display: flex; align-items: center; gap: 4px;\
    }\
    .dt-zoom-btn {\
      width: 28px; height: 28px; border-radius: 14px; border: none; cursor: pointer;\
      font-size: 16px; display: flex; align-items: center; justify-content: center;\
      background: rgba(200,168,130,0.2); color: #666; transition: all 0.15s; outline: none;\
    }\
    .dt-zoom-btn:hover { background: rgba(200,168,130,0.4); color: #333; }\
    body.dt-theme-night .dt-zoom-btn { color: #aaa; background: rgba(200,168,130,0.15); }\
    body.dt-theme-night .dt-zoom-btn:hover { color: #d4d4d4; background: rgba(200,168,130,0.3); }\
    .dt-zoom-label {\
      font-size: 12px; color: #888; min-width: 40px; text-align: center; cursor: pointer;\
      font-family: -apple-system, sans-serif; user-select: none;\
    }\
    .dt-zoom-label:hover { color: #c8a882; }
    /* 书签面板 */\
    .dt-bookmark-popup {\
      position: fixed; bottom: 70px; right: 16px; width: 260px; max-height: 300px;\
      background: rgba(255,255,255,0.96); border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.15);\
      padding: 12px; overflow-y: auto; z-index: 9999; display: none;\
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;\
    }\
    .dt-bookmark-popup.dt-show { display: block; }\
    body.dt-theme-night .dt-bookmark-popup { background: rgba(38,38,38,0.96); color: #d4d4d4; }\
  ';
  document.head.appendChild(css);

  // ===== 2. 应用颜色主题 =====
  // ★ 核心原则：绝不通过 body.style 或 !important 修改 body 的 background/color
  //   章节页（chapter.html）有自己完善的主题系统
  //   非章节页使用 Django 原始样式
  //   inject.js 只添加 dt-theme-* CSS 类来控制自己 UI 组件的颜色变量
  function applyColorTheme(themeKey) {
    var body = document.body;

    // 移除旧的桌面主题类
    body.classList.remove('dt-theme-sepia', 'dt-theme-night');

    // 添加新桌面主题类（仅控制 inject.js 自己的 UI 颜色变量，不改 body 背景）
    if (themeKey === 'codeDark') {
      body.classList.add('dt-theme-night');
    } else if (themeKey === 'pdfYellow') {
      body.classList.add('dt-theme-sepia');
    }

    // ★ 章节阅读页：激活页面自带的阅读主题
    if (isChapterPage) {
      // 移除章节页自带的旧主题
      body.classList.remove('theme-sepia', 'theme-night');

      if (themeKey === 'codeDark') {
        body.classList.add('theme-night');
      } else if (themeKey === 'pdfYellow') {
        body.classList.add('theme-sepia');
      } else if (themeKey === 'eyeGreen') {
        // 护眼绿：章节页没有对应主题，用自定义内联样式
        var content = document.getElementById('mainContent');
        body.style.background = '#c7edcc';
        body.style.color = '#2c3625';
        if (content) { content.style.background = '#c7edcc'; content.style.color = '#2c3625'; }
        var header = document.getElementById('pageHeader');
        if (header) header.style.background = '#bde0c0';
        var navBar = document.getElementById('navBar');
        if (navBar) navBar.style.background = 'rgba(199,237,204,0.96)';
        return;
      } else if (themeKey === 'wordWhite') {
        var content = document.getElementById('mainContent');
        body.style.background = '#ffffff';
        body.style.color = '#000000';
        if (content) { content.style.background = '#ffffff'; content.style.color = '#000000'; }
        var header = document.getElementById('pageHeader');
        if (header) header.style.background = '#ffffff';
        var navBar = document.getElementById('navBar');
        if (navBar) navBar.style.background = 'rgba(255,255,255,0.96)';
        return;
      } else if (themeKey === 'mailGray') {
        var content = document.getElementById('mainContent');
        body.style.background = '#f2f2f2';
        body.style.color = '#333333';
        if (content) { content.style.background = '#f2f2f2'; content.style.color = '#333333'; }
        var header = document.getElementById('pageHeader');
        if (header) header.style.background = '#f2f2f2';
        var navBar = document.getElementById('navBar');
        if (navBar) navBar.style.background = 'rgba(242,242,242,0.96)';
        return;
      } else {
        // 默认主题：清空 inject.js 设置的任何内联样式，让页面原生 CSS 生效
        body.style.background = '';
        body.style.color = '';
        var content = document.getElementById('mainContent');
        if (content) { content.style.background = ''; content.style.color = ''; }
        var header = document.getElementById('pageHeader');
        if (header) header.style.background = '';
        var navBar = document.getElementById('navBar');
        if (navBar) navBar.style.background = '';
        return;
      }
    }

    // ★ 非章节页：什么都不做，Django 原始样式原封不动
  }

  applyColorTheme(S.colorTheme || 'default');

  // ===== 3. 应用字体设置（仅章节阅读页生效） =====
  function applyFontSettings() {
    if (!isChapterPage) return;
    var ff = FONT_FAMILIES[S.fontFamily] || FONT_FAMILIES.default;
    var content = document.getElementById('mainContent');
    if (content) {
      if (S.codeFontMode) {
        content.style.fontFamily = 'Consolas, "Courier New", monospace';
      } else {
        content.style.fontFamily = ff.value;
      }
      content.style.fontSize = (S.fontSize || 17) + 'px';
      content.style.letterSpacing = (S.letterSpacing || 0) + 'px';
      content.style.lineHeight = S.lineHeight || 1.95;
    }
    // 也设置 body 字体，确保整页一致
    if (S.codeFontMode) {
      document.body.style.fontFamily = 'Consolas, "Courier New", monospace';
    } else {
      document.body.style.fontFamily = ff.value;
    }
    document.body.style.fontSize = (S.fontSize || 17) + 'px';
  }
  applyFontSettings();

  // ===== 4. 智能变色（仅章节页才影响页面内容） =====
  var smartColorTimer = null;
  function startSmartColor() {
    stopSmartColor();
    if (!S.smartColorEnabled) return;
    var themes = Object.keys(COLOR_THEMES);
    var currentIdx = themes.indexOf(S.colorTheme);
    smartColorTimer = setInterval(function() {
      currentIdx = (currentIdx + 1) % themes.length;
      var key = themes[currentIdx];
      S.colorTheme = key;
      applyColorTheme(key);
      if (window.electronAPI) window.electronAPI.updateSetting('colorTheme', key);
    }, (S.smartColorInterval || 45) * 1000);
  }
  function stopSmartColor() {
    if (smartColorTimer) { clearInterval(smartColorTimer); smartColorTimer = null; }
  }
  startSmartColor();

  // ===== 5. 创建浮动工具栏 =====
  var toolbar = document.createElement('div');
  toolbar.className = 'dt-toolbar';
  toolbar.innerHTML =
    '<div class="dt-panel" id="dtPanel">' +
      '<div class="dt-panel-item" id="dtOpacityBtn"><span class="dt-panel-icon">🔅</span><span class="dt-panel-text">透明度调节</span><span class="dt-panel-key">Ctrl+T</span></div>' +
      '<div class="dt-panel-item" id="dtZoomBtn"><span class="dt-panel-icon">🔍</span><span class="dt-panel-text">页面缩放</span><span class="dt-panel-key">Ctrl+/-</span></div>' +
      '<div class="dt-panel-item" id="dtFontBtn"><span class="dt-panel-icon">🔤</span><span class="dt-panel-text">字号调节</span><span class="dt-panel-key">Ctrl+Shift+/-</span></div>' +
      '<div class="dt-panel-item" id="dtColorBtn"><span class="dt-panel-icon">🎨</span><span class="dt-panel-text">颜色主题</span><span class="dt-panel-key">Ctrl+H</span></div>' +
      '<div class="dt-panel-item" id="dtFontFamilyBtn"><span class="dt-panel-icon">✒️</span><span class="dt-panel-text">字体设置</span><span class="dt-panel-key">点击</span></div>' +
      '<div class="dt-panel-divider"></div>' +
      '<div class="dt-panel-item" id="dtDisguiseBtn"><span class="dt-panel-icon">🎭</span><span class="dt-panel-text" id="dtDisguiseLabel">伪装模式</span><span class="dt-panel-key">Alt+D</span></div>' +
      '<div class="dt-panel-item" id="dtPinBtn"><span class="dt-panel-icon">📌</span><span class="dt-panel-text" id="dtPinLabel">钉屏置顶</span><span class="dt-panel-key">Ctrl+P</span></div>' +
      '<div class="dt-panel-item" id="dtBossBtn"><span class="dt-panel-icon">🏃</span><span class="dt-panel-text">老板键 - 隐藏</span><span class="dt-panel-key">Alt+`</span></div>' +
      '<div class="dt-panel-divider"></div>' +
      '<div class="dt-panel-item" id="dtBookmarkBtn"><span class="dt-panel-icon">🔖</span><span class="dt-panel-text">添加书签</span><span class="dt-panel-key">Ctrl+B</span></div>' +
      '<div class="dt-panel-item" id="dtFullscreenBtn"><span class="dt-panel-icon">🖥️</span><span class="dt-panel-text">全屏模式</span><span class="dt-panel-key">F11</span></div>' +
      '<div class="dt-panel-divider"></div>' +
      '<div class="dt-panel-item" id="dtSettingsBtn"><span class="dt-panel-icon">⚙️</span><span class="dt-panel-text">设置</span><span class="dt-panel-key">Ctrl+,</span></div>' +
    '</div>' +
    '<button class="dt-toolbar-btn" id="dtMainBtn" title="功能菜单">☰</button>';
  document.body.appendChild(toolbar);

  // ===== 6. 书签弹窗 =====
  var bookmarkPopup = document.createElement('div');
  bookmarkPopup.className = 'dt-bookmark-popup';
  bookmarkPopup.id = 'dtBookmarkPopup';
  bookmarkPopup.innerHTML = '<div style="font-size:13px;color:#888;padding:4px 0;">书签已添加</div>';
  document.body.appendChild(bookmarkPopup);

  // ===== 7. 快捷键提示角标 =====
  var badge = document.createElement('div');
  badge.className = 'dt-badge';
  badge.id = 'dtBadge';
  badge.textContent = 'Ctrl+/- 缩放 | Ctrl+0 重置 | Ctrl+T 透明 | Alt+D 伪装';
  if (!S.badgeVisible) badge.classList.add('dt-badge-off');
  document.body.appendChild(badge);

  // ===== 7.5 缩放指示器 =====
  var zoomIndicator = document.createElement('div');
  zoomIndicator.className = 'dt-zoom-indicator';
  zoomIndicator.id = 'dtZoomIndicator';
  document.body.appendChild(zoomIndicator);

  var zoomIndicatorTimer = null;
  function showZoomIndicator(text) {
    if (!text) {
      var zoomPercent = Math.round((S.zoomLevel || 1.0) * 100);
      text = zoomPercent + '%';
    }
    zoomIndicator.textContent = text;
    zoomIndicator.classList.add('dt-show');
    clearTimeout(zoomIndicatorTimer);
    zoomIndicatorTimer = setTimeout(function() {
      zoomIndicator.classList.remove('dt-show');
    }, 1500);
  }

  // ===== 8. 工具栏交互 =====
  var panelOpen = false;
  var mainBtn = document.getElementById('dtMainBtn');
  var panel = document.getElementById('dtPanel');

  mainBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    panelOpen = !panelOpen;
    panel.classList.toggle('dt-show', panelOpen);
  });

  document.addEventListener('click', function(e) {
    if (panelOpen && !panel.contains(e.target) && e.target !== mainBtn) {
      panelOpen = false;
      panel.classList.remove('dt-show');
    }
  });

  // 透明度
  document.getElementById('dtOpacityBtn').addEventListener('click', function() {
    cycleOpacity();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 缩放
  document.getElementById('dtZoomBtn').addEventListener('click', function() {
    openSettings('zoom');
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 字号
  document.getElementById('dtFontBtn').addEventListener('click', function() {
    openSettings('font');
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 颜色
  document.getElementById('dtColorBtn').addEventListener('click', function() {
    cycleColorTheme();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 字体
  document.getElementById('dtFontFamilyBtn').addEventListener('click', function() {
    openSettings('font');
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 伪装
  document.getElementById('dtDisguiseBtn').addEventListener('click', function() {
    window.electronAPI && window.electronAPI.toggleDisguise();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 钉屏
  document.getElementById('dtPinBtn').addEventListener('click', function() {
    togglePin();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 老板键
  document.getElementById('dtBossBtn').addEventListener('click', function() {
    window.electronAPI && window.electronAPI.bossHide();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 书签
  document.getElementById('dtBookmarkBtn').addEventListener('click', function() {
    addBookmark();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 全屏
  document.getElementById('dtFullscreenBtn').addEventListener('click', function() {
    window.electronAPI && window.electronAPI.toggleFullscreen();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // 设置
  document.getElementById('dtSettingsBtn').addEventListener('click', function() {
    openSettings();
    panelOpen = false;
    panel.classList.remove('dt-show');
  });

  // ===== 9. 功能函数 =====
  function cycleOpacity() {
    var presets = S.opacityPresets || [1.0, 0.6, 0.3, 0.15];
    var idx = S.opacityPresetIndex || 0;
    idx = (idx + 1) % presets.length;
    S.opacityPresetIndex = idx;
    S.opacity = presets[idx];
    window.electronAPI && window.electronAPI.setOpacity(presets[idx]);
    window.electronAPI && window.electronAPI.updateSetting('opacityPresetIndex', idx);
  }

  function cycleColorTheme() {
    var themes = Object.keys(COLOR_THEMES);
    var idx = themes.indexOf(S.colorTheme);
    idx = (idx + 1) % themes.length;
    S.colorTheme = themes[idx];
    _lastThemeKey = themes[idx];
    applyColorTheme(themes[idx]);
    window.electronAPI && window.electronAPI.updateSetting('colorTheme', themes[idx]);
  }

  function togglePin() {
    var newMode = S.pinMode === 'none' ? 'always' : 'none';
    S.pinMode = newMode;
    window.electronAPI && window.electronAPI.updateSetting('pinMode', newMode);
    window.electronAPI && window.electronAPI.setAlwaysOnTop(newMode === 'always');
    var label = document.getElementById('dtPinLabel');
    if (label) label.textContent = newMode === 'always' ? '钉屏: 开' : '钉屏置顶';
  }

  function addBookmark() {
    var title = document.title || '未知页面';
    var url = window.location.href;
    var scrollY = window.pageYOffset;
    var data = {
      id: 'bm_' + Date.now(),
      title: title,
      url: url,
      scrollY: scrollY,
      novelId: getNovelIdFromUrl(),
    };
    window.electronAPI && window.electronAPI.addBookmark(data);
    // 显示提示
    bookmarkPopup.innerHTML = '<div style="font-size:13px;color:#c8a882;padding:4px 0;">✓ 书签已添加: ' + title.substring(0, 20) + '</div>';
    bookmarkPopup.classList.add('dt-show');
    setTimeout(function() { bookmarkPopup.classList.remove('dt-show'); }, 2000);
  }

  function getNovelIdFromUrl() {
    var m = window.location.pathname.match(/\/novels\/(\d+)/);
    return m ? parseInt(m[1]) : 0;
  }

  // ===== 10. 设置面板 =====
  var settingsOverlay = document.createElement('div');
  settingsOverlay.className = 'dt-settings-overlay';
  settingsOverlay.id = 'dtSettingsOverlay';
  document.body.appendChild(settingsOverlay);

  var settingsOpenSection = '';

  function openSettings(section) {
    settingsOpenSection = section || '';
    renderSettingsPanel();
    settingsOverlay.classList.add('dt-show');
  }

  function closeSettings() {
    settingsOverlay.classList.remove('dt-show');
  }

  function renderSettingsPanel() {
    var html = '<div class="dt-settings-box">';
    html += '<div class="dt-settings-header">';
    html += '<span class="dt-settings-title">⚙️ 设置</span>';
    html += '<button class="dt-settings-close" id="dtSettingsClose">✕</button>';
    html += '</div>';
    html += '<div class="dt-settings-body">';

    // ── 2.1 透明度 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🔅 透明度设置</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">窗口透明度</div>';
    html += '<input type="range" class="dt-slider" id="dtSlOpacity" min="10" max="100" value="' + Math.round((S.opacity || 1) * 100) + '">';
    html += '<span class="dt-slider-val" id="dtValOpacity">' + Math.round((S.opacity || 1) * 100) + '%</span></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">预设档位</div>';
    html += '<div class="dt-radio-group">';
    var presets = S.opacityPresets || [1.0, 0.6, 0.3, 0.15];
    var presetLabels = ['100%', '60%', '30%', '15%'];
    for (var i = 0; i < presets.length; i++) {
      html += '<div class="dt-radio' + (S.opacityPresetIndex === i ? ' dt-selected' : '') + '" data-preset="' + i + '">' + presetLabels[i] + '</div>';
    }
    html += '</div></div>';
    html += '</div>';

    // ── 页面缩放 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🔍 页面缩放</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">缩放比例</div>';
    html += '<input type="range" class="dt-slider" id="dtSlZoom" min="50" max="300" step="10" value="' + Math.round((S.zoomLevel || 1.0) * 100) + '">';
    html += '<span class="dt-slider-val" id="dtValZoom">' + Math.round((S.zoomLevel || 1.0) * 100) + '%</span></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">快捷预设</div>';
    html += '<div class="dt-radio-group">';
    var zoomPresets = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
    var zoomLabels = ['50%', '75%', '100%', '125%', '150%', '200%'];
    for (var i = 0; i < zoomPresets.length; i++) {
      html += '<div class="dt-radio' + (Math.abs((S.zoomLevel || 1.0) - zoomPresets[i]) < 0.01 ? ' dt-selected' : '') + '" data-zoom="' + zoomPresets[i] + '">' + zoomLabels[i] + '</div>';
    }
    html += '</div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label" style="font-size:11px;color:#aaa;">Ctrl+/- 缩放 | Ctrl+0 重置 | Ctrl+滚轮 缩放</div></div>';
    html += '</div>';

    // ── 2.2 字号 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🔤 文字大小</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">字体大小</div>';
    html += '<input type="range" class="dt-slider" id="dtSlFontSize" min="12" max="36" value="' + (S.fontSize || 17) + '">';
    html += '<span class="dt-slider-val" id="dtValFontSize">' + (S.fontSize || 17) + 'px</span></div>';
    html += '</div>';

    // ── 2.3 颜色 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🎨 文字颜色</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">颜色主题</div>';
    html += '<div class="dt-radio-group">';
    var themeKeys = Object.keys(COLOR_THEMES);
    for (var i = 0; i < themeKeys.length; i++) {
      var t = COLOR_THEMES[themeKeys[i]];
      html += '<div class="dt-radio' + (S.colorTheme === themeKeys[i] ? ' dt-selected' : '') + '" data-color="' + themeKeys[i] + '">' + t.label + ' ' + t.name + '</div>';
    }
    html += '</div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">自定义文字色</div>';
    html += '<input type="color" class="dt-color-picker" id="dtPickText" value="' + (S.customTextColor || '#333333') + '"></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">自定义背景色</div>';
    html += '<input type="color" class="dt-color-picker" id="dtPickBg" value="' + (S.customBgColor || '#faf8f5') + '"></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">智能变色 (30~60s自动切换)</div>';
    html += '<div class="dt-switch' + (S.smartColorEnabled ? ' dt-on' : '') + '" id="dtSwitchSmartColor"><div class="dt-switch-thumb"></div></div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">变色间隔</div>';
    html += '<select class="dt-select" id="dtSelInterval">';
    var intervals = [30, 45, 60];
    for (var i = 0; i < intervals.length; i++) {
      html += '<option value="' + intervals[i] + '"' + (S.smartColorInterval === intervals[i] ? ' selected' : '') + '>' + intervals[i] + '秒</option>';
    }
    html += '</select></div>';
    html += '</div>';

    // ── 2.4 字体 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">✒️ 字体设置</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">字体</div>';
    html += '<select class="dt-select" id="dtSelFont">';
    var fontKeys = Object.keys(FONT_FAMILIES);
    for (var i = 0; i < fontKeys.length; i++) {
      html += '<option value="' + fontKeys[i] + '"' + (S.fontFamily === fontKeys[i] ? ' selected' : '') + '>' + FONT_FAMILIES[fontKeys[i]].name + '</option>';
    }
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">代码字体模式 (等宽)</div>';
    html += '<div class="dt-switch' + (S.codeFontMode ? ' dt-on' : '') + '" id="dtSwitchCodeFont"><div class="dt-switch-thumb"></div></div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">字间距</div>';
    html += '<input type="range" class="dt-slider" id="dtSlLetterSpacing" min="0" max="8" value="' + (S.letterSpacing || 0) + '">';
    html += '<span class="dt-slider-val" id="dtValLetterSpacing">' + (S.letterSpacing || 0) + 'px</span></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">行间距</div>';
    html += '<input type="range" class="dt-slider" id="dtSlLineHeight" min="14" max="30" value="' + Math.round((S.lineHeight || 1.95) * 10) + '">';
    html += '<span class="dt-slider-val" id="dtValLineHeight">' + (S.lineHeight || 1.95) + '</span></div>';
    html += '</div>';

    // ── 2.5 菜单栏隐身 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🙈 菜单栏隐身</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">菜单栏模式</div>';
    html += '<select class="dt-select" id="dtSelMenuBar">';
    html += '<option value="show"' + (S.menuBarMode === 'show' ? ' selected' : '') + '>显示</option>';
    html += '<option value="hideText"' + (S.menuBarMode === 'hideText' ? ' selected' : '') + '>仅隐藏文字</option>';
    html += '<option value="hideAll"' + (S.menuBarMode === 'hideAll' ? ' selected' : '') + '>完全隐藏</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">窗口标题伪装</div>';
    html += '<select class="dt-select" id="dtSelTitleDisguise">';
    var titles = [
      { v: '小说阅读器', l: '小说阅读器' },
      { v: '工作报告.docx - Word', l: 'Word: 工作报告' },
      { v: 'Microsoft Excel - 工作簿1.xlsx', l: 'Excel: 工作簿' },
      { v: '代码审查 - Visual Studio Code', l: 'VS Code: 代码审查' },
      { v: '收件箱 - Outlook', l: 'Outlook: 收件箱' },
      { v: '合同文档.pdf - Adobe Acrobat', l: 'PDF: 合同文档' },
    ];
    for (var i = 0; i < titles.length; i++) {
      html += '<option value="' + titles[i].v + '"' + (S.windowTitleDisguise === titles[i].v ? ' selected' : '') + '>' + titles[i].l + '</option>';
    }
    html += '</select></div>';
    html += '</div>';

    // ── 2.6 鼠标移出隐身 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🖱️ 鼠标移出隐身</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">启用鼠标隐身</div>';
    html += '<div class="dt-switch' + (S.mouseHideEnabled ? ' dt-on' : '') + '" id="dtSwitchMouseHide"><div class="dt-switch-thumb"></div></div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">触发区域</div>';
    html += '<select class="dt-select" id="dtSelTrigger">';
    html += '<option value="window"' + (S.mouseHideTrigger === 'window' ? ' selected' : '') + '>整个窗口</option>';
    html += '<option value="content"' + (S.mouseHideTrigger === 'content' ? ' selected' : '') + '>仅阅读内容区</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">触发延迟</div>';
    html += '<select class="dt-select" id="dtSelDelay">';
    html += '<option value="0"' + (S.mouseHideDelay === 0 ? ' selected' : '') + '>立即</option>';
    html += '<option value="500"' + (S.mouseHideDelay === 500 ? ' selected' : '') + '>0.5秒</option>';
    html += '<option value="2000"' + (S.mouseHideDelay === 2000 ? ' selected' : '') + '>2秒</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">恢复方式</div>';
    html += '<select class="dt-select" id="dtSelRestore">';
    html += '<option value="auto"' + (S.mouseHideRestore === 'auto' ? ' selected' : '') + '>鼠标移回自动恢复</option>';
    html += '<option value="click"' + (S.mouseHideRestore === 'click' ? ' selected' : '') + '>需点击任务栏恢复</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">灵敏度</div>';
    html += '<select class="dt-select" id="dtSelSensitivity">';
    html += '<option value="high"' + (S.mouseHideSensitivity === 'high' ? ' selected' : '') + '>高 (边缘即触发)</option>';
    html += '<option value="medium"' + (S.mouseHideSensitivity === 'medium' ? ' selected' : '') + '>中</option>';
    html += '<option value="low"' + (S.mouseHideSensitivity === 'low' ? ' selected' : '') + '>低 (移出较远)</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">隐身时透明度</div>';
    html += '<div class="dt-radio-group">';
    html += '<div class="dt-radio' + (S.mouseHideOpacity === 0.0 ? ' dt-selected' : '') + '" data-mhopacity="0">完全隐身</div>';
    html += '<div class="dt-radio' + (S.mouseHideOpacity === 0.15 ? ' dt-selected' : '') + '" data-mhopacity="0.15">近乎隐身</div>';
    html += '<div class="dt-radio' + (S.mouseHideOpacity === 0.3 ? ' dt-selected' : '') + '" data-mhopacity="0.3">微透明</div>';
    html += '<div class="dt-radio' + (S.mouseHideOpacity === 0.65 ? ' dt-selected' : '') + '" data-mhopacity="0.65">半透明</div>';
    html += '</div></div>';
    html += '</div>';

    // ── 2.7 钉屏 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">📌 钉屏设置</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">置顶模式</div>';
    html += '<select class="dt-select" id="dtSelPinMode">';
    html += '<option value="none"' + (S.pinMode === 'none' ? ' selected' : '') + '>不置顶</option>';
    html += '<option value="always"' + (S.pinMode === 'always' ? ' selected' : '') + '>始终置顶</option>';
    html += '<option value="activity"' + (S.pinMode === 'activity' ? ' selected' : '') + '>仅在活动时置顶</option>';
    html += '</select></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">鼠标穿透模式 (仅观看)</div>';
    html += '<div class="dt-switch' + (S.mousePassthrough ? ' dt-on' : '') + '" id="dtSwitchPassthrough"><div class="dt-switch-thumb"></div></div></div>';
    html += '</div>';

    // ── 2.8 老板键 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🏃 老板键设置</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">触发行为</div>';
    html += '<select class="dt-select" id="dtSelBossAction">';
    html += '<option value="hide"' + (S.bossAction === 'hide' ? ' selected' : '') + '>隐藏窗口</option>';
    html += '<option value="minimize"' + (S.bossAction === 'minimize' ? ' selected' : '') + '>最小化到托盘</option>';
    html += '<option value="disguise"' + (S.bossAction === 'disguise' ? ' selected' : '') + '>切换至伪装界面</option>';
    html += '<option value="emergency"' + (S.bossAction === 'emergency' ? ' selected' : '') + '>紧急模式 (清除痕迹)</option>';
    html += '</select></div>';
    html += '</div>';

    // ── 界面 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">🖥️ 界面</div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">自动隐藏工具栏</div>';
    html += '<div class="dt-switch' + (S.autoHideToolbar ? ' dt-on' : '') + '" id="dtSwitchAutoHide"><div class="dt-switch-thumb"></div></div></div>';
    html += '<div class="dt-settings-row"><div class="dt-settings-label">显示快捷键提示</div>';
    html += '<div class="dt-switch' + (S.badgeVisible ? ' dt-on' : '') + '" id="dtSwitchBadge"><div class="dt-switch-thumb"></div></div></div>';
    html += '</div>';

    // ── 2.9 窗口大小 ──
    var curW = S.windowWidth || 900;
    var curH = S.windowHeight || 680;
    var curPreset = S.windowPreset || 'standard';
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">📐 窗口大小</div>';
    // 预设尺寸
    html += '<div class="dt-settings-row"><div class="dt-settings-label">预设尺寸</div>';
    html += '<div class="dt-radio-group" id="dtWindowPresets">';
    var winPresets = [
      { key: 'compact',  label: '紧凑',  w: 720,  h: 520 },
      { key: 'standard', label: '标准',  w: 900,  h: 680 },
      { key: 'large',    label: '宽屏',  w: 1100, h: 780 },
      { key: 'wide',     label: '超宽',  w: 1280, h: 800 },
      { key: 'tall',     label: '竖屏',  w: 800,  h: 900 },
    ];
    for (var i = 0; i < winPresets.length; i++) {
      var p = winPresets[i];
      var isSel = (curPreset === p.key);
      html += '<div class="dt-radio' + (isSel ? ' dt-selected' : '') + '" data-winpreset="' + p.key + '" title="' + p.w + '×' + p.h + '">' + p.label + '</div>';
    }
    html += '</div></div>';
    // 当前尺寸显示
    html += '<div class="dt-settings-row"><div class="dt-settings-label" style="color:#aaa;font-size:12px;">当前尺寸 (拖拽窗口边缘可调整，自动记录)</div>';
    html += '<span id="dtCurWindowSize" style="font-size:12px;color:#888;flex-shrink:0;">' + curW + '×' + curH + '</span></div>';
    // 自定义宽度
    html += '<div class="dt-settings-row"><div class="dt-settings-label">自定义宽度</div>';
    html += '<input type="range" class="dt-slider" id="dtSlWinWidth" min="600" max="1920" step="20" value="' + curW + '">';
    html += '<span class="dt-slider-val" id="dtValWinWidth">' + curW + 'px</span></div>';
    // 自定义高度
    html += '<div class="dt-settings-row"><div class="dt-settings-label">自定义高度</div>';
    html += '<input type="range" class="dt-slider" id="dtSlWinHeight" min="400" max="1200" step="20" value="' + curH + '">';
    html += '<span class="dt-slider-val" id="dtValWinHeight">' + curH + 'px</span></div>';
    // 操作按钮行
    html += '<div class="dt-settings-row" style="gap:8px;justify-content:flex-start;">';
    html += '<button class="dt-btn" id="dtBtnApplySize">应用自定义</button>';
    html += '<button class="dt-btn" id="dtBtnCenterWin">窗口居中</button>';
    html += '<button class="dt-btn" id="dtBtnResetSize" style="color:#e55;">重置默认</button>';
    html += '</div>';
    html += '</div>';

    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">⌨️ 快捷键</div>';
    var shortcuts = [
      ['Esc', '紧急隐藏'], ['Ctrl+H', '切换颜色主题'], ['Ctrl+T', '切换透明度'],
      ['Ctrl+/-', '页面缩放'], ['Ctrl+0', '重置缩放'], ['Ctrl+Shift+/-', '调整字号'],
      ['Ctrl+M', '菜单栏隐身'], ['Ctrl+P', '钉屏开关'],
      ['Ctrl+→/←', '上下章节'], ['Ctrl+B', '添加书签'], ['F11', '全屏'],
      ['Alt+D', '伪装模式'], ['Alt+`', '老板键'],
    ];
    for (var i = 0; i < shortcuts.length; i++) {
      html += '<div class="dt-settings-row"><div class="dt-settings-label">' + shortcuts[i][0] + '</div><div class="dt-settings-desc" style="flex:none;width:auto;margin:0;">' + shortcuts[i][1] + '</div></div>';
    }
    html += '</div>';

    // ── 配置管理 ──
    html += '<div class="dt-settings-group">';
    html += '<div class="dt-settings-group-title">📦 配置管理</div>';
    html += '<div class="dt-settings-row" style="gap:8px;justify-content:flex-start;">';
    html += '<button class="dt-btn" id="dtBtnExport">导出配置</button>';
    html += '<button class="dt-btn" id="dtBtnImport">导入配置</button>';
    html += '<button class="dt-btn" id="dtBtnReset" style="color:#e55;">重置默认</button>';
    html += '</div></div>';

    html += '</div></div>';
    settingsOverlay.innerHTML = html;
    bindSettingsEvents();
  }

  function bindSettingsEvents() {
    // 关闭
    var closeBtn = document.getElementById('dtSettingsClose');
    if (closeBtn) closeBtn.addEventListener('click', closeSettings);
    settingsOverlay.onclick = function(e) { if (e.target === settingsOverlay) closeSettings(); };

    // ── 透明度滑块 ──
    bindSlider('dtSlOpacity', 'dtValOpacity', function(val) {
      var opacity = val / 100;
      S.opacity = opacity;
      window.electronAPI && window.electronAPI.setOpacity(opacity);
      window.electronAPI && window.electronAPI.updateSetting('opacity', opacity);
      return val + '%';
    });

    // ── 缩放滑块 ──
    bindSlider('dtSlZoom', 'dtValZoom', function(val) {
      var zoomFactor = val / 100;
      S.zoomLevel = zoomFactor;
      window.electronAPI && window.electronAPI.setZoom(zoomFactor);
      window.electronAPI && window.electronAPI.updateSetting('zoomLevel', zoomFactor);
      return val + '%';
    });

    // ── 缩放预设 ──
    bindRadios('[data-zoom]', function(el) {
      var zoomFactor = parseFloat(el.getAttribute('data-zoom'));
      S.zoomLevel = zoomFactor;
      window.electronAPI && window.electronAPI.setZoom(zoomFactor);
      window.electronAPI && window.electronAPI.updateSetting('zoomLevel', zoomFactor);
      // 同步滑块
      var sl = document.getElementById('dtSlZoom');
      var vl = document.getElementById('dtValZoom');
      if (sl) sl.value = Math.round(zoomFactor * 100);
      if (vl) vl.textContent = Math.round(zoomFactor * 100) + '%';
    });

    // ── 透明度预设 ──
    bindRadios('[data-preset]', function(el) {
      var idx = parseInt(el.getAttribute('data-preset'));
      var presets = S.opacityPresets || [1.0, 0.6, 0.3, 0.15];
      S.opacityPresetIndex = idx;
      S.opacity = presets[idx];
      window.electronAPI && window.electronAPI.setOpacity(presets[idx]);
      window.electronAPI && window.electronAPI.updateSetting('opacityPresetIndex', idx);
      window.electronAPI && window.electronAPI.updateSetting('opacity', presets[idx]);
      // 更新滑块
      var sl = document.getElementById('dtSlOpacity');
      var vl = document.getElementById('dtValOpacity');
      if (sl) sl.value = Math.round(presets[idx] * 100);
      if (vl) vl.textContent = Math.round(presets[idx] * 100) + '%';
    });

    // ── 字号滑块 ──
    bindSlider('dtSlFontSize', 'dtValFontSize', function(val) {
      S.fontSize = val;
      window.electronAPI && window.electronAPI.updateSetting('fontSize', val);
      applyFontSettings();
      return val + 'px';
    });

    // ── 颜色主题 ──
    bindRadios('[data-color]', function(el) {
      var key = el.getAttribute('data-color');
      S.colorTheme = key;
      applyColorTheme(key);
      window.electronAPI && window.electronAPI.updateSetting('colorTheme', key);
    });

    // ── 自定义颜色 ──
    var pickText = document.getElementById('dtPickText');
    if (pickText) pickText.addEventListener('input', function() {
      S.customTextColor = this.value;
      window.electronAPI && window.electronAPI.updateSetting('customTextColor', this.value);
    });

    var pickBg = document.getElementById('dtPickBg');
    if (pickBg) pickBg.addEventListener('input', function() {
      S.customBgColor = this.value;
      window.electronAPI && window.electronAPI.updateSetting('customBgColor', this.value);
    });

    // ── 智能变色 ──
    bindSwitch('dtSwitchSmartColor', function(on) {
      S.smartColorEnabled = on;
      window.electronAPI && window.electronAPI.updateSetting('smartColorEnabled', on);
      if (on) startSmartColor(); else stopSmartColor();
    });

    // ── 变色间隔 ──
    var selInterval = document.getElementById('dtSelInterval');
    if (selInterval) selInterval.addEventListener('change', function() {
      S.smartColorInterval = parseInt(this.value);
      window.electronAPI && window.electronAPI.updateSetting('smartColorInterval', S.smartColorInterval);
      if (S.smartColorEnabled) { stopSmartColor(); startSmartColor(); }
    });

    // ── 字体 ──
    var selFont = document.getElementById('dtSelFont');
    if (selFont) selFont.addEventListener('change', function() {
      S.fontFamily = this.value;
      window.electronAPI && window.electronAPI.updateSetting('fontFamily', this.value);
      applyFontSettings();
    });

    // ── 代码字体 ──
    bindSwitch('dtSwitchCodeFont', function(on) {
      S.codeFontMode = on;
      window.electronAPI && window.electronAPI.updateSetting('codeFontMode', on);
      applyFontSettings();
    });

    // ── 字间距 ──
    bindSlider('dtSlLetterSpacing', 'dtValLetterSpacing', function(val) {
      S.letterSpacing = val;
      window.electronAPI && window.electronAPI.updateSetting('letterSpacing', val);
      applyFontSettings();
      return val + 'px';
    });

    // ── 行间距 ──
    bindSlider('dtSlLineHeight', 'dtValLineHeight', function(val) {
      var lh = val / 10;
      S.lineHeight = lh;
      window.electronAPI && window.electronAPI.updateSetting('lineHeight', lh);
      applyFontSettings();
      return lh;
    });

    // ── 菜单栏模式 ──
    var selMenuBar = document.getElementById('dtSelMenuBar');
    if (selMenuBar) selMenuBar.addEventListener('change', function() {
      S.menuBarMode = this.value;
      window.electronAPI && window.electronAPI.updateSetting('menuBarMode', this.value);
    });

    // ── 窗口标题伪装 ──
    var selTitleDisguise = document.getElementById('dtSelTitleDisguise');
    if (selTitleDisguise) selTitleDisguise.addEventListener('change', function() {
      S.windowTitleDisguise = this.value;
      window.electronAPI && window.electronAPI.updateSetting('windowTitleDisguise', this.value);
    });

    // ── 鼠标隐身开关 ──
    bindSwitch('dtSwitchMouseHide', function(on) {
      S.mouseHideEnabled = on;
      window.electronAPI && window.electronAPI.updateSetting('mouseHideEnabled', on);
    });

    // ── 触发区域 ──
    bindSelect('dtSelTrigger', 'mouseHideTrigger');
    bindSelect('dtSelDelay', 'mouseHideDelay', true);
    bindSelect('dtSelRestore', 'mouseHideRestore');
    bindSelect('dtSelSensitivity', 'mouseHideSensitivity');

    // ── 隐身透明度选项 ──
    bindRadios('[data-mhopacity]', function(el) {
      var val = parseFloat(el.getAttribute('data-mhopacity'));
      S.mouseHideOpacity = val;
      window.electronAPI && window.electronAPI.updateSetting('mouseHideOpacity', val);
    });

    // ── 钉屏模式 ──
    var selPinMode = document.getElementById('dtSelPinMode');
    if (selPinMode) selPinMode.addEventListener('change', function() {
      S.pinMode = this.value;
      window.electronAPI && window.electronAPI.updateSetting('pinMode', this.value);
      window.electronAPI && window.electronAPI.setAlwaysOnTop(this.value === 'always');
    });

    // ── 鼠标穿透 ──
    bindSwitch('dtSwitchPassthrough', function(on) {
      S.mousePassthrough = on;
      window.electronAPI && window.electronAPI.updateSetting('mousePassthrough', on);
      window.electronAPI && window.electronAPI.setIgnoreMouse(on);
    });

    // ── 老板键行为 ──
    bindSelect('dtSelBossAction', 'bossAction');

    // ── 界面开关 ──
    bindSwitch('dtSwitchAutoHide', function(on) {
      S.autoHideToolbar = on;
      window.electronAPI && window.electronAPI.updateSetting('autoHideToolbar', on);
    });

    bindSwitch('dtSwitchBadge', function(on) {
      S.badgeVisible = on;
      window.electronAPI && window.electronAPI.updateSetting('badgeVisible', on);
      badge.classList.toggle('dt-badge-off', !on);
    });

    // ── 窗口大小：预设尺寸 ──
    bindRadios('[data-winpreset]', function(el) {
      var key = el.getAttribute('data-winpreset');
      S.windowPreset = key;
      window.electronAPI && window.electronAPI.setWindowPreset(key);
      // 同步滑块到对应预设的值
      var presetMap = { compact:{w:720,h:520}, standard:{w:900,h:680}, large:{w:1100,h:780}, wide:{w:1280,h:800}, tall:{w:800,h:900} };
      if (presetMap[key]) {
        S.windowWidth  = presetMap[key].w;
        S.windowHeight = presetMap[key].h;
        var slW = document.getElementById('dtSlWinWidth');
        var slH = document.getElementById('dtSlWinHeight');
        var vlW = document.getElementById('dtValWinWidth');
        var vlH = document.getElementById('dtValWinHeight');
        var cur = document.getElementById('dtCurWindowSize');
        if (slW) slW.value = presetMap[key].w;
        if (slH) slH.value = presetMap[key].h;
        if (vlW) vlW.textContent = presetMap[key].w + 'px';
        if (vlH) vlH.textContent = presetMap[key].h + 'px';
        if (cur) cur.textContent = presetMap[key].w + '×' + presetMap[key].h;
      }
    });

    // ── 窗口大小：宽度滑块（实时预览，松开后应用） ──
    (function() {
      var slW = document.getElementById('dtSlWinWidth');
      var vlW = document.getElementById('dtValWinWidth');
      if (!slW) return;
      slW.addEventListener('input', function() {
        var val = parseInt(this.value);
        S.windowWidth = val;
        if (vlW) vlW.textContent = val + 'px';
        // 取消所有预设高亮，切为自定义
        S.windowPreset = 'custom';
        var radios = settingsOverlay.querySelectorAll('[data-winpreset]');
        for (var i = 0; i < radios.length; i++) radios[i].classList.remove('dt-selected');
      });
    })();

    // ── 窗口大小：高度滑块（实时预览，松开后应用） ──
    (function() {
      var slH = document.getElementById('dtSlWinHeight');
      var vlH = document.getElementById('dtValWinHeight');
      if (!slH) return;
      slH.addEventListener('input', function() {
        var val = parseInt(this.value);
        S.windowHeight = val;
        if (vlH) vlH.textContent = val + 'px';
        S.windowPreset = 'custom';
        var radios = settingsOverlay.querySelectorAll('[data-winpreset]');
        for (var i = 0; i < radios.length; i++) radios[i].classList.remove('dt-selected');
      });
    })();

    // ── 窗口大小：应用自定义按钮 ──
    var btnApplySize = document.getElementById('dtBtnApplySize');
    if (btnApplySize) btnApplySize.addEventListener('click', function() {
      var w = S.windowWidth || 900;
      var h = S.windowHeight || 680;
      window.electronAPI && window.electronAPI.setWindowSize(w, h);
      var cur = document.getElementById('dtCurWindowSize');
      if (cur) cur.textContent = w + '×' + h;
    });

    // ── 窗口居中按钮 ──
    var btnCenterWin = document.getElementById('dtBtnCenterWin');
    if (btnCenterWin) btnCenterWin.addEventListener('click', function() {
      window.electronAPI && window.electronAPI.centerWindow();
    });

    // ── 重置窗口大小按钮 ──
    var btnResetSize = document.getElementById('dtBtnResetSize');
    if (btnResetSize) btnResetSize.addEventListener('click', function() {
      window.electronAPI && window.electronAPI.resetWindowSize();
      S.windowWidth = 900;
      S.windowHeight = 680;
      S.windowPreset = 'standard';
      var slW = document.getElementById('dtSlWinWidth');
      var slH = document.getElementById('dtSlWinHeight');
      var vlW = document.getElementById('dtValWinWidth');
      var vlH = document.getElementById('dtValWinHeight');
      var cur = document.getElementById('dtCurWindowSize');
      if (slW) slW.value = 900;
      if (slH) slH.value = 680;
      if (vlW) vlW.textContent = '900px';
      if (vlH) vlH.textContent = '680px';
      if (cur) cur.textContent = '900×680';
      // 高亮标准预设
      var radios = settingsOverlay.querySelectorAll('[data-winpreset]');
      for (var i = 0; i < radios.length; i++) {
        radios[i].classList.toggle('dt-selected', radios[i].getAttribute('data-winpreset') === 'standard');
      }
    });

    // ── 配置管理 ──
    var btnExport = document.getElementById('dtBtnExport');
    if (btnExport) btnExport.addEventListener('click', function() {
      window.electronAPI && window.electronAPI.exportSettings();
    });

    var btnImport = document.getElementById('dtBtnImport');
    if (btnImport) btnImport.addEventListener('click', function() {
      window.electronAPI && window.electronAPI.importSettings();
    });

    var btnReset = document.getElementById('dtBtnReset');
    if (btnReset) btnReset.addEventListener('click', function() {
      if (confirm('确定要重置所有设置吗？')) {
        window.electronAPI && window.electronAPI.updateSetting('__reset__', true);
        closeSettings();
      }
    });
  }

  // ===== 通用绑定工具 =====
  function bindSlider(sliderId, valId, handler) {
    var sl = document.getElementById(sliderId);
    var vl = document.getElementById(valId);
    if (!sl) return;
    sl.addEventListener('input', function() {
      var val = parseInt(this.value);
      var text = handler(val);
      if (vl) vl.textContent = text;
    });
  }

  function bindSwitch(id, handler) {
    var el = document.getElementById(id);
    if (!el) return;
    el.onclick = function(e) {
      e.stopPropagation();
      var isOn = this.classList.contains('dt-on');
      this.classList.toggle('dt-on', !isOn);
      handler(!isOn);
    };
  }

  function bindRadios(selector, handler) {
    var radios = settingsOverlay.querySelectorAll(selector);
    for (var i = 0; i < radios.length; i++) {
      radios[i].onclick = (function(r) {
        return function(e) {
          e.stopPropagation();
          for (var j = 0; j < radios.length; j++) radios[j].classList.remove('dt-selected');
          r.classList.add('dt-selected');
          handler(r);
        };
      })(radios[i]);
    }
  }

  function bindSelect(id, settingKey, isNumber) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', function() {
      var val = isNumber ? parseInt(this.value) : this.value;
      S[settingKey] = val;
      window.electronAPI && window.electronAPI.updateSetting(settingKey, val);
    });
  }

  // ===== 11. 鼠标离开/进入（所有页面生效） =====
  var toolbarHideTimer = null;

  document.addEventListener('mouseleave', function(e) {
    // 判断鼠标是否真正离开窗口（而不是移到原生菜单栏）
    // 原生菜单栏在 webContents 上方，鼠标移入时 clientY 会是负值
    // 给顶部留 2px 缓冲（cy < -2），避免边缘像素误触发
    var cx = e.clientX, cy = e.clientY;
    var leftEdge   = cx < -2;
    var rightEdge  = cx > window.innerWidth + 2;
    var bottomEdge = cy > window.innerHeight + 2;
    var topEdge    = cy < -2;   // 只有 < -2 才算真正离开顶部（不是移入菜单栏）

    var isReallyLeft = leftEdge || rightEdge || bottomEdge || topEdge;

    if (S.mouseHideEnabled && isReallyLeft) {
      window.electronAPI && window.electronAPI.mouseLeft();
    }
    if (S.autoHideToolbar) {
      clearTimeout(toolbarHideTimer);
      toolbarHideTimer = setTimeout(function() {
        toolbar.classList.add('dt-hidden');
        if (S.badgeVisible) badge.classList.add('dt-hidden');
      }, 300);
    }
  });

  document.addEventListener('mouseenter', function() {
    if (S.mouseHideEnabled) {
      window.electronAPI && window.electronAPI.mouseEntered();
    }
    toolbar.classList.remove('dt-hidden');
    badge.classList.remove('dt-hidden');
    clearTimeout(toolbarHideTimer);
  });

  document.addEventListener('mousemove', function() {
    toolbar.classList.remove('dt-hidden');
    badge.classList.remove('dt-hidden');
    clearTimeout(toolbarHideTimer);
    if (S.autoHideToolbar) {
      toolbarHideTimer = setTimeout(function() {
        if (!panelOpen) {
          toolbar.classList.add('dt-hidden');
          if (S.badgeVisible) badge.classList.add('dt-hidden');
        }
      }, 3000);
    }
  });

  // ===== 12. 键盘快捷键 =====
  document.addEventListener('keydown', function(e) {
    // Ctrl+T 透明度切换
    if (e.ctrlKey && e.key === 't') { e.preventDefault(); cycleOpacity(); return; }
    // Ctrl+H 颜色主题切换
    if (e.ctrlKey && e.key === 'h') { e.preventDefault(); cycleColorTheme(); return; }
    // Ctrl+P 钉屏切换
    if (e.ctrlKey && e.key === 'p') { e.preventDefault(); togglePin(); return; }
    // Ctrl+M 菜单栏切换（通知主进程）
    if (e.ctrlKey && e.key === 'm') { e.preventDefault(); window.electronAPI && window.electronAPI.updateSetting('menuBarMode', S.menuBarMode === 'show' ? 'hideAll' : 'show'); return; }
    // Ctrl+B 书签
    if (e.ctrlKey && e.key === 'b') { e.preventDefault(); addBookmark(); return; }
    // Ctrl+, 设置
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); openSettings(); return; }
    // Ctrl++ / Ctrl+- 页面缩放
    if (e.ctrlKey && !e.shiftKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      window.electronAPI && window.electronAPI.zoomIn();
      return;
    }
    if (e.ctrlKey && !e.shiftKey && e.key === '-') {
      e.preventDefault();
      window.electronAPI && window.electronAPI.zoomOut();
      return;
    }
    // Ctrl+0 重置缩放
    if (e.ctrlKey && e.key === '0') {
      e.preventDefault();
      window.electronAPI && window.electronAPI.zoomReset();
      return;
    }
    // Ctrl+Shift++ / Ctrl+Shift+- 调整字号（原 Ctrl+/- 功能）
    if (e.ctrlKey && e.shiftKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      S.fontSize = Math.min(36, (S.fontSize || 17) + 1);
      applyFontSettings();
      window.electronAPI && window.electronAPI.updateSetting('fontSize', S.fontSize);
      showZoomIndicator('字号: ' + S.fontSize + 'px');
      return;
    }
    if (e.ctrlKey && e.shiftKey && e.key === '_') {
      e.preventDefault();
      S.fontSize = Math.max(12, (S.fontSize || 17) - 1);
      applyFontSettings();
      window.electronAPI && window.electronAPI.updateSetting('fontSize', S.fontSize);
      showZoomIndicator('字号: ' + S.fontSize + 'px');
      return;
    }
    // Ctrl+滚轮 调字号
    // (在 wheel 事件中处理)

    // F11 全屏
    if (e.key === 'F11') {
      e.preventDefault();
      window.electronAPI && window.electronAPI.toggleFullscreen();
    }
    // Esc
    if (e.key === 'Escape') {
      var overlay = document.getElementById('dtSettingsOverlay');
      if (overlay && overlay.classList.contains('dt-show')) { closeSettings(); return; }
      if (panelOpen) { panelOpen = false; panel.classList.remove('dt-show'); }
      else if (window.electronAPI) { window.electronAPI.onEscape(); }
    }
  });

  // Ctrl+滚轮 页面缩放
  document.addEventListener('wheel', function(e) {
    if (e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      if (e.deltaY < 0) {
        window.electronAPI && window.electronAPI.zoomIn();
      } else {
        window.electronAPI && window.electronAPI.zoomOut();
      }
      return;
    }
    // Ctrl+Shift+滚轮 调字号
    if (e.ctrlKey && e.shiftKey) {
      e.preventDefault();
      if (e.deltaY < 0) {
        S.fontSize = Math.min(36, (S.fontSize || 17) + 1);
      } else {
        S.fontSize = Math.max(12, (S.fontSize || 17) - 1);
      }
      applyFontSettings();
      window.electronAPI && window.electronAPI.updateSetting('fontSize', S.fontSize);
      showZoomIndicator('字号: ' + S.fontSize + 'px');
    }
  }, { passive: false });

  // ===== 13. Electron 环境标记 =====
  if (window.electronAPI) {
    document.body.setAttribute('data-desktop-mode', 'true');
  }

  // ===== 13.5 章节页主题覆盖 =====
  // 章节页自带的 JS 会用 document.body.className = 'theme-night' 来切换主题
  // 这会覆盖 inject.js 添加的所有 CSS 类（如 dt-theme-night）
  // 解决方案：覆盖章节页自带的 applyTheme 函数，改用 classList 操作
  if (isChapterPage && typeof window.applyTheme === 'function') {
    // 如果章节页的 applyTheme 已经定义，用我们的版本替换
  }
  // 更重要的是：监听 body 的 class 变化，确保 dt-theme 类不被意外移除
  var _lastThemeKey = S.colorTheme || 'default';
  var _classObserver = null;
  if (typeof MutationObserver !== 'undefined') {
    _classObserver = new MutationObserver(function(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        if (mutations[i].type === 'attributes' && mutations[i].attributeName === 'class') {
          // 章节页 JS 可能用 className=xxx 覆盖了我们的 dt-theme 类
          // 检查并恢复
          var body = document.body;
          if (_lastThemeKey === 'codeDark' && !body.classList.contains('dt-theme-night')) {
            body.classList.add('dt-theme-night');
          } else if (_lastThemeKey === 'pdfYellow' && !body.classList.contains('dt-theme-sepia')) {
            body.classList.add('dt-theme-sepia');
          }
        }
      }
    });
    _classObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  // ===== 14. 伪装状态同步 =====
  window.__updateDisguiseLabel = function(mode) {
    var label = document.getElementById('dtDisguiseLabel');
    if (!label) return;
    var names = ['伪装模式', '当前: Excel', '当前: Word', '当前: VS Code', '当前: Outlook', '当前: PDF', '当前: 终端'];
    label.textContent = names[mode] || '伪装模式';
    var item = document.getElementById('dtDisguiseBtn');
    if (item) item.classList.toggle('dt-active', mode > 0);
  };

  // ===== 15. 设置从前端更新 =====
  window.__updateSettings = function(newSettings) {
    if (!newSettings) return;
    var oldZoom = S.zoomLevel || 1.0;
    S = newSettings;
    applyColorTheme(S.colorTheme || 'default');
    applyFontSettings();
    badge.classList.toggle('dt-badge-off', !S.badgeVisible);
    if (S.smartColorEnabled) { stopSmartColor(); startSmartColor(); }
    else { stopSmartColor(); }
    var pinLabel = document.getElementById('dtPinLabel');
    if (pinLabel) pinLabel.textContent = S.pinMode === 'none' ? '钉屏置顶' : '钉屏: 开';
    // 缩放级别变化时显示指示器
    var newZoom = S.zoomLevel || 1.0;
    if (Math.abs(newZoom - oldZoom) > 0.01) {
      showZoomIndicator();
    }
    // 同步设置面板中的窗口尺寸显示（若面板已打开）
    var curSizeEl = document.getElementById('dtCurWindowSize');
    if (curSizeEl) {
      curSizeEl.textContent = (S.windowWidth || 900) + '×' + (S.windowHeight || 680);
    }
  };

  // ===== 16. 主进程命令 =====
  window.__handleCommand = function(cmd) {
    if (cmd === 'openSettings') openSettings();
  };

  // ===== 17. 紧急模式清除 =====
  window.__emergencyWipe = function() {
    // 清除本地存储中的阅读记录
    var keys = [];
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i);
      if (key && key.indexOf('novel_pos_') === 0) keys.push(key);
    }
    for (var i = 0; i < keys.length; i++) localStorage.removeItem(keys[i]);
  };

  // ===== 18. 初始自动隐藏工具栏 =====
  if (S.autoHideToolbar) {
    toolbarHideTimer = setTimeout(function() {
      if (!panelOpen) {
        toolbar.classList.add('dt-hidden');
        if (S.badgeVisible) badge.classList.add('dt-hidden');
      }
    }, 3000);
  }

  // ===== 19. 阅读统计 =====
  var readStartTime = Date.now();
  var contentEl = document.getElementById('mainContent');

  window.addEventListener('beforeunload', function() {
    if (!S.readingStats || !contentEl) return;
    var elapsed = Math.round((Date.now() - readStartTime) / 1000);
    var charCount = (contentEl.textContent || '').length;
    var stats = JSON.parse(localStorage.getItem('novel_reading_stats') || '{}');
    stats.totalTime = (stats.totalTime || 0) + elapsed;
    stats.totalChars = (stats.totalChars || 0) + charCount;
    stats.lastRead = Date.now();
    localStorage.setItem('novel_reading_stats', JSON.stringify(stats));
  });
})();
