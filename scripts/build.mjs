/** Builds dist/chromium and dist/firefox from the same source. Not minified, so it can be read. */
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { manifest } from './manifest.mjs';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));

for (const target of ['chromium', 'firefox']) {
	const out = `${process.env.OUT || 'dist'}/${target}`;
	await rm(out, { recursive: true, force: true });
	await mkdir(out, { recursive: true });
	await build({
		entryPoints: { background: 'src/background/index.ts', bridge: 'src/content/bridge.ts', provider: 'src/content/provider.ts', popup: 'src/ui/popup.tsx', prompt: 'src/ui/prompt.tsx', ui: 'src/ui/ui.css' },
		outdir: out, bundle: true, format: 'iife', target: ['chrome116', 'firefox128'], jsx: 'automatic', jsxImportSource: 'preact', external: ['icons/*'], define: { VERSION: JSON.stringify(version) }, charset: 'utf8', legalComments: 'inline', logLevel: 'warning',
	});
	await cp('static/icons', `${out}/icons`, { recursive: true });
	await cp('static/_locales', `${out}/_locales`, { recursive: true });
	for (const page of ['popup.html', 'prompt.html']) await cp(`src/ui/${page}`, `${out}/${page}`);
	await writeFile(`${out}/manifest.json`, `${JSON.stringify(manifest(target, version), null, '\t')}\n`);
	console.log(`${out} ${version}`);
}
