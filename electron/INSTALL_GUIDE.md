# 小说阅读器 Electron 桌面应用 - 安装与使用指南

## 当前状态 — 全部就绪！

| 项目 | 状态 |
|------|------|
| Node.js v22.22.2 | ✅ 已安装 |
| npm 包 (231个) | ✅ 已安装 |
| Electron v42.4.0 + 二进制 | ✅ 已安装 (232 MB) |
| electron-builder v26.15.2 | ✅ 已安装 |
| electron-store v8.2.0 | ✅ 已安装 |
| inject.js (桌面增强脚本) | ✅ 已创建 |
| 应用图标 (icon.ico) | ✅ 已生成 |

---

## 快速启动

### 前置条件：Django 服务需要先运行

```powershell
# 在一个终端窗口启动 Django
cd "C:\Users\admin\novel_project"
python manage.py runserver 127.0.0.1:18345
```

### 启动 Electron 桌面应用

```powershell
cd "C:\Users\admin\novel_project\electron"
npm start
```

> **重要**：`npm start` 会自动清除 `ELECTRON_RUN_AS_NODE` 环境变量（否则所有 Electron API 会变成 undefined）。已通过 `start.js` 处理，无需手动操作。

> 注意：main.js 也会自动尝试启动 Django，如果 18345 端口已经有 Django 在跑就不会重复启动。

---

## 功能清单

### 1. 鼠标移出自动隐藏 UI（mouseleave）
- **网页模式**：鼠标离开窗口 → 0.4s 后顶部标题栏和底部导航栏 CSS 平滑滑出
- **桌面模式**：同样效果 + 窗口自动变为半透明（65%透明度），鼠标回来恢复
- 鼠标移回 → 立即恢复 UI + 窗口透明度，3s 无操作后再次隐藏
- 点击正文区域 → 手动切换显隐（移动端也适用）

### 2. 文字变色 / 主题切换（CSS 变量 + JS 动态切换）
- 三种主题：默认(白底) → 护眼黄(sepia) → 夜间模式
- 点击右上角 ☾ 图标切换，localStorage 持久化
- 桌面模式下主题透明度微调，与窗口融合更自然

### 3. 老板键（全局快捷键）
- **Alt+`** — 一键隐藏窗口到系统托盘，再按恢复
- 窗口完全消失，不在任务栏显示，只在托盘图标

### 4. ESC / F11 键盘事件
- **ESC** — 退出全屏模式 + 切换页面 UI 显隐
- **F11** — 切换全屏模式（桌面模式由主进程控制）

### 5. 伪装模式（DOM 元素替换 + 定时器）
- **Alt+D** — 三档循环切换：
  - 正常模式 → 伪装 Excel → 伪装记事本 → 正常模式
- Excel 伪装：假工资表格，完整 Excel UI（菜单栏、Sheet标签、绿色标题栏）
- 记事本伪装：假备忘事项，完整记事本 UI（菜单栏、底部状态栏）
- 系统托盘菜单也可以切换伪装
- 30s 自动恢复（防忘记）

### 6. 其他功能
- 📊 顶部阅读进度条（2px 线条）
- 🔠 字体大小调节 (A+/A-)，localStorage 持久化
- ↑ 回到顶部按钮（滚动 300px 后出现）
- 💾 记忆阅读位置（关闭再打开自动跳到上次位置）
- 📚 底部目录快捷按钮
- 🔧 系统托盘图标（双击恢复窗口）
- 📐 窗口大小记忆（下次打开恢复上次尺寸）

---

## 文件结构

```
electron/
├── main.js           # 主进程：Django启动、窗口管理、老板键、伪装模式
├── preload.js        # 上下文桥：安全暴露 electronAPI 给前端
├── inject.js         # 桌面增强注入脚本（独立文件，避免转义问题）
├── package.json      # 项目配置 + electron-builder 打包配置
├── .npmrc            # 淘宝镜像源配置
├── assets/
│   └── icon.ico      # 应用图标
├── node_modules/     # 231 个 npm 包
│   ├── electron/     # v42.4.0 + Chromium 二进制
│   ├── electron-builder/ # v26.15.2
│   └── electron-store/   # v8.2.0
└── INSTALL_GUIDE.md  # 本文件
```

---

## 打包成 exe（可选）

```powershell
cd "C:\Users\admin\novel_project\electron"

# 打包成安装程序（.exe 安装包）
npm run build

# 或者打包成免安装便携版（单文件 .exe）
npm run build-portable
```

打包产物在 `dist/` 目录下。

---

## 快捷键汇总

| 快捷键 | 功能 |
|--------|------|
| **Alt+`** | 老板键：一键隐藏/恢复窗口 |
| **Alt+D** | 伪装模式切换（正常 → Excel → 记事本） |
| **F11** | 切换全屏 |
| **ESC** | 退出全屏 + 切换 UI 显隐 |
| **← / ↑** | 上一章 |
| **→ / ↓** | 下一章 |

---

## 故障排除

### 启动后看不到页面
- 确保 Django 在 18345 端口运行
- 手动启动：`cd novel_project && python manage.py runserver 127.0.0.1:18345`

### TypeError: Cannot read properties of undefined (reading 'on')
- **原因**：环境变量 `ELECTRON_RUN_AS_NODE=1` 导致 Electron 以纯 Node.js 模式运行
- **修复**：使用 `npm start`（已通过 start.js 自动清除该变量）
- 手动清除：`unset ELECTRON_RUN_AS_NODE && npm start`（Linux/Mac）或 `$env:ELECTRON_RUN_AS_NODE="" ; npm start`（PowerShell）

### 老板键不生效
- 可能被其他软件占用 `Alt+` 快捷键
- 修改 main.js 中的 `BOSS_KEY` 变量（如改为 `'CommandOrControl+H'`）

### 伪装模式恢复后页面异常
- 伪装恢复后会自动重新注入桌面增强脚本
- 如果仍有问题，刷新页面即可

### 如果需要完全重新安装
```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
cd "C:\Users\admin\novel_project\electron"
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
npm install --no-audit --no-fund
```