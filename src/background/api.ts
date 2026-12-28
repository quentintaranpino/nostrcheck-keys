/** The extension API with promises, under the name each browser gives it. */
const api: typeof chrome = (globalThis as unknown as { browser?: typeof chrome }).browser ?? globalThis.chrome;

const now = (): number => Math.floor(Date.now() / 1000);

export { api, now };
