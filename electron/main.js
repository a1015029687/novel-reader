// ============================================================
//  main.js  —  Electron 主进程 v4（全功能迭代版）
//  功能：透明度/字体/颜色/菜单栏隐身/鼠标隐身/钉屏/老板键/
//        6种伪装模板/阅读进度书签/统一配置面板/完整快捷键
// ============================================================

const electron = require('electron');
const { app, BrowserWindow, globalShortcut, Tray, Menu, nativeImage, dialog, shell, screen: electronScreen } = electron;
const ipcMain = electron.ipcMain;
const path    = require('node:path');
const { spawn, execSync } = require('node:child_process');
const http    = require('node:http');
const fs      = require('node:fs');
const os      = require('node:os');
const Store   = require('electron-store');

const store = new Store();

// ── 配置 ──────────────────────────────────────────────────────
const DJANGO_PORT = 18345;
const DJANGO_URL  = `http://127.0.0.1:${DJANGO_PORT}/`;

// ── 运行时状态 ────────────────────────────────────────────────
let disguiseMode   = 0;    // 0=正常,1=Excel,2=Word,3=VSCode,4=Outlook,5=PDF,6=Terminal
let mainWindow     = null;
let tray           = null;
let djangoProc    = null;
let isBossHidden   = false;
let prevBounds    = null;
let menuBarVisible = true;
let isPinned       = false;
let mouseHideTimer   = null;
let mouseWatchTimer  = null;   // 用于原生鼠标位置轮询的定时器
let mouseIsOutside   = false;  // 记录鼠标当前是否在窗口外

// ── 设置默认值 ────────────────────────────────────────────────
const DEFAULT_SETTINGS = {
  // 2.1 透明度
  opacity:              1.0,         // 当前窗口透明度 (0.1~1.0)
  opacityPresets:       [1.0, 0.6, 0.3, 0.15], // 预设档位
  opacityPresetIndex:   0,           // 当前预设索引

  // 2.2 文字大小
  fontSize:             17,          // 12~36px

  // 2.3 文字颜色
  colorTheme:           'default',   // default/codeDark/pdfYellow/wordWhite/mailGray/eyeGreen
  customTextColor:      '#333333',
  customBgColor:        '#faf8f5',
  smartColorEnabled:   false,        // 智能变色
  smartColorInterval:   45,          // 30~60秒

  // 2.4 字体
  fontFamily:           'default',   // default/songti/fangsong/yahei/consolas/courier
  codeFontMode:         false,       // 代码字体模式
  letterSpacing:        0,           // 字间距 px
  lineHeight:           1.95,        // 行间距

  // 2.5 菜单栏隐身
  menuBarMode:          'show',      // show/hideText/hideAll
  windowTitleDisguise:  '小说阅读器', // 窗口标题伪装
  taskbarIconDisguise:  'default',   // default/word/excel/vscode

  // 2.6 鼠标移出隐身
  mouseHideEnabled:     false,       // 默认关闭，避免移到菜单栏时意外隐身
  mouseHideTrigger:     'window',    // window/content
  mouseHideDelay:       500,         // 0/500/2000 ms，默认500ms避免误触
  mouseHideRestore:     'auto',      // auto/click
  mouseHideSensitivity: 'medium',    // high/medium/low
  mouseHideOpacity:     0.15,        // 隐身时透明度，默认近乎隐身而非完全透明

  // 2.7 钉屏
  pinMode:              'none',      // none/always/activity/followMouse
  mousePassthrough:     false,       // 穿透模式

  // 2.8 老板键
  bossKey:              'Alt+`',
  bossAction:           'hide',      // hide/minimize/disguise/emergency

  // 界面
  autoHideToolbar:      true,
  badgeVisible:         true,
  readingStats:         true,        // 显示阅读统计
  zoomLevel:            1.0,         // 页面缩放级别 (0.5~3.0)
  zoomStep:             0.1,        // 每次缩放步进

  // 2.9 窗口大小
  windowPreset:         'default',   // default/compact/standard/large/fullscreen/custom
  windowWidth:          900,         // 自定义宽度
  windowHeight:         680,         // 自定义高度
};

