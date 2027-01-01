/** One manifest for both browsers. Only the background and the Firefox id differ. */
const manifest = (target, version) => ({
	manifest_version: 3,
	name: 'nostrcheck keys',
	description: '__MSG_description__',
	default_locale: 'en',
	version,
	icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png', 192: 'icons/192.png' },
	action: { default_popup: 'popup.html', default_title: 'nostrcheck keys', default_icon: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' }, ...(target == 'firefox' ? { default_area: 'navbar' } : {}) },
	permissions: ['storage', 'alarms', 'activeTab', ...(target == 'firefox' ? [] : ['favicon', 'scripting'])],
	// The same pages as the content scripts, to renew them after an update.
	...(target == 'firefox' ? {} : { host_permissions: ['http://*/*', 'https://*/*'] }),
	background: target == 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' },
	content_scripts: [
		{ matches: ['http://*/*', 'https://*/*'], js: ['bridge.js'], run_at: 'document_start', all_frames: false },
		{ matches: ['http://*/*', 'https://*/*'], js: ['provider.js'], run_at: 'document_start', all_frames: false, world: 'MAIN' },
	],
	content_security_policy: {
		extension_pages: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src https: wss: ws://localhost:* ws://127.0.0.1:*; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
	},
	...(target == 'firefox'
		? { browser_specific_settings: { gecko: { id: 'keys@nostrcheck-keys', strict_min_version: '140.0', data_collection_permissions: { required: ['personallyIdentifyingInfo'] } }, gecko_android: { strict_min_version: '142.0' } } }
		: { minimum_chrome_version: '116' }),
});

export { manifest };
