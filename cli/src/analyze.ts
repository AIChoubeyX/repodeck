import type { Report } from "./report";
export function analyzer(report: Report) {
	const dependencies = new Set<string>();
	const frameworks = new Set<string>();
	const known: Record<string, string> = {
		react: "React",
		next: "Next.js",
		express: "Express",
		flask: "Flask",
		fastapi: "FastAPI",
		django: "Django",
		streamlit: "Streamlit",
	};
	function add(name: string) {
		if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) return;
		dependencies.add(name);
		const framework = known[name.toLowerCase()];
		if (typeof framework === "string") frameworks.add(framework);
	}
	function inspect(path: string, text: string) {
		const file = path.split("/").pop();
		if (file === "package.json") {
			try {
				const pkg = JSON.parse(text);
				if (!pkg || typeof pkg !== "object" || Array.isArray(pkg))
					throw Error("Invalid package manifest");
				frameworks.add("Node.js");
				if (path === file) {
					if (typeof pkg.name === "string") report.projectName = pkg.name;
					if (typeof pkg.description === "string")
						report.description = pkg.description;
				}
				for (const group of [
					pkg.dependencies,
					pkg.devDependencies,
					pkg.peerDependencies,
					pkg.optionalDependencies,
				]) {
					if (group && typeof group === "object")
						Object.keys(group).forEach(add);
				}
			} catch {
				report.warnings.push("Could not parse a package manifest.");
			}
		}
		if (file?.startsWith("requirements") && file.endsWith(".txt")) {
			for (const line of text.split("\n")) {
				const name = line.match(/^\s*([\w.-]+)(?=\s|[<>=!~[]|$)/)?.[1];
				if (name) add(name);
			}
		}
		if (file === "pyproject.toml") {
			const project =
				text.split(/^\[project\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
			if (file === path) {
				report.projectName ??=
					project.match(/^name\s*=\s*["']([^"']+)/m)?.[1] ?? null;
				report.description ??=
					project.match(/^description\s*=\s*["']([^"']+)/m)?.[1] ?? null;
			}
			for (const match of (
				project.match(/^dependencies\s*=\s*\[([^\]]*)/m)?.[1] ?? ""
			).matchAll(/["']([\w.-]+)/g))
				add(match[1] ?? "");
		}
		if (path.endsWith(".py"))
			for (const m of text.matchAll(/^\s*(?:from|import)\s+(\w+)/gm)) {
				const framework = known[m[1] ?? ""];
				if (
					typeof framework === "string" &&
					["flask", "fastapi", "django", "streamlit"].includes(m[1] ?? "")
				)
					frameworks.add(framework);
			}
		if (/^readme\b/i.test(path)) {
			report.projectName ??= text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null;
			report.description ??=
				text
					.split(/\r?\n/)
					.find((line) => /^[\p{L}\d]/u.test(line))
					?.slice(0, 500) ?? null;
		}
	}
	return {
		inspect,
		finish() {
			report.frameworks = [...frameworks].sort();
			report.dependencies = [...dependencies].sort();
		},
	};
}