function getSettings() {
  const saved = store.get('settings', {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

function saveSettings(settings) {
  store.set('settings', settings);
}

// ── 安全日志 ──────────────────────────────────────────────────
const logDir = path.join(os.homedir(), '.novel-reader-logs');
try { fs.mkdirSync(logDir, { recursive: true }); } catch (_) {}
const logFile = path.join(logDir, 'main.log');

function safeLog(...args) {
  try {
    const ts = new Date().toISOString().substr(11, 8);
    const line = '[' + ts + ' LOG] ' + args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ') + '\n';
    fs.appendFileSync(logFile, line);
  } catch (_) {}
}
function safeErr(...args) {
  try {
    const ts = new Date().toISOString().substr(11, 8);
    const line = '[' + ts + ' ERR] ' + args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ') + '\n';
    fs.appendFileSync(logFile, line);
  } catch (_) {}
}

// ── 全局异常捕获 ──────────────────────────────────────────────
process.on('uncaughtException', (err) => { safeErr('uncaughtException:', err.message, err.stack || ''); });
process.on('unhandledRejection', (reason) => { safeErr('unhandledRejection:', String(reason)); });

// ─────────────────────────────────────────────────────────────
//  1. 启动 Django
// ─────────────────────────────────────────────────────────────
function findPython() {
  const candidates = [
    path.join(process.resourcesPath, 'python', 'python.exe'),
    path.join(process.resourcesPath, 'django_app', '.venv', 'Scripts', 'python.exe'),
    'C:\\Users\\admin\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe',
    'python', 'python3',
  ];
  for (const p of candidates) {
    try { execSync('"' + p + '" --version', { stdio: 'ignore' }); return p; }
    catch (_) { continue; }
  }
  return 'python';
}

function getDjangoDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'django_app')
    : path.join(__dirname, '..');
}

function startDjango() {
  const python    = findPython();
  const djangoDir = getDjangoDir();
  const manage    = path.join(djangoDir, 'manage.py');
  safeLog('Starting Django:', python, manage, 'port', DJANGO_PORT);
  try {
    djangoProc = spawn(python, [manage, 'runserver', '0.0.0.0:' + DJANGO_PORT, '--noreload'], {
      cwd: djangoDir, stdio: 'pipe', env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    if (djangoProc && djangoProc.stdout) {
      djangoProc.stdout.on('data', d => safeLog('[Django]', d.toString().trim()));
    }
    if (djangoProc && djangoProc.stderr) {
      djangoProc.stderr.on('data', d => safeErr('[Django]', d.toString().trim()));
    }
    if (djangoProc) {
      djangoProc.on('exit', code => safeLog('Django exited:', code));
      djangoProc.on('error', err => safeErr('Django spawn error:', err.message));
    }
  } catch (err) {
    safeErr('Failed to start Django:', err.message);
  }
}

function waitForDjango(url, retries, cb) {
  http.get(url, res => { if (res.statusCode < 500) cb(); else retry(); }).on('error', () => {
    if (retries <= 0) { cb(); return; }
    setTimeout(() => waitForDjango(url, retries - 1, cb), 500);
  });
  function retry() { if (retries <= 0) { cb(); return; } setTimeout(() => waitForDjango(url, retries - 1, cb), 500); }
}

// ─────────────────────────────────────────────────────────────
//  2. 创建窗口
// ─────────────────────────────────────────────────────────────
function createWindow() {
  const saved = store.get('windowBounds');
  const settings = getSettings();

  // 使用设置中的窗口尺寸，确保不会意外创建全屏窗口
  const { screen } = electron;
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenW, height: screenH } = primaryDisplay.workAreaSize;

  let winW, winH;
  // 优先使用预设尺寸（如果设置了一个预设）
  if (settings.windowPreset && WINDOW_PRESETS[settings.windowPreset]) {
    winW = WINDOW_PRESETS[settings.windowPreset].width;
    winH = WINDOW_PRESETS[settings.windowPreset].height;
  } else {
    winW = parseInt(settings.windowWidth) || 900;
    winH = parseInt(settings.windowHeight) || 680;
  }
  // 如果存储的尺寸过大（占工作区 85% 以上），降级为标准尺寸
  if (winW >= screenW * 0.85 || winH >= screenH * 0.85) {
    winW = 900;
    winH = 680;
  }
  // 最终限制：不超过工作区 90%，不小于最小值
  winW = Math.max(600, Math.min(Math.round(screenW * 0.9), winW));
  winH = Math.max(400, Math.min(Math.round(screenH * 0.9), winH));

  const winOpts = {
    width: winW,
    height: winH,
    minWidth: 600,
    minHeight: 400,
    resizable: true,
    title: settings.windowTitleDisguise || '小说阅读器',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    frame: true,
    show: false,
    backgroundColor: '#faf8f5',
    // 注意：transparent:true 在 Windows 上与 frame:true 不兼容，
    // 会导致窗口无法拖拽移动、无法通过边框调整大小。
    // setOpacity() 在 Windows 上无需 transparent 即可正常工作。
    opacity: settings.opacity,
    alwaysOnTop: settings.pinMode === 'always',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  };

  // 恢复上次位置（仅在屏幕范围内时）
  if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
    if (saved.x >= -100 && saved.x < screenW - 200 && saved.y >= -100 && saved.y < screenH - 200) {
      winOpts.x = saved.x;
      winOpts.y = saved.y;
    }
  }

  mainWindow = new BrowserWindow(winOpts);

  // 注入桌面增强（防抖：避免 dom-ready 和 did-navigate 重复注入）
  let lastInjectTime = 0;
  function safeInjectDesktopEnhancement() {
    const now = Date.now();
    if (now - lastInjectTime < 800) return; // 800ms 防抖
    lastInjectTime = now;
    if (disguiseMode > 0) return;
    try {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
        injectDesktopEnhancement();
      }
    } catch (_) {}
  }

  mainWindow.webContents.on('dom-ready', safeInjectDesktopEnhancement);
  mainWindow.webContents.on('did-navigate', safeInjectDesktopEnhancement);

  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);

  mainWindow.on('close', e => {
    if (!app.isQuiting) { e.preventDefault(); mainWindow.hide(); }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    // 如果上次是最大化状态，恢复最大化
    if (store.get('windowMaximized', false)) {
      mainWindow.maximize();
    }
    // 显式应用透明度（确保在 Windows 上移除 transparent:true 后仍生效）
    try { mainWindow.setOpacity(settings.opacity || 1.0); } catch (_) {}
    // 应用保存的缩放级别
    try {
      const zoom = settings.zoomLevel || 1.0;
      mainWindow.webContents.setZoomLevel(zoomToLevel(zoom));
    } catch (_) {}
    // 如果上次保存的设置里已开启了鼠标隐身，立即启动轮询
    if (settings.mouseHideEnabled) {
      startMouseWatch();
    }
  });
  mainWindow.loadURL(DJANGO_URL);
}

function saveBounds() {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    store.set('windowMaximized', true);
    return;
  }
  store.set('windowMaximized', false);
  const bounds = mainWindow.getBounds();
  // 防止保存过大的尺寸（避免下次启动就占满屏幕）
  const { screen } = electron;
  try {
    const display = screen.getDisplayMatching(bounds);
    if (display && bounds.width >= display.workAreaSize.width && bounds.height >= display.workAreaSize.height) {
      // 窗口与工作区一样大，不保存尺寸，只保存位置
      store.set('windowBounds', { x: bounds.x, y: bounds.y });
      return;
    }
  } catch (_) {}
  store.set('windowBounds', bounds);
  // 同步更新设置中的窗口宽高
  const settings = getSettings();
  settings.windowWidth  = bounds.width;
  settings.windowHeight = bounds.height;
  if (settings.windowPreset !== 'custom') {
    const matched = Object.entries(WINDOW_PRESETS).find(
      ([, p]) => p.width === bounds.width && p.height === bounds.height
    );
    settings.windowPreset = matched ? matched[0] : 'custom';
  }
  saveSettings(settings);
}

