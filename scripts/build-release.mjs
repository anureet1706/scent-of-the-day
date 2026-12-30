import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const modules = ['app.js', 'data.js', 'insights.js', 'picks.js', 'search-intent.js', 'weather.js'];
const checkOnly = process.argv.includes('--check');
const readText = async path => (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n');
const sources = await Promise.all(modules.map(readText));
const hash = createHash('sha256');
for (const [index, name] of modules.entries()) hash.update(name + '\0' + sources[index] + '\0');
hash.update(await readText('data/collection.json'));
const version = hash.digest('hex').slice(0, 16);
const release = 'releases/' + version + '/';

const html = await readText('index.html');
const entryPath = /(<script type="module" id="app-entry" src=")\.\/(?:releases\/[0-9a-f]{16}\/)?app\.js(?=">)/;
const stylePath = /(<link rel="stylesheet" href="\.\/styles\.css)(?:\?v=[0-9a-f]{16})?(?=">)/;
if (!entryPath.test(html)) throw new Error('The app entry script is missing from index.html.');
if (!stylePath.test(html)) throw new Error('The stylesheet is missing from index.html.');
const styleVersion = createHash('sha256').update(await readText('styles.css')).digest('hex').slice(0, 16);
const updatedHTML = html.replace(entryPath, (_, prefix) => prefix + './' + release + 'app.js')
  .replace(stylePath, (_, href) => href + '?v=' + styleVersion);
if (checkOnly && updatedHTML !== html) throw new Error('Run node scripts/build-release.mjs to publish this source version.');

if (!checkOnly) await mkdir(new URL(release, root), { recursive: true });
for (const [index, name] of modules.entries()) {
  const path = release + name;
  const existing = await readText(path).catch(error => {
    if (error.code === 'ENOENT' && !checkOnly) return null;
    throw error;
  });
  if (existing === null) {
    await writeFile(new URL(path, root), sources[index], { flag: 'wx' });
  } else if (existing !== sources[index]) {
    throw new Error('Release file does not match the source: ' + path);
  }
}
if (!checkOnly && updatedHTML !== html) await writeFile(new URL('index.html', root), updatedHTML);
console.log((checkOnly ? 'Verified ' : 'Prepared ') + release);
