import { basename, extname } from "node:path";
export const skipDir =
	/^(node_modules|\.git|\.hg|\.svn|\.next|\.nuxt|\.turbo|\.venv|venv|env|vendor|dist|out|build|target|coverage|bin|obj|\.gradle|\.idea|\.vscode|\.ssh|\.aws|\.azure|\.kube|\.config|\.docker|\.gnupg|\.terraform|\.tox|\.yarn|\.pnpm-store|.*cache.*|.*\.egg-info)$/i;
export const sensitive =
	/(\.env(?:$|[._-])|^env\.|^\.env|^\.flaskenv|^\.dev\.vars|^\.envrc|^\.git-credentials|^\.dockercfg|^\.sentryclirc|^\.npmrc|^\.terraformrc|^\.vault|^\.pgpass|^\.my\.cnf|^\.authinfo|^\.boto|^client[_-]?secrets?|^\.firebase|^\.pypirc|secret|credential|password|passwd|token|private.?key|api.?key|service.?account|firebase.admin|auth(?:rc|\.json)|^id_(rsa|dsa|ecdsa|ed25519)|^\.(npmrc|pypirc|netrc|gitconfig|yarnrc|htpasswd)|kubeconfig|\.tfvars|[.](pem|der|crt|cer|key|pfx|p12|jks|keystore|kdbx|asc|gpg|pub|cert)(\.|$))/i;
const languages: Record<string, string> = {
	js: "JavaScript",
	jsx: "JavaScript",
	mjs: "JavaScript",
	cjs: "JavaScript",
	ts: "TypeScript",
	tsx: "TypeScript",
	cts: "TypeScript",
	mts: "TypeScript",
	py: "Python",
	ipynb: "Python",
	java: "Java",
	c: "C",
	cpp: "C++",
	cc: "C++",
	cxx: "C++",
	hpp: "C++",
	h: "C/C++",
	go: "Go",
	rs: "Rust",
	css: "CSS",
	html: "HTML",
	sql: "SQL",
	prisma: "Prisma",
};
export function classify(path: string) {
	const name = basename(path).toLowerCase();
	const ext = extname(name).slice(1);
	const language = Object.hasOwn(languages, ext)
		? (languages[ext] ?? null)
		: null;
	if (
		/(\.min\.|\.generated\.|\.bundle\.|\.d\.ts$|^repodeck.*\.json$|lock\.json$|^yarn\.lock|lock\.yaml$)/.test(
			name,
		)
	)
		return;
	const doc = /^readme\b|\.(mdx?|rst|adoc)$/.test(name);
	const manifest =
		/^(package\.json|requirements[\w.-]*\.txt|pyproject\.toml|pom\.xml|build\.gradle(\.kts)?|setup\.py|pipfile|go\.mod|cargo\.toml|cmakelists\.txt)$/.test(
			name,
		);
	const config =
		manifest ||
		/^(dockerfile|makefile)|\.(json|toml|ya?ml|ini|xml|properties)$/.test(name);
	if (!language && !doc && !config) return;
	const entry =
		!!language &&
		/^(index|main|app|server|manage|run|page|wsgi|asgi|streamlit_app|.*application)\./.test(
			name,
		);
	const rules: [boolean, string][] = [
		[name.startsWith("readme"), "README"],
		[manifest, "Dependency manifest"],
		[entry, "Potential entry point"],
		[/architecture/i.test(path) && doc, "Architecture documentation"],
		[/schema|\.prisma$|migrations?\//i.test(path), "Database schema"],
		[
			/(^|\/)(api|routes?|controllers?|core|services?|domain|models?)(\/|\.)/i.test(
				path,
			),
			"API or core logic",
		],
		[config, "Configuration"],
		[/(\btest[s]?\b|__tests__|\.spec\.|test_)/i.test(path), "Tests"],
		[doc, "Documentation"],
		[true, "Source"],
	];
	const priority = rules.findIndex(([match]) => match);
	return {
		path,
		language,
		doc,
		config,
		entry,
		priority,
		reason: rules[priority]?.[1] ?? "Source",
	};
}
// Drop the whole file so multiline values cannot leak through adjacent lines.
export const suspicious =
	/(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization|database_url|client[_-]?key)["']?\s*(?::|=)\s*\S|-----BEGIN [^-]*(?:PRIVATE KEY|CERTIFICATE)|(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_\w{12,}|github_pat_|sk-[\w-]{12,}|AIza[\w-]{30,}|xox[baprs]-|bearer\s+[\w.-]{8,}|eyJ[\w-]+\.[\w-]+\.|:\/\/[^/\s]+:[^/\s]+@/i;
