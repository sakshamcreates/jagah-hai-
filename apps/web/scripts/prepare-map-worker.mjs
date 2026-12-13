import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const root = dirname(require.resolve('maplibre-gl/package.json'));
const destination = new URL('../public/maplibre/', import.meta.url);
await mkdir(destination, { recursive: true });
for (const name of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) {
  await copyFile(join(root, 'dist', name), new URL(name, destination));
}
await copyFile(join(root, 'LICENSE.txt'), new URL('LICENSE.txt', destination));
