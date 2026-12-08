import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { buildSync } from 'esbuild';
const root = fileURLToPath(new URL('../../..', import.meta.url));
const app = fileURLToPath(new URL('..', import.meta.url));
const PET_SHARED_MODULES = ['pet-appearance', 'pet-format', 'desktop-pet-layout', 'desktop-pet-sprite', 'desktop-pet-motion', 'dashboard-range'];
let numberBundle;
export function stagePet(ui) {
  // Bundle the actual dashboard component; keep the rest of the dashboard out.
  if (!numberBundle) {
    const result = buildSync({
      entryPoints: [join(root, 'packages/dashboard/src/pet/number-renderer.tsx')],
      bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic',
      target: 'es2022', minify: true, write: false, metafile: true,
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    if (Object.keys(result.metafile.inputs).some(name => /@heroui|recharts/.test(name))) {
      throw new Error('Pet number renderer must not bundle dashboard UI libraries');
    }
    numberBundle = result.outputFiles[0].text;
  }
  writeFileSync(join(ui, 'pet-numbers.js'), numberBundle);
  cpSync(join(root, 'packages/dashboard/node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2'), join(ui, 'pet-number-font.woff2'));
  const transpile = path => ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  for (const name of PET_SHARED_MODULES) writeFileSync(join(ui, `${name}.js`), transpile(join(app, 'src/pet/shared', `${name}.ts`)));
  writeFileSync(join(ui, 'pet-sync-feedback.js'), transpile(join(root, 'packages/core/src/pet-sync-feedback.ts')));
  for (const file of ['pet.html', 'pet.css', 'pet.js', 'pet-model.mjs']) cpSync(join(app, 'src/pet', file), join(ui, file));
  if (process.platform === 'win32') {
    const html = join(ui, 'pet.html');
    writeFileSync(html, readFileSync(html, 'utf8').replace('class="desktop-pet-root"', 'class="desktop-pet-root desktop-pet-root--win"'));
  }
  cpSync(join(app, 'src/pet/desktop-pet.css'), join(ui, 'desktop-pet.css'));
  mkdirSync(join(ui, 'pets'), { recursive: true });
  for (const id of ['hawking', 'yoyo', 'click']) cpSync(join(app, 'src/pet/assets', `${id}.webp`), join(ui, 'pets', `${id}.webp`));
}