// ─────────────────────────────────────────────────────────────
//  3. 注入桌面增强脚本
// ─────────────────────────────────────────────────────────────
function injectDesktopEnhancement() {
  if (!mainWindow || disguiseMode > 0) return;
  try {
    if (mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  } catch (_) { return; }

  const injectPath = path.join(__dirname, 'inject.js');
  if (fs.existsSync(injectPath)) {
    try {
      const js = fs.readFileSync(injectPath, 'utf8');
      const settings = getSettings();
      // 重置注入标记，确保导航后可以重新注入
      const resetScript = 'window.__desktopInjected = false;';
      const settingsScript = 'window.__dtSettings = ' + JSON.stringify(settings) + ';';
      mainWindow.webContents.executeJavaScript(resetScript + settingsScript + '\n' + js)
        .then(() => { safeLog('inject.js executed'); notifyDisguiseState(); })
        .catch(() => {});
    } catch (_) {}
  }
}

function notifyDisguiseState() {
  if (!mainWindow) return;
  try {
    mainWindow.webContents.executeJavaScript(
      'if (window.__updateDisguiseLabel) { window.__updateDisguiseLabel(' + disguiseMode + '); }'
    ).catch(() => {});
  } catch (_) {}
}

// ─────────────────────────────────────────────────────────────
//  4. 伪装模式（6种模板，覆盖层方式）
// ─────────────────────────────────────────────────────────────
const DISGUISE_TEMPLATES = [
  { id: 0, name: '正常模式' },
  { id: 1, name: 'Excel 表格', title: 'Microsoft Excel - 工作簿1.xlsx' },
  { id: 2, name: 'Word 文档', title: '工作报告.docx - Word' },
  { id: 3, name: 'VS Code', title: '代码审查 - Visual Studio Code' },
  { id: 4, name: 'Outlook', title: '收件箱 - Outlook' },
  { id: 5, name: 'PDF 阅读器', title: '合同文档.pdf - Adobe Acrobat' },
  { id: 6, name: '终端窗口', title: 'Windows Terminal' },
];

// ── 伪装 HTML 模板 ──
function getDisguiseHTML(mode) {
  switch(mode) {
    case 1: // Excel
      return '<div style="font-family:Calibri,sans-serif;height:100%;display:flex;flex-direction:column;background:#f5f5f5;">' +
        '<div style="background:#217346;color:white;padding:4px 10px;font-size:13px;display:flex;align-items:center;gap:8px;"><span style="font-weight:600;">Excel</span><span>工作簿1.xlsx - Microsoft Excel</span></div>' +
        '<div style="background:#e8e8e8;padding:3px 6px;font-size:12px;border-bottom:1px solid #ccc;display:flex;gap:16px;color:#333;"><span>文件</span><span>开始</span><span>插入</span><span>页面布局</span><span>公式</span><span>数据</span><span>审阅</span><span>视图</span></div>' +
        '<div style="background:#f0f0f0;padding:2px 6px;font-size:11px;display:flex;gap:8px;border-bottom:1px solid #ccc;color:#555;"><span style="background:white;border:1px solid #ccc;padding:1px 8px;border-radius:3px;">B2</span><span style="flex:1;background:white;border:1px solid #ccc;padding:1px 8px;border-radius:3px;color:#aaa;">fx</span></div>' +
        '<div style="flex:1;overflow:auto;background:white;"><table style="border-collapse:collapse;width:100%;"><thead><tr><th style="background:#f0f0f0;border:1px solid #d0d0d0;width:32px;"></th>' +
        'ABCDEFGH'.split('').map(function(c){ return '<th style="background:#f0f0f0;border:1px solid #d0d0d0;min-width:70px;height:20px;font-size:11px;text-align:center;color:#555;">'+c+'</th>'; }).join('') +
        '</tr></thead><tbody>' +
        '<tr><td style="background:#f0f0f0;border:1px solid #d0d0d0;width:32px;text-align:center;font-size:11px;color:#666;">1</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">姓名</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">部门</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">工号</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">基本工资</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">绩效</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">社保</td><td style="background:#f0f0f0;border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;font-weight:500;text-align:center;color:#555;">公积金</td></tr>' +
        ['张三|研发部|1001|8000','李四|市场部|1002|7500','王五|运营部|1003|7000','赵六|财务部|1004|8500','钱七|人事部|1005|7200'].map(function(r,i){ var c=r.split('|'); return '<tr><td style="background:#f0f0f0;border:1px solid #d0d0d0;width:32px;text-align:center;font-size:11px;color:#666;">'+(i+2)+'</td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;">'+c[0]+'</td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;">'+c[1]+'</td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;">'+c[2]+'</td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;text-align:right;">'+c[3]+'</td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;"></td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;"></td><td style="border:1px solid #d0d0d0;padding:2px 6px;font-size:11px;"></td></tr>'; }).join('') +
        '</tbody></table></div>' +
        '<div style="background:#217346;color:white;padding:2px 8px;font-size:11px;display:flex;justify-content:space-between;"><span>Sheet1  Sheet2  Sheet3</span><span>就绪</span></div></div>';

    case 2: // Word
      return '<div style="font-family:Calibri,sans-serif;height:100%;display:flex;flex-direction:column;background:#f0f0f0;">' +
        '<div style="background:#2b579a;color:white;padding:4px 10px;font-size:13px;display:flex;align-items:center;gap:8px;"><span style="font-weight:600;">W</span><span>工作报告.docx - Word</span></div>' +
        '<div style="background:#e8e8e8;padding:3px 6px;font-size:12px;border-bottom:1px solid #ccc;display:flex;gap:16px;color:#333;"><span>文件</span><span>开始</span><span>插入</span><span>设计</span><span>布局</span><span>引用</span><span>邮件</span><span>审阅</span><span>视图</span></div>' +
        '<div style="flex:1;overflow:auto;background:#e0e0e0;display:flex;justify-content:center;padding:20px 0;"><div style="width:80%;max-width:700px;background:white;padding:60px 80px;box-shadow:0 2px 8px rgba(0,0,0,0.15);font-size:14px;line-height:1.8;color:#333;">' +
        '<div style="text-align:center;font-size:20px;font-weight:600;margin-bottom:20px;">2026年度工作报告</div>' +
        '<div style="text-align:center;font-size:13px;color:#888;margin-bottom:30px;">研发部 · 张三 · 2026年6月</div>' +
        '<div style="font-size:15px;font-weight:600;margin:16px 0 8px;">一、项目进展概述</div>' +
        '<div style="text-indent:2em;">本季度共完成3个核心项目的开发与交付工作，各项目均按期完成里程碑目标。其中智能办公平台项目已进入试运行阶段，用户反馈良好。</div>' +
        '<div style="font-size:15px;font-weight:600;margin:16px 0 8px;">二、技术成果</div>' +
        '<div style="text-indent:2em;">团队在微服务架构优化方面取得显著进展，系统响应时间平均降低35%。同时完成了DevOps流水线的全面升级。</div>' +
        '<div style="font-size:15px;font-weight:600;margin:16px 0 8px;">三、下阶段计划</div>' +
        '<div style="text-indent:2em;">下一阶段将重点推进AI辅助模块的开发，预计8月底完成核心功能。</div>' +
        '</div></div></div>';

    case 3: // VS Code
      return '<div style="font-family:\'Segoe UI\',sans-serif;height:100%;display:flex;flex-direction:column;background:#1e1e1e;color:#d4d4d4;">' +
        '<div style="background:#323233;padding:2px 10px;font-size:12px;display:flex;align-items:center;gap:16px;border-bottom:1px solid #252526;"><span style="color:#ccc;">文件</span><span style="color:#ccc;">编辑</span><span style="color:#ccc;">查看</span><span style="color:#ccc;">终端</span><span style="color:#ccc;">帮助</span><span style="flex:1;"></span><span style="color:#888;font-size:11px;">代码审查 - Visual Studio Code</span></div>' +
        '<div style="flex:1;display:flex;overflow:hidden;">' +
        '<div style="width:48px;background:#333;flex-shrink:0;display:flex;flex-direction:column;align-items:center;padding-top:10px;gap:12px;"><div style="width:24px;height:24px;border-radius:4px;background:#444;display:flex;align-items:center;justify-content:center;font-size:13px;color:#aaa;">🗎</div><div style="width:24px;height:24px;border-radius:4px;background:#444;display:flex;align-items:center;justify-content:center;font-size:13px;color:#aaa;">🔍</div><div style="width:24px;height:24px;border-radius:4px;background:#444;display:flex;align-items:center;justify-content:center;font-size:13px;color:#aaa;">⎇</div><div style="width:24px;height:24px;border-radius:4px;background:#444;display:flex;align-items:center;justify-content:center;font-size:13px;color:#aaa;">⏵</div></div>' +
        '<div style="width:200px;background:#252526;flex-shrink:0;border-right:1px solid #333;font-size:12px;padding:8px 0;"><div style="padding:3px 12px;color:#bbb;font-weight:500;">资源管理器</div><div style="padding:3px 12px;color:#ccc;">▼ src</div><div style="padding:3px 12px 3px 28px;color:#aaa;">index.ts</div><div style="padding:3px 12px 3px 28px;color:#ccc;background:#094771;">app.ts</div><div style="padding:3px 12px 3px 28px;color:#aaa;">utils.ts</div></div>' +
        '<div style="flex:1;display:flex;flex-direction:column;">' +
        '<div style="display:flex;background:#252526;border-bottom:1px solid #333;"><div style="padding:4px 14px;font-size:12px;color:#888;border-right:1px solid #333;">index.ts</div><div style="padding:4px 14px;font-size:12px;color:#fff;background:#1e1e1e;border-top:1px solid #007acc;">app.ts</div></div>' +
        '<div style="flex:1;padding:12px;font-family:Consolas,monospace;font-size:13px;line-height:1.6;overflow:auto;"><div><span style="color:#569cd6;">import</span> <span style="color:#4ec9b0;">Express</span> <span style="color:#569cd6;">from</span> <span style="color:#ce9178;">\'express\'</span>;</div><div><span style="color:#569cd6;">import</span> { <span style="color:#4ec9b0;">Router</span> } <span style="color:#569cd6;">from</span> <span style="color:#ce9178;">\'./router\'</span>;</div><div></div><div><span style="color:#569cd6;">const</span> <span style="color:#4fc1ff;">app</span> = <span style="color:#4ec9b0;">express</span>();</div><div><span style="color:#569cd6;">const</span> <span style="color:#4fc1ff;">PORT</span> = <span style="color:#b5cea8;">3000</span>;</div><div></div><div><span style="color:#4fc1ff;">app</span>.<span style="color:#dcdcaa;">use</span>(<span style="color:#ce9178;">\'/api\'</span>, <span style="color:#4ec9b0;">Router</span>);</div><div></div><div><span style="color:#4fc1ff;">app</span>.<span style="color:#dcdcaa;">listen</span>(<span style="color:#4fc1ff;">PORT</span>, () => {</div><div>  <span style="color:#4ec9b0;">console</span>.<span style="color:#dcdcaa;">log</span>(<span style="color:#ce9178;">`Server running on port ${PORT}`</span>);</div><div>});</div></div>' +
        '<div style="height:120px;background:#1e1e1e;border-top:1px solid #333;font-family:Consolas,monospace;font-size:12px;padding:6px 10px;overflow:auto;"><div style="color:#888;">终端 &gt; npm run dev</div><div style="color:#6a9955;">$ tsc && node dist/app.js</div><div style="color:#ccc;">Server running on port 3000</div><div style="color:#6a9955;">Database connected successfully</div><div style="color:#569cd6;">Watching for file changes...</div></div>' +
        '</div></div>' +
        '<div style="background:#007acc;color:white;padding:0 10px;font-size:11px;display:flex;justify-content:space-between;"><span>主分支</span><span>UTF-8  LF  TypeScript</span></div></div>';

    case 4: // Outlook
      return '<div style="font-family:\'Segoe UI\',sans-serif;height:100%;display:flex;flex-direction:column;background:#f3f2f1;">' +
        '<div style="background:#0078d4;color:white;padding:4px 10px;font-size:13px;display:flex;align-items:center;gap:8px;"><span style="font-weight:600;">Outlook</span><span>收件箱 - Outlook</span></div>' +
        '<div style="background:#e8e8e8;padding:3px 6px;font-size:12px;border-bottom:1px solid #ccc;display:flex;gap:16px;color:#333;"><span>文件</span><span>开始</span><span>发送/接收</span><span>文件夹</span><span>视图</span></div>' +
        '<div style="flex:1;display:flex;overflow:hidden;">' +
        '<div style="width:180px;background:#faf9f8;border-right:1px solid #e0e0e0;flex-shrink:0;font-size:12px;padding:8px 0;"><div style="padding:6px 14px;font-weight:600;color:#0078d4;">📥 收件箱 (3)</div><div style="padding:6px 14px;color:#555;">📤 已发送</div><div style="padding:6px 14px;color:#555;">📝 草稿</div><div style="padding:6px 14px;color:#555;">🗑️ 已删除</div><div style="padding:6px 14px;color:#555;">📁 归档</div></div>' +
        '<div style="width:280px;background:white;border-right:1px solid #e0e0e0;flex-shrink:0;font-size:12px;overflow:auto;">' +
        '<div style="padding:10px 12px;border-bottom:1px solid #f0f0f0;background:#edf5fd;"><div style="font-weight:600;">项目周报 - 第24周</div><div style="color:#888;font-size:11px;margin-top:2px;">李明 · 今天 09:30</div><div style="color:#666;margin-top:4px;font-size:11px;">各位同事好，附件为本周项目进展...</div></div>' +
        '<div style="padding:10px 12px;border-bottom:1px solid #f0f0f0;"><div style="font-weight:500;">Q2 季度总结会议通知</div><div style="color:#888;font-size:11px;margin-top:2px;">王芳 · 昨天 16:45</div><div style="color:#666;margin-top:4px;font-size:11px;">会议时间：6月15日 14:00...</div></div>' +
        '<div style="padding:10px 12px;border-bottom:1px solid #f0f0f0;"><div style="font-weight:500;">RE: 技术方案评审</div><div style="color:#888;font-size:11px;margin-top:2px;">张伟 · 6月10日</div><div style="color:#666;margin-top:4px;font-size:11px;">方案已修改，请查收最新版...</div></div>' +
        '</div>' +
        '<div style="flex:1;padding:20px;background:white;overflow:auto;"><div style="font-size:18px;font-weight:600;margin-bottom:8px;">项目周报 - 第24周</div><div style="font-size:12px;color:#888;margin-bottom:16px;">发件人: 李明 &lt;liming@company.com&gt;<br>收件人: 全体研发部<br>时间: 2026年6月12日 09:30</div><div style="border-top:1px solid #eee;padding-top:12px;font-size:13px;line-height:1.8;color:#333;"><p>各位同事好，</p><p>附件为本周项目进展报告，主要内容包括：</p><p>1. 智能办公平台 - 完成V2.0版本开发<br>2. 数据中台 - ETL流程优化完成<br>3. 移动端 - 新增审批模块</p><p>请各位查阅。</p></div></div>' +
        '</div></div>';

    case 5: // PDF
      return '<div style="font-family:\'Segoe UI\',sans-serif;height:100%;display:flex;flex-direction:column;background:#404040;">' +
        '<div style="background:#323232;color:#e0e0e0;padding:4px 10px;font-size:12px;display:flex;align-items:center;gap:12px;"><span style="color:#999;">📄</span><span>合同文档.pdf</span><span style="flex:1;"></span><span style="font-size:11px;color:#999;">100%</span></div>' +
        '<div style="background:#323232;padding:4px 10px;font-size:12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #555;"><button style="background:#4a4a4a;border:1px solid #555;color:#ccc;padding:2px 8px;border-radius:3px;font-size:11px;cursor:pointer;">◀</button><span style="color:#ccc;font-size:12px;">1 / 3</span><button style="background:#4a4a4a;border:1px solid #555;color:#ccc;padding:2px 8px;border-radius:3px;font-size:11px;cursor:pointer;">▶</button><span style="flex:1;"></span><button style="background:#4a4a4a;border:1px solid #555;color:#ccc;padding:2px 8px;border-radius:3px;font-size:11px;cursor:pointer;">🖨 打印</button></div>' +
        '<div style="flex:1;overflow:auto;background:#525252;display:flex;justify-content:center;padding:20px;"><div style="width:70%;max-width:600px;background:white;padding:50px 60px;box-shadow:0 2px 10px rgba(0,0,0,0.3);font-size:13px;line-height:1.8;color:#333;">' +
        '<div style="text-align:center;font-size:18px;font-weight:600;margin-bottom:24px;">技术服务合同</div>' +
        '<div style="font-size:12px;color:#888;text-align:center;margin-bottom:20px;">合同编号：HT-2026-0612</div>' +
        '<div style="margin:16px 0 8px;font-weight:600;">甲方（委托方）：</div><div style="margin-bottom:12px;">XX科技有限公司</div>' +
        '<div style="margin:16px 0 8px;font-weight:600;">乙方（服务方）：</div><div style="margin-bottom:12px;">YY信息技术有限公司</div>' +
        '<div style="margin:16px 0 8px;font-weight:600;">第一条 服务内容</div><div style="text-indent:2em;">乙方为甲方提供信息系统开发及运维服务，服务期限自2026年7月1日至2027年6月30日。</div>' +
        '<div style="margin:16px 0 8px;font-weight:600;">第二条 服务费用</div><div style="text-indent:2em;">本合同总金额为人民币壹佰贰拾万元整（¥1,200,000.00）。</div>' +
        '</div></div></div>';

    case 6: // Terminal
      return '<div style="font-family:Consolas,monospace;height:100%;display:flex;flex-direction:column;background:#0c0c0c;color:#cccccc;">' +
        '<div style="background:#1f1f1f;padding:3px 10px;font-size:12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #333;"><span style="background:#0c0c0c;color:#ccc;padding:3px 12px;border-radius:4px 4px 0 0;font-size:11px;">PowerShell</span><span style="background:#1f1f1f;color:#888;padding:3px 12px;font-size:11px;">命令提示符</span></div>' +
        '<div style="flex:1;padding:12px;font-size:13px;line-height:1.6;overflow:auto;">' +
        '<div><span style="color:#569cd6;">Windows PowerShell</span></div>' +
        '<div><span style="color:#569cd6;">Copyright (C) Microsoft Corporation. All rights reserved.</span></div>' +
        '<div></div>' +
        '<div><span style="color:#6a9955;"># 检查服务状态</span></div>' +
        '<div><span style="color:#cccccc;">PS C:\\Users\\admin&gt; </span><span style="color:#dcdcaa;">Get-Service</span> <span style="color:#ce9178;">-Name</span> <span style="color:#ce9178;">\'*web*\'</span></div>' +
        '<div></div>' +
        '<div><span style="color:#6a9955;">Status   Name               DisplayName</span></div>' +
        '<div><span style="color:#6a9955;">------   ----               -----------</span></div>' +
        '<div><span style="color:#569cd6;">Running  </span><span style="color:#cccccc;">WebClient           WebClient</span></div>' +
        '<div><span style="color:#569cd6;">Running  </span><span style="color:#cccccc;">W3SVC               World Wide Web P...</span></div>' +
        '<div></div>' +
        '<div><span style="color:#6a9955;"># 检查磁盘空间</span></div>' +
        '<div><span style="color:#cccccc;">PS C:\\Users\\admin&gt; </span><span style="color:#dcdcaa;">Get-PSDrive</span> <span style="color:#ce9178;">-PSProvider</span> <span style="color:#ce9178;">FileSystem</span></div>' +
        '<div></div>' +
        '<div><span style="color:#6a9955;">Name           Used (GB)     Free (GB)    Provider</span></div>' +
        '<div><span style="color:#6a9955;">----           ---------     ---------    --------</span></div>' +
        '<div><span style="color:#cccccc;">C              128.5         341.2        FileSystem</span></div>' +
        '<div><span style="color:#cccccc;">D              45.8          454.2        FileSystem</span></div>' +
        '<div></div>' +
        '<div><span style="color:#cccccc;">PS C:\\Users\\admin&gt; </span><span style="color:#888;">▊</span></div>' +
        '</div></div>';

    default:
      return '<div style="height:100%;display:flex;align-items:center;justify-content:center;font-size:16px;color:#888;">伪装模式</div>';
  }
}

function activateDisguise(mode) {
  if (!mainWindow) return;
  const tmpl = DISGUISE_TEMPLATES[mode];
  if (!tmpl) return;
  mainWindow.setTitle(tmpl.title);
  const html = getDisguiseHTML(mode).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '');
  mainWindow.webContents.executeJavaScript(`(function(){
    if (window.__disguiseActive) return;
    window.__disguiseActive = true;
    var o = document.createElement('div');
    o.id = '__disguiseOverlay';
    o.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483647;overflow:hidden;';
    o.innerHTML = '${html}';
    document.body.appendChild(o);
    document.title = '${tmpl.title}';
  })();`).catch(() => {});
}

