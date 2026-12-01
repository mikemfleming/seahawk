import { buildAtlas } from './atlas-data.js';
import {writeExploreIndex} from './explore-index.js';
import { build } from 'esbuild';
import { renderEntryContext } from './render-context.js';
import { cpSync, existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
if (!existsSync('web/index.html')) throw Error('Prepare the gallery before building. See README.md.');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('web', 'dist', { recursive: true });
const browserOptions = {
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
};
await build({ ...browserOptions, entryPoints: ['frontend/reader.jsx'], outfile: 'dist/gallery.js' });
await build({ ...browserOptions, entryPoints: ['frontend/explore.jsx'], external: ['./explore-data.js'], outfile: 'dist/explore.js' });
await build({ ...browserOptions, entryPoints: ['frontend/atlas.jsx'], outdir: 'dist/atlas' });
for (const file of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) {
  cpSync('node_modules/maplibre-gl/dist/' + file, 'dist/atlas/' + file);
}
await build({ ...browserOptions, entryPoints: ['local/editor.jsx'], outfile: 'node_modules/.cache/seahawk/editor.js' });
if (existsSync('content/entry-context.json')) {
  const context = JSON.parse(readFileSync('content/entry-context.json', 'utf8'));
  if(existsSync('content/weekly-context.json'))context.weekly=JSON.parse(readFileSync('content/weekly-context.json','utf8'));
  const searchEntries=[];
  writeFileSync('dist/index.html', renderEntryContext(readFileSync('web/index.html', 'utf8'), context, existsSync('content/corrections.json')?JSON.parse(readFileSync('content/corrections.json','utf8')):{},undefined,existsSync('content/artifacts.json')?JSON.parse(readFileSync('content/artifacts.json','utf8')):{items:[]},searchEntries));
  writeExploreIndex('dist',searchEntries);
  writeFileSync('dist/atlas/locations.geojson', JSON.stringify(buildAtlas(readFileSync('Seahawk-location-register.md', 'utf8'), searchEntries)));
}
console.log('Built the static notebook in dist/. Optional local reading aids; no account service or database required.');
