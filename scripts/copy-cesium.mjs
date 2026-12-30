// 把 Cesium 的运行时静态资源（Workers / Assets / Widgets / ThirdParty）复制到 public/cesium。
// Cesium 的 ESM 构建通过 CESIUM_BASE_URL 定位这些文件；next.config.ts 里把它注入为 '/cesium'。
// 在 predev / prebuild 阶段执行，因此本地开发与 Docker(npm run build) 都会自动生成，无需入库。
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve('node_modules/cesium/Build/Cesium');
const dest = path.resolve('public/cesium');

if (!fs.existsSync(path.join(src, 'Workers'))) {
  console.error('[copy-cesium] Cesium build assets not found. Run `npm install` first.');
  process.exit(1);
}

fs.mkdirSync(dest, { recursive: true });
const copyRecursive = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, entry.name);
    const d = path.join(to, entry.name);
    if (entry.isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
};
for (const dir of ['Workers', 'Assets', 'Widgets', 'ThirdParty']) {
  copyRecursive(path.join(src, dir), path.join(dest, dir));
}
// UMD 单文件构建：页面用 <script> 直接加载，避免 webpack 处理 Cesium 的 ESM worker chunk
fs.copyFileSync(path.join(src, 'Cesium.js'), path.join(dest, 'Cesium.js'));

console.log('[copy-cesium] Cesium assets copied to public/cesium');
