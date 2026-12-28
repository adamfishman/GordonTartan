import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "gordon-tartan",
		compatibilityDate: "2026-10-19",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "@astrojs/cloudflare/entrypoints/server",
		env: {
			DB: bindings.d1({
				name: "gordon-tartan-db",
				id: "e0e62aa5-5586-4370-b7d9-e960a8a31437",
			}),
			// Secrets must be listed here to load from .dev.vars; see the README for setting them
			ADMIN_TOKEN: bindings.secret(),
		},
	},
});
