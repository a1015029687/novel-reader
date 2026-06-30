// ============================================================
//  preload.js  —  上下文桥 v4（全功能版）
// ============================================================
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // 鼠标
  mouseLeft:        () => ipcRenderer.send('mouse-left'),
  mouseEntered:     () => ipcRenderer.send('mouse-entered'),
  // 退出全屏/ESC
  onEscape:         () => ipcRenderer.send('escape-pressed'),
  // 全屏
  toggleFullscreen: () => ipcRenderer.send('toggle-fullscreen'),
  // 伪装
  toggleDisguise:   () => ipcRenderer.send('toggle-disguise'),
  setDisguise:      (mode) => ipcRenderer.send('set-disguise', mode),
  // 老板键
  bossHide:         () => ipcRenderer.send('boss-hide'),
  // 设置
  updateSetting:    (key, value) => ipcRenderer.send('update-setting', key, value),
  getSettings:      () => ipcRenderer.send('get-settings'),
  // 透明度
  setOpacity:       (val) => ipcRenderer.send('set-opacity', val),
  // 钉屏
  setAlwaysOnTop:   (flag) => ipcRenderer.send('set-always-on-top', flag),
  // 穿透
  setIgnoreMouse:   (flag) => ipcRenderer.send('set-ignore-mouse-events', flag),
  // 书签
  addBookmark:      (data) => ipcRenderer.send('add-bookmark', data),
  getBookmarks:     (novelId) => ipcRenderer.send('get-bookmarks', novelId),
  removeBookmark:   (id) => ipcRenderer.send('remove-bookmark', id),
  // 导入导出
  exportSettings:   () => ipcRenderer.send('export-settings'),
  importSettings:   () => ipcRenderer.send('import-settings'),
  // 缩放
  zoomIn:           () => ipcRenderer.send('zoom-in'),
  zoomOut:          () => ipcRenderer.send('zoom-out'),
  zoomReset:        () => ipcRenderer.send('zoom-reset'),
  setZoom:          (factor) => ipcRenderer.send('set-zoom', factor),
  // 窗口大小
  setWindowSize:    (w, h) => ipcRenderer.send('set-window-size', w, h),
  setWindowPreset:  (key) => ipcRenderer.send('set-window-preset', key),
  centerWindow:     () => ipcRenderer.send('center-window'),
  getWindowSize:    () => ipcRenderer.send('get-window-size'),
  resetWindowSize:  () => ipcRenderer.send('reset-window-size'),
  // 平台
  platform:         process.platform,
});

// 监听设置数据返回
ipcRenderer.on('settings-data', (event, data) => {
  if (window.__updateSettings) window.__updateSettings(data);
});

// 监听书签数据返回
ipcRenderer.on('bookmarks-data', (event, data) => {
  if (window.__updateBookmarks) window.__updateBookmarks(data);
});

// 监听窗口大小返回
ipcRenderer.on('window-size-data', (event, data) => {
  if (window.__updateWindowSize) window.__updateWindowSize(data);
});