function deactivateDisguise() {
  if (!mainWindow) return;
  mainWindow.webContents.executeJavaScript(`(function(){
    if (!window.__disguiseActive) return;
    window.__disguiseActive = false;
    var o = document.getElementById('__disguiseOverlay');
    if (o) o.remove();
    document.title = '${getSettings().windowTitleDisguise || '小说阅读器'}';
  })();`).catch(() => {});
  const settings = getSettings();
  mainWindow.setTitle(settings.windowTitleDisguise || '小说阅读器');
}

function toggleDisguise() {
  if (!mainWindow) return;
  if (disguiseMode > 0) {
    deactivateDisguise();
    disguiseMode = 0;
  } else {
    disguiseMode = 1;
    activateDisguise(1);
  }
  updateTrayMenu();
  notifyDisguiseState();
}

function setDisguiseMode(mode) {
  if (!mainWindow) return;
  if (disguiseMode > 0) deactivateDisguise();
  disguiseMode = mode;
  if (mode > 0) activateDisguise(mode);
  updateTrayMenu();
  notifyDisguiseState();
}

// ─────────────────────────────────────────────────────────────
//  5. 系统托盘
// ─────────────────────────────────────────────────────────────
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  let trayIcon;
  if (fs.existsSync(iconPath)) {
    trayIcon = nativeImage.createFromPath(iconPath);
    trayIcon = trayIcon.resize({ width: 16, height: 16 });
  }
  tray = new Tray(trayIcon || nativeImage.createEmpty());
  tray.setToolTip('小说阅读器');
  updateTrayMenu();
  tray.on('double-click', showWindow);
}

