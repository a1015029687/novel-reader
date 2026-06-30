// start.js — 启动 Electron 应用（确保不被 ELECTRON_RUN_AS_NODE 干扰）
const { spawn } = require('child_process');
const path = require('path');

// 关键：删除 ELECTRON_RUN_AS_NODE 环境变量
// 否则 Electron 会以纯 Node.js 模式运行，所有 API 都会 undefined
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const electronPath = require('electron');
const appDir = path.resolve(__dirname);

console.log('[start.js] Launching Electron from:', electronPath);
console.log('[start.js] App directory:', appDir);
console.log('[start.js] ELECTRON_RUN_AS_NODE removed from env');

const child = spawn(electronPath, [appDir], {
  stdio: 'inherit',
  env: env,
  windowsHide: false,
});

child.on('close', (code, signal) => {
  if (code !== null) {
    process.exit(code);
  }
  console.error(electronPath, 'exited with signal', signal);
  process.exit(1);
});

process.on('SIGINT', () => {
  child.kill('SIGINT');
});
process.on('SIGTERM', () => {
  child.kill('SIGTERM');
});