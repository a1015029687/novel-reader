# 小说阅读器 — Electron 桌面版

> 将 Django 小说网站打包成 Windows 桌面应用

---

## 快速开始

### 第一次使用

```bash
# 进入 electron 目录
cd electron

# 一键安装 + 启动
setup_and_run.bat
```

### 日常启动

```bash
cd electron
npm start
```

### 打包成 .exe

```bash
cd electron
build.bat
```

---

## 功能说明

| 功能 | 实现方式 | 快捷键 |
|------|----------|--------|
| 鼠标移出窗口隐藏 UI | `mouseleave` 事件 + CSS 动画 | 自动触发 |
| 鼠标进入显示 UI | `mouseenter` 事件 | 自动触发 |
| 文字变色主题 | CSS 变量 + JS 动态切换 | 点击月亮图标 |
| 老板键隐藏窗口 | Electron `globalShortcut` | `Alt + `` |
| 全屏切换 | Electron `setFullScreen()` | `F11` |
| 退出全屏 | IPC 通信 + F11/ESC | `Esc` / `F11` |
| 伪装 Excel 模式 | DOM 元素替换 + 定时器 | `Alt + D` |
| 系统托盘图标 | Electron `Tray` | 右键托盘 |
| 记忆阅读位置 | localStorage | 自动 |
| 窗口大小记忆 | electron-store | 自动 |

---

## 伪装模式说明

按 `Alt+D` 后，界面立即变成 Excel 电子表格样式：
- 标题栏显示「Microsoft Excel - 工作簿1」
- 显示假的工资表数据
- **30 秒后自动恢复**（防止忘记）
- 再按一次 `Alt+D` 立即恢复

---

## 目录结构

```
electron/
├── main.js           ← Electron 主进程（老板键、窗口、托盘）
├── preload.js        ← 前后端安全桥
├── package.json      ← 依赖配置
├── create_icon.py    ← 图标生成脚本
├── assets/           ← 图标文件（自动生成）
│   ├── icon.ico
│   └── icon.png
├── setup_and_run.bat ← 一键安装启动
└── build.bat         ← 打包脚本
```

---

## 环境要求

- Windows 10/11
- Node.js 18+（[下载](https://nodejs.org)）
- Python 3.8+（已安装 Django）
- WebView2 运行时（Win10/11 自带）

---

## 常见问题

**Q: 启动后空白页？**  
等 5-10 秒，Django 需要时间启动

**Q: 老板键没反应？**  
检查是否有其他软件占用了 `Alt+`` 快捷键

**Q: 打包后无法运行？**  
需要在 extraResources 中包含 Python 环境，或使用 PyInstaller 先打包 Django 部分
