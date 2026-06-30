#!/usr/bin/env python3
"""
Electron 依赖安装脚本 - 带进度条显示
使用 npm install 安装 electron 和 electron-builder
"""

import subprocess
import sys
import os
import time
import threading
import re

# ANSI 颜色码
GREEN = "\033[92m"
YELLOW = "\033[93m"
BLUE = "\033[94m"
CYAN = "\033[96m"
RED = "\033[91m"
BOLD = "\033[1m"
RESET = "\033[0m"
CLEAR_LINE = "\033[2K\r"

# 进度条宽度
BAR_WIDTH = 40

class InstallProgress:
    def __init__(self):
        self.current = 0
        self.total = 100
        self.status = "准备中..."
        self.done = False
        self.success = False
        self.packages_found = []
        self.lock = threading.Lock()

    def set_status(self, msg, progress=None):
        with self.lock:
            self.status = msg
            if progress is not None:
                self.current = min(progress, 100)

    def finish(self, success=True):
        with self.lock:
            self.done = True
            self.success = success
            self.current = 100 if success else self.current


def render_bar(current, total, width=BAR_WIDTH):
    """渲染进度条"""
    pct = min(current / total, 1.0) if total > 0 else 0
    filled = int(width * pct)
    bar = "█" * filled + "░" * (width - filled)
    return bar, int(pct * 100)


def spinner_thread(progress: InstallProgress):
    """动态进度条渲染线程"""
    spinners = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
    idx = 0
    while not progress.done:
        bar, pct = render_bar(progress.current, progress.total)
        spin = spinners[idx % len(spinners)]
        with progress.lock:
            status = progress.status

        line = (
            f"{CLEAR_LINE}"
            f"{CYAN}{spin}{RESET} "
            f"{BLUE}[{GREEN}{bar}{BLUE}]{RESET} "
            f"{BOLD}{pct:3d}%{RESET}  "
            f"{YELLOW}{status[:50]}{RESET}"
        )
        sys.stdout.write(line)
        sys.stdout.flush()
        idx += 1
        time.sleep(0.08)

    # 最终状态
    sys.stdout.write(CLEAR_LINE)
    sys.stdout.flush()


def set_npm_registry(prefer_taobao=True):
    """设置 npm 镜像源"""
    if prefer_taobao:
        registry = "https://registry.npmmirror.com"
        print(f"{CYAN}▶ 使用淘宝镜像加速下载：{registry}{RESET}")
    else:
        registry = "https://registry.npmjs.org"
        print(f"{CYAN}▶ 使用官方 npm 仓库{RESET}")

    subprocess.run(
        ["npm", "config", "set", "registry", registry],
        cwd=script_dir,
        capture_output=True
    )
    # electron 专用镜像
    subprocess.run(
        ["npm", "config", "set", "ELECTRON_MIRROR", "https://npmmirror.com/mirrors/electron/"],
        cwd=script_dir,
        capture_output=True
    )
    subprocess.run(
        ["npm", "config", "set", "electron_mirror", "https://npmmirror.com/mirrors/electron/"],
        cwd=script_dir,
        capture_output=True
    )


def parse_npm_output(line: str, progress: InstallProgress):
    """解析 npm 输出并更新进度"""
    line = line.strip()
    if not line:
        return

    # 匹配常见 npm 进度输出
    if "npm warn" in line.lower() or "npm notice" in line.lower():
        return  # 跳过警告

    if "reify:electron" in line.lower():
        progress.set_status("正在下载 Electron 核心...", 30)
    elif "reify:electron-builder" in line.lower():
        progress.set_status("正在下载 electron-builder...", 55)
    elif "reify:" in line.lower():
        pkg = line.split("reify:")[-1].strip().split(" ")[0][:30]
        progress.set_status(f"安装: {pkg}", progress.current + 0.5)
    elif "timing reifyNode" in line:
        progress.set_status("解析依赖树...", min(progress.current + 0.3, 90))
    elif "added" in line and "packages" in line:
        progress.set_status(line[:50], 95)
    elif "up to date" in line:
        progress.set_status("依赖已是最新", 95)
    elif "postinstall" in line.lower():
        progress.set_status("执行安装后脚本...", 88)
    elif "electron" in line.lower() and "downloading" in line.lower():
        progress.set_status("下载 Electron 二进制文件...", 70)


def run_install():
    print(f"\n{BOLD}{CYAN}╔══════════════════════════════════════════╗{RESET}")
    print(f"{BOLD}{CYAN}║     Electron 依赖安装 - 带进度显示       ║{RESET}")
    print(f"{BOLD}{CYAN}╚══════════════════════════════════════════╝{RESET}\n")

    print(f"{GREEN}✓{RESET} Node.js 版本检测")
    result = subprocess.run(["node", "--version"], capture_output=True, text=True)
    print(f"  Node: {result.stdout.strip()}")
    result = subprocess.run(["npm", "--version"], capture_output=True, text=True)
    print(f"  npm:  {result.stdout.strip()}\n")

    # 设置镜像
    set_npm_registry(prefer_taobao=True)
    print()

    # 初始化进度
    progress = InstallProgress()
    progress.set_status("初始化 npm install...", 5)

    # 启动进度条渲染线程
    spin_t = threading.Thread(target=spinner_thread, args=(progress,), daemon=True)
    spin_t.start()

    print()  # 给进度条留行

    # 启动 npm install 进程
    cmd = ["npm", "install", "--prefer-offline", "--no-audit", "--no-fund"]
    
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=script_dir,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1
        )

        progress.set_status("解析 package.json...", 10)
        all_output = []

        # 实时读取输出
        for line in proc.stdout:
            all_output.append(line)
            parse_npm_output(line, progress)

        proc.wait()
        return_code = proc.returncode

        if return_code == 0:
            progress.finish(success=True)
        else:
            progress.finish(success=False)
            spin_t.join(timeout=0.5)
            print(f"\n{RED}✗ 安装失败 (exit code {return_code}){RESET}")
            print(f"{YELLOW}--- 错误日志 ---{RESET}")
            for line in all_output[-30:]:
                print(line, end="")
            return False

    except FileNotFoundError:
        progress.finish(success=False)
        spin_t.join(timeout=0.5)
        print(f"\n{RED}✗ 找不到 npm 命令，请确认 Node.js 已安装{RESET}")
        return False

    except Exception as e:
        progress.finish(success=False)
        spin_t.join(timeout=0.5)
        print(f"\n{RED}✗ 安装异常: {e}{RESET}")
        return False

    spin_t.join(timeout=1.0)

    # 最终结果
    bar, _ = render_bar(100, 100)
    print(f"\n{GREEN}[{bar}] 100%{RESET}")
    print(f"\n{BOLD}{GREEN}✅ 安装完成！{RESET}")

    # 验证安装
    print(f"\n{CYAN}▶ 验证安装结果...{RESET}")
    checks = [
        ("electron", "node_modules/electron"),
        ("electron-builder", "node_modules/electron-builder"),
        ("electron-store", "node_modules/electron-store"),
    ]
    for pkg, path in checks:
        full_path = os.path.join(script_dir, path)
        if os.path.exists(full_path):
            print(f"  {GREEN}✓{RESET} {pkg}")
        else:
            print(f"  {YELLOW}⚠{RESET} {pkg} 未找到 (可能包名不同)")

    print(f"\n{BOLD}下一步：{RESET}")
    print(f"  启动应用：{CYAN}cd electron && npm start{RESET}")
    print(f"  打包应用：{CYAN}cd electron && npm run build{RESET}")
    return True


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    os.chdir(script_dir)
    success = run_install()
    sys.exit(0 if success else 1)