function updateTrayMenu() {
  const settings = getSettings();
  const items = [
    { label: '显示阅读器', click: showWindow },
    { type: 'separator' },
  ];

  // 伪装模板子菜单
  const disguiseItems = DISGUISE_TEMPLATES.map(t => ({
    label: (t.id === disguiseMode ? '✓ ' : '   ') + t.name,
    click: () => setDisguiseMode(t.id),
  }));
  items.push({ label: '伪装模板', submenu: disguiseItems });
  items.push({ type: 'separator' });

  items.push(
    { label: '鼠标隐身: ' + (settings.mouseHideEnabled ? '开' : '关'), click: () => { toggleSetting('mouseHideEnabled'); } },
    { label: '钉屏: ' + (settings.pinMode !== 'none' ? '开' : '关'), click: () => { toggleSetting('pinMode', settings.pinMode === 'none' ? 'always' : 'none'); } },
    { type: 'separator' },
    { label: '老板键: ' + settings.bossKey, enabled: false },
    { label: '伪装键: Alt+D', enabled: false },
    { type: 'separator' },
    { label: '退出', click: () => { app.isQuiting = true; app.quit(); } },
  );

  tray.setContextMenu(Menu.buildFromTemplate(items));
}

// ─────────────────────────────────────────────────────────────
//  6. 应用菜单栏
// ─────────────────────────────────────────────────────────────
function createAppMenu() {
  const settings = getSettings();

  const template = [
    {
      label: '功能',
      submenu: [
        { label: '伪装模式切换', accelerator: 'Alt+D', click: toggleDisguise },
        { label: '老板键 - 隐藏', accelerator: settings.bossKey, click: () => { if (isBossHidden) bossShow(); else bossHide(); } },
        { type: 'separator' },
        { label: '透明度切换', accelerator: 'CmdOrCtrl+T', click: () => cycleOpacity() },
        { label: '颜色主题切换', accelerator: 'CmdOrCtrl+H', click: () => cycleColorTheme() },
        { label: '钉屏切换', accelerator: 'CmdOrCtrl+P', click: () => togglePin() },
        { label: '菜单栏切换', accelerator: 'CmdOrCtrl+M', click: () => toggleMenuBar() },
        { type: 'separator' },
        { label: '放大', accelerator: 'CmdOrCtrl+Plus', click: () => zoomIn() },
        { label: '缩小', accelerator: 'CmdOrCtrl+-', click: () => zoomOut() },
        { label: '重置缩放', accelerator: 'CmdOrCtrl+0', click: () => zoomReset() },
        { type: 'separator' },
        { label: '全屏模式', accelerator: 'F11', click: () => { if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen()); } },
        { label: '重新加载', accelerator: 'CmdOrCtrl+R', click: () => { if (mainWindow) mainWindow.webContents.reload(); } },
        { type: 'separator' },
        { label: '窗口大小 - 紧凑 (720×520)',  click: () => { applyWindowPreset('compact');  updateSetting('windowPreset', 'compact'); } },
        { label: '窗口大小 - 标准 (900×680)',  click: () => { applyWindowPreset('standard'); updateSetting('windowPreset', 'standard'); } },
        { label: '窗口大小 - 宽屏 (1100×780)', click: () => { applyWindowPreset('large');    updateSetting('windowPreset', 'large'); } },
        { label: '窗口大小 - 超宽 (1280×800)', click: () => { applyWindowPreset('wide');     updateSetting('windowPreset', 'wide'); } },
        { label: '窗口居中', click: centerWindow },
      ]
    },
    {
      label: '设置',
      submenu: [
        { label: '打开设置面板', accelerator: 'CmdOrCtrl+,', click: () => pushCommandToFront('openSettings') },
        { type: 'separator' },
        { label: '鼠标移出隐身', type: 'checkbox', checked: settings.mouseHideEnabled, click: (m) => toggleSetting('mouseHideEnabled', m.checked) },
        { label: '智能变色', type: 'checkbox', checked: settings.smartColorEnabled, click: (m) => toggleSetting('smartColorEnabled', m.checked) },
        { label: '钉屏置顶', type: 'checkbox', checked: settings.pinMode === 'always', click: (m) => toggleSetting('pinMode', m.checked ? 'always' : 'none') },
        { type: 'separator' },
        { label: '重置默认设置', click: () => { saveSettings(DEFAULT_SETTINGS); createAppMenu(); updateTrayMenu(); pushSettingsToFront(); } },
      ]
    },
    {
      label: '帮助',
      submenu: [
        { label: '快捷键总览', click: () => showShortcutsDialog() },
        { type: 'separator' },
        { label: '关于', click: () => {
          dialog.showMessageBox(mainWindow, {
            type: 'info', title: '关于',
            message: 'Stealth Novel Reader v4.0',
            detail: '专为办公场景设计的"隐形阅读神器"\n\nEsc       紧急隐藏\nCtrl+H  切换颜色\nCtrl+T  切换透明度\nCtrl+/- 调整缩放\nCtrl+0   重置缩放\nCtrl+Shift+/- 调整字号\nCtrl+M  菜单栏隐身\nCtrl+P  钉屏开关\nCtrl+←→ 上下章节\nCtrl+B  添加书签\nF11       全屏\nAlt+D   伪装模式\nAlt+`   老板键',
          });
        }},
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function showShortcutsDialog() {
  if (!mainWindow) return;
  dialog.showMessageBox(mainWindow, {
    type: 'info', title: '快捷键总览',
    message: '键盘快捷键',
    detail:
      'Esc         紧急隐藏\n' +
      'Ctrl+H    切换颜色主题\n' +
      'Ctrl+T    切换透明度预设\n' +
      'Ctrl+/-   页面缩放\n' +
      'Ctrl+0   重置缩放(100%)\n' +
      'Ctrl+Shift+/- 调整字号\n' +
      'Ctrl+M    切换菜单栏显隐\n' +
      'Ctrl+P    钉屏开关\n' +
      'Ctrl+→/←  上下章节\n' +
      'Ctrl+B    添加书签\n' +
      'F11          全屏伪装\n' +
      'Alt+D       伪装模式\n' +
      'Alt+`       老板键',
  });
}

// ── 缩放辅助 ──────────────────────────────────────────────────
// Electron webContents.setZoomLevel() 使用的是相对值（0=100%, 1=110% 等）
// 我们存储的是绝对比例 (1.0=100%, 1.5=150%)，需要转换
function zoomToLevel(zoomFactor) {
  // Electron zoomLevel = log2(zoomFactor)
  // zoomLevel 0 = 100%, 1 = 200%, -1 = 50%
  return Math.log2(Math.max(0.25, Math.min(5.0, zoomFactor)));
}

function zoomLevelToFactor(level) {
  return Math.pow(2, level);
}

function applyZoom(zoomFactor) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.setZoomLevel(zoomToLevel(zoomFactor));
    safeLog('Zoom set to:', zoomFactor, '(zoomLevel:', zoomToLevel(zoomFactor), ')');
  } catch (_) {}
}

// ─────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────
function toggleSetting(key, forceValue) {
  const settings = getSettings();
  if (typeof forceValue !== 'undefined') {
    settings[key] = forceValue;
  } else if (typeof settings[key] === 'boolean') {
    settings[key] = !settings[key];
  }
  saveSettings(settings);
  applySettingChange(key, settings[key]);
  createAppMenu();
  updateTrayMenu();
  pushSettingsToFront();
  safeLog('Setting changed:', key, '=', settings[key]);
}

function updateSetting(key, value) {
  const settings = getSettings();
  settings[key] = value;
  saveSettings(settings);
  applySettingChange(key, value);
  createAppMenu();
  updateTrayMenu();
  pushSettingsToFront();
  safeLog('Setting updated:', key, '=', value);
}

function applySettingChange(key, value) {
  if (!mainWindow) return;
  try {
    switch (key) {
      case 'opacity':
        mainWindow.setOpacity(value);
        break;
      case 'pinMode':
        mainWindow.setAlwaysOnTop(value === 'always');
        isPinned = (value !== 'none');
        break;
      case 'mouseHideEnabled':
        if (value) { startMouseWatch(); }
        else { stopMouseWatch(); doMouseShow(); }
        break;
      case 'mousePassthrough':
        mainWindow.setIgnoreMouseEvents(value);
        break;
      case 'menuBarMode':
        if (value === 'hideAll') {
          mainWindow.setMenuBarVisibility(false);
          menuBarVisible = false;
        } else {
          mainWindow.setMenuBarVisibility(true);
          menuBarVisible = true;
        }
        break;
      case 'windowTitleDisguise':
        mainWindow.setTitle(value);
        break;
      case 'fontSize':
      case 'colorTheme':
      case 'customTextColor':
      case 'customBgColor':
      case 'smartColorEnabled':
      case 'smartColorInterval':
      case 'fontFamily':
      case 'codeFontMode':
      case 'letterSpacing':
      case 'lineHeight':
        // 前端设置，通过 pushSettingsToFront 同步
        break;
      case 'zoomLevel':
        applyZoom(value);
        break;
      case 'windowPreset':
        applyWindowPreset(value);
        break;
      case 'windowWidth':
      case 'windowHeight': {
        const s = getSettings();
        resizeWindow(s.windowWidth, s.windowHeight);
        break;
      }
    }
  } catch (_) {}
}

function cycleOpacity() {
  const settings = getSettings();
  let idx = settings.opacityPresetIndex + 1;
  if (idx >= settings.opacityPresets.length) idx = 0;
  updateSetting('opacityPresetIndex', idx);
  updateSetting('opacity', settings.opacityPresets[idx]);
}

function cycleColorTheme() {
  const settings = getSettings();
  const themes = ['default', 'codeDark', 'pdfYellow', 'wordWhite', 'mailGray', 'eyeGreen'];
  let idx = themes.indexOf(settings.colorTheme);
  idx = (idx + 1) % themes.length;
  updateSetting('colorTheme', themes[idx]);
}

function zoomIn() {
  const settings = getSettings();
  const newZoom = Math.min(3.0, Math.round(((settings.zoomLevel || 1.0) + (settings.zoomStep || 0.1)) * 100) / 100);
  updateSetting('zoomLevel', newZoom);
}

function zoomOut() {
  const settings = getSettings();
  const newZoom = Math.max(0.5, Math.round(((settings.zoomLevel || 1.0) - (settings.zoomStep || 0.1)) * 100) / 100);
  updateSetting('zoomLevel', newZoom);
}

function zoomReset() {
  updateSetting('zoomLevel', 1.0);
}

// ── 窗口大小预设 ──────────────────────────────────────────────
const WINDOW_PRESETS = {
  compact:    { width: 720,  height: 520,  label: '紧凑 (720×520)' },
  standard:   { width: 900,  height: 680,  label: '标准 (900×680)' },
  large:      { width: 1100, height: 780,  label: '宽屏 (1100×780)' },
  wide:       { width: 1280, height: 800,  label: '超宽 (1280×800)' },
  tall:       { width: 800,  height: 900,  label: '竖屏 (800×900)' },
};

function resizeWindow(width, height) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const w = Math.max(600, Math.min(3840, parseInt(width) || 900));
    const h = Math.max(400, Math.min(2160, parseInt(height) || 680));
    if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
    if (mainWindow.isMaximized()) {
      // Windows 上 unmaximize 是异步的，必须延迟后再 setSize
      mainWindow.unmaximize();
      setTimeout(() => {
        try {
          mainWindow.setSize(w, h);
          mainWindow.center();
          safeLog('Window resized after unmaximize to:', w, 'x', h);
        } catch (_) {}
      }, 120);
    } else {
      mainWindow.setSize(w, h);
      safeLog('Window resized to:', w, 'x', h);
    }
  } catch (err) { safeErr('resizeWindow error:', err.message); }
}

function centerWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.center(); safeLog('Window centered'); } catch (_) {}
}

function applyWindowPreset(presetKey) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (presetKey === 'custom') return; // 自定义，不自动调整
  if (presetKey === 'fullscreen') {
    mainWindow.setFullScreen(true);
    return;
  }

  let targetW, targetH;
  if (presetKey === 'default' || presetKey === 'standard') {
    targetW = 900; targetH = 680;
  } else {
    const preset = WINDOW_PRESETS[presetKey];
    if (!preset) return;
    targetW = preset.width;
    targetH = preset.height;
  }

  // 统一处理：先退出全屏/最大化，再调整尺寸
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    // Windows 上 unmaximize 是异步的，必须延迟后再设置尺寸
    setTimeout(() => {
      try {
        mainWindow.setSize(targetW, targetH);
        mainWindow.center();
        safeLog('Preset applied after unmaximize:', presetKey, targetW, 'x', targetH);
      } catch (_) {}
    }, 120);
  } else {
    mainWindow.setSize(targetW, targetH);
    mainWindow.center();
    safeLog('Preset applied:', presetKey, targetW, 'x', targetH);
  }
}

function togglePin() {
  const settings = getSettings();
  const newMode = settings.pinMode === 'none' ? 'always' : 'none';
  updateSetting('pinMode', newMode);
}

