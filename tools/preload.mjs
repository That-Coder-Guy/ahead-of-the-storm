// node tools/preload.mjs   Rewrites the <link rel="modulepreload"> block in index.html from the real import graph, so the browser
// fetches every file at once instead of discovering them one round trip after another. Run it after adding or removing a module.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seen = [];
(function visit(file) {
  if (seen.includes(file)) return; seen.push(file);
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  for (const m of text.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"`;]*?from\s*'(\.[^']+)'|(?:^|\n)import\s*'(\.[^']+)'|^\s*(?:\w+: '(\.\/[\w/.-]+\.js)',?\s*)+/gm)) {
    for (const s of m[0].matchAll(/'(\.[^']+\.js)'/g)) visit(path.posix.join(path.posix.dirname(file), s[1]));
  }
})('src/main.js');
const page = path.join(ROOT, 'index.html'), html = fs.readFileSync(page, 'utf8');
const three = html.match(/"three":"([^"]+)"/)[1];
const links = [three, three.replace('three.module.js', 'three.core.js')].map(u => `<link rel="modulepreload" href="${u}" crossorigin>`).concat(seen.map(f => `<link rel="modulepreload" href="${f}">`));
const out = html.replace(/<!-- preload -->[\s\S]*?<!-- \/preload -->/, `<!-- preload -->\n${links.join('\n')}\n<!-- /preload -->`);
if (out !== html) fs.writeFileSync(page, out);
console.log(`${seen.length} modules preloaded`);
