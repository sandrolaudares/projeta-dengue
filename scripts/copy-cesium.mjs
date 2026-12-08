// Copia o build estático do CesiumJS (Assets, Workers, ThirdParty, Widgets e Cesium.js) para public/cesium,
// como no quickstart do Cesium. Roda antes de `next build` e `next dev`; public/cesium não vai para o git.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const src = join(process.cwd(), 'node_modules', 'cesium', 'Build', 'Cesium');
const dst = join(process.cwd(), 'public', 'cesium');
if (!existsSync(src)) {
  console.error('cesium não instalado (node_modules/cesium/Build/Cesium)');
  process.exit(1);
}
mkdirSync(dst, { recursive: true });
for (const p of ['Cesium.js', 'Assets', 'Workers', 'ThirdParty', 'Widgets']) {
  cpSync(join(src, p), join(dst, p), { recursive: true });
}
console.log('cesium copiado para public/cesium');