function toggleMenuBar() {
  if (!mainWindow) return;
  if (menuBarVisible) {
    mainWindow.setMenuBarVisibility(false);
    menuBarVisible = false;
  } else {
    mainWindow.setMenuBarVisibility(true);
    menuBarVisible = true;
  }
}

function pushSettingsToFront() {
  if (!mainWindow) return;
  try {
    const settings = getSettings();
    mainWindow.webContents.executeJavaScript(
      'if (window.__updateSettings) { window.__updateSettings(' + JSON.stringify(settings) + '); }'
    ).catch(() => {});
  } catch (_) {}
}

function pushCommandToFront(command) {
  if (!mainWindow) return;
  try {
    mainWindow.webContents.executeJavaScript(
      'if (window.__handleCommand) { window.__handleCommand("' + command + '"); }'
    ).catch(() => {});
  } catch (_) {}
}

// ─────────────────────────────────────────────────────────────
//  8. 窗口控制
// ─────────────────────────────────────────────────────────────
function showWindow() {
  if (!mainWindow) return;
  isBossHidden = false;
  mainWindow.show();
  mainWindow.focus();
  mainWindow.setOpacity(getSettings().opacity);
}

function bossHide() {
  if (!mainWindow || isBossHidden) return;
  isBossHidden = true;
  prevBounds = mainWindow.getBounds();
  const settings = getSettings();
  const action = settings.bossAction;

  switch (action) {
    case 'hide':
      mainWindow.hide();
      break;
    case 'minimize':
      mainWindow.minimize();
      break;
    case 'disguise':
      if (disguiseMode === 0) { disguiseMode = 1; activateDisguise(1); }
      break;
    case 'emergency':
      mainWindow.hide();
      // 清除最近阅读痕迹
      mainWindow.webContents.executeJavaScript(
        'if (window.__emergencyWipe) { window.__emergencyWipe(); }'
      ).catch(() => {});
      break;
    default:
      mainWindow.hide();
  }
  updateTrayMenu();
}

function bossShow() {
  showWindow();
  if (prevBounds) {
    mainWindow.setBounds(prevBounds);
    prevBounds = null;
  }
}

// ─────────────────────────────────────────────────────────────
//  9. 全局快捷键
// ─────────────────────────────────────────────────────────────
function registerShortcuts() {
  // 老板键
  const settings = getSettings();
  globalShortcut.register(settings.bossKey, () => {
    if (isBossHidden) bossShow();
    else bossHide();
  });

  // 伪装键
  globalShortcut.register('Alt+D', toggleDisguise);

  safeLog('Shortcuts registered: BossKey=' + settings.bossKey + ' DisguiseKey=Alt+D');
}

// ─────────────────────────────────────────────────────────────
//  10. IPC 通信
// ─────────────────────────────────────────────────────────────
// ── 原生鼠标隐身：用 screen.getCursorScreenPoint() 轮询，不依赖 inject.js 事件 ──
// 这样可以正确处理「鼠标移到原生菜单栏」「窗口获焦/失焦」等边缘情况
function doMouseHide() {
  if (!mainWindow || mainWindow.isDestroyed() || isBossHidden) return;
  const settings = getSettings();
  const hideOpacity = (settings.mouseHideOpacity !== undefined) ? settings.mouseHideOpacity : 0.0;
  const delay = settings.mouseHideDelay || 0;
  clearTimeout(mouseHideTimer);
  if (delay > 0) {
    mouseHideTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try { mainWindow.setOpacity(hideOpacity); } catch (_) {}
    }, delay);
  } else {
    try { mainWindow.setOpacity(hideOpacity); } catch (_) {}
  }
}

function doMouseShow() {
  if (!mainWindow || mainWindow.isDestroyed() || isBossHidden) return;
  clearTimeout(mouseHideTimer);
  const settings = getSettings();
  try { mainWindow.setOpacity(settings.opacity || 1.0); } catch (_) {}
}

function startMouseWatch() {
  stopMouseWatch();
  mouseIsOutside = false;
  mouseWatchTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) { stopMouseWatch(); return; }
    const settings = getSettings();
    if (!settings.mouseHideEnabled) { stopMouseWatch(); return; }
    try {
      const pt = electronScreen.getCursorScreenPoint();
      const bounds = mainWindow.getBounds();
      const inside = (pt.x >= bounds.x && pt.x <= bounds.x + bounds.width &&
                      pt.y >= bounds.y && pt.y <= bounds.y + bounds.height);
      if (!inside && !mouseIsOutside) {
        mouseIsOutside = true;
        doMouseHide();
      } else if (inside && mouseIsOutside) {
        mouseIsOutside = false;
        doMouseShow();
      }
    } catch (_) {}
  }, 80);  // 每 80ms 检测一次，流畅且低CPU
}

