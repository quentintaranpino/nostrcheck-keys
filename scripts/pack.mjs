/** The files for the stores, from what `npm run build` left in dist. */
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
// The tar of Windows and the one of macOS write zip, and git has its own.
for (const target of ['chromium', 'firefox']) execFileSync(process.platform == 'win32' ? 'C:/Windows/System32/tar.exe' : 'bsdtar', ['-a', '-cf', resolve(`dist/nostrcheck-keys-${version}-${target}.zip`), '-C', `dist/${target}`, ...await readdir(`dist/${target}`)], { stdio: 'inherit' });
execFileSync('git', ['archive', '--format=zip', '-o', `dist/nostrcheck-keys-${version}-source.zip`, 'HEAD'], { stdio: 'inherit' });
console.log(`dist/nostrcheck-keys-${version}-*.zip`);