function stopMouseWatch() {
  if (mouseWatchTimer) { clearInterval(mouseWatchTimer); mouseWatchTimer = null; }
  clearTimeout(mouseHideTimer);
  mouseIsOutside = false;
}

// 保留 IPC 接口兼容 inject.js，但主要逻辑由轮询驱动
ipcMain.on('mouse-left', () => {
  // 轮询方案已接管，这里只做备用触发
  if (!mainWindow || isBossHidden) return;
  const settings = getSettings();
  if (!settings.mouseHideEnabled) return;
  mouseIsOutside = true;
  doMouseHide();
});

ipcMain.on('mouse-entered', () => {
  if (!mainWindow || isBossHidden) return;
  mouseIsOutside = false;
  doMouseShow();
});

ipcMain.on('escape-pressed', () => {
  if (!mainWindow) return;
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  bossHide();
});

ipcMain.on('toggle-fullscreen', () => {
  if (!mainWindow) return;
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
});

ipcMain.on('toggle-disguise', toggleDisguise);
ipcMain.on('set-disguise', (e, mode) => setDisguiseMode(mode));

ipcMain.on('boss-hide', () => {
  if (isBossHidden) bossShow();
  else bossHide();
});

ipcMain.on('update-setting', (e, key, value) => updateSetting(key, value));
ipcMain.on('get-settings', (e) => { e.reply('settings-data', getSettings()); });

ipcMain.on('set-opacity', (e, val) => {
  if (!mainWindow) return;
  try { mainWindow.setOpacity(val); updateSetting('opacity', val); } catch (_) {}
});

ipcMain.on('set-always-on-top', (e, flag) => {
  if (!mainWindow) return;
  try { mainWindow.setAlwaysOnTop(flag); } catch (_) {}
});

ipcMain.on('set-ignore-mouse-events', (e, flag) => {
  if (!mainWindow) return;
  try { mainWindow.setIgnoreMouseEvents(flag); } catch (_) {}
});

ipcMain.on('add-bookmark', (e, data) => {
  const bookmarks = store.get('bookmarks', []);
  bookmarks.push({ ...data, time: Date.now() });
  store.set('bookmarks', bookmarks);
});

ipcMain.on('get-bookmarks', (e, novelId) => {
  const bookmarks = store.get('bookmarks', []).filter(b => b.novelId === novelId);
  e.reply('bookmarks-data', bookmarks);
});

ipcMain.on('remove-bookmark', (e, bookmarkId) => {
  let bookmarks = store.get('bookmarks', []);
  bookmarks = bookmarks.filter(b => b.id !== bookmarkId);
  store.set('bookmarks', bookmarks);
});

ipcMain.on('export-settings', (e) => {
  const settings = getSettings();
  const filePath = dialog.showSaveDialogSync(mainWindow, {
    title: '导出配置', defaultPath: 'novel-reader-settings.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (filePath) {
    try { fs.writeFileSync(filePath, JSON.stringify(settings, null, 2)); } catch (err) {
      dialog.showErrorBox('导出失败', err.message);
    }
  }
});

ipcMain.on('import-settings', (e) => {
  const filePaths = dialog.showOpenDialogSync(mainWindow, {
    title: '导入配置', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'],
  });
  if (filePaths && filePaths[0]) {
    try {
      const data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
      saveSettings({ ...DEFAULT_SETTINGS, ...data });
      createAppMenu();
      updateTrayMenu();
      pushSettingsToFront();
    } catch (err) {
      dialog.showErrorBox('导入失败', err.message);
    }
  }
});

ipcMain.on('open-settings-panel', () => pushCommandToFront('openSettings'));

// ── 缩放 IPC ──
ipcMain.on('zoom-in', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const settings = getSettings();
  const newZoom = Math.min(3.0, Math.round(((settings.zoomLevel || 1.0) + (settings.zoomStep || 0.1)) * 100) / 100);
  updateSetting('zoomLevel', newZoom);
});

ipcMain.on('zoom-out', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const settings = getSettings();
  const newZoom = Math.max(0.5, Math.round(((settings.zoomLevel || 1.0) - (settings.zoomStep || 0.1)) * 100) / 100);
  updateSetting('zoomLevel', newZoom);
});

ipcMain.on('zoom-reset', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  updateSetting('zoomLevel', 1.0);
});

ipcMain.on('set-zoom', (e, zoomFactor) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const clamped = Math.max(0.5, Math.min(3.0, zoomFactor));
  updateSetting('zoomLevel', clamped);
});

// ── 窗口大小 IPC ──
ipcMain.on('set-window-size', (e, width, height) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const w = Math.max(600, Math.min(3840, parseInt(width) || 900));
  const h = Math.max(400, Math.min(2160, parseInt(height) || 680));
  resizeWindow(w, h);
  const settings = getSettings();
  settings.windowWidth = w;
  settings.windowHeight = h;
  settings.windowPreset = 'custom';
  saveSettings(settings);
  pushSettingsToFront();
});

ipcMain.on('set-window-preset', (e, presetKey) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  applyWindowPreset(presetKey);
  updateSetting('windowPreset', presetKey);
  // 如果是有具体尺寸的预设，同步保存宽高
  if (WINDOW_PRESETS[presetKey]) {
    const p = WINDOW_PRESETS[presetKey];
    const settings = getSettings();
    settings.windowWidth = p.width;
    settings.windowHeight = p.height;
    settings.windowPreset = presetKey;
    saveSettings(settings);
    pushSettingsToFront();
  }
});

ipcMain.on('center-window', () => {
  centerWindow();
});

ipcMain.on('get-window-size', (e) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  e.reply('window-size-data', { width: bounds.width, height: bounds.height });
});

ipcMain.on('reset-window-size', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    setTimeout(() => {
      try {
        mainWindow.setSize(900, 680);
        mainWindow.center();
        updateSetting('windowPreset', 'standard');
        updateSetting('windowWidth', 900);
        updateSetting('windowHeight', 680);
      } catch (_) {}
    }, 120);
  } else {
    mainWindow.setSize(900, 680);
    mainWindow.center();
    updateSetting('windowPreset', 'standard');
    updateSetting('windowWidth', 900);
    updateSetting('windowHeight', 680);
  }
});

// ─────────────────────────────────────────────────────────────
//  11. 应用生命周期
// ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  startDjango();
  waitForDjango(DJANGO_URL, 30, () => {
    createWindow();
    createAppMenu();
    createTray();
    registerShortcuts();
  });
});

app.on('window-all-closed', e => e.preventDefault());

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  // 杀掉 Django 子进程
  if (djangoProc) {
    try { djangoProc.kill('SIGTERM'); } catch (_) {}
    try { djangoProc.kill('SIGKILL'); } catch (_) {}
    djangoProc = null;
  }
  // 强制杀掉所有占用 18345 端口的 Python 进程（防止多实例残留）
  try {
    const { execSync } = require('node:child_process');
    execSync(`for /f "tokens=5" %a in ('netstat -ano ^| findstr :${DJANGO_PORT}') do taskkill /f /pid %a`, { shell: true, stdio: 'ignore' });
  } catch (_) {}
});

app.on('activate', showWindow);
