import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { defaults, Problem, prepare, unsafe } from "./ai/context";
import { basic } from "./ai/intelligence";
import { sensitive } from "./filter";
import { investigate } from "./investigation";
import { publicPath, select } from "./selection";
import { intelligence, operations, suspect } from "./semantic";

const safe = (s: string) =>
	!sensitive.test(s) &&
	!unsafe(s, "") &&
	!/(?:gsk_|gh[pousr]_|AIza|\bsk-|AKIA|[A-Za-z0-9_]{36,})/i.test(s);
export function preview(path: string, audit?: string) {
	const { report, rows, links, map, eligible } = select(path, {}, !!audit);
	if (!report.selectedFiles.length)
		throw new Problem(
			"Presentation ineligible. No safe implementation files. Select an application folder with source code.",
		);
	const plan = prepare(report, defaults, "", true);
	const { detectedFacts = [], analysisMetadata: meta } = basic(plan);
	const name = basename(resolve(path)).trim();
	if (!safe(name) || !/^[\w-][\w. -]{0,79}$/.test(name))
		throw new Problem("Use a short, non-sensitive repository folder name.");
	for (const chunk of plan.batches.flat()) {
		const row = rows.get(chunk.path);
		if (row) {
			row.analyzed = true;
			row.reason = "selected and analyzed";
		}
	}
	for (const row of rows.values())
		if (row.selected && !row.analyzed)
			row.reason = "duplicate content or context safety filter";
	const candidates: {
		title: string;
		path: string;
		line: number;
		group: string;
		score: number;
	}[] = [];

	for (const chunk of plan.batches.flat()) {
		const row = rows.get(chunk.path);
		if (!row || !publicPath(chunk.path)) continue;
		let section = "purpose";
		for (const [offset, raw] of chunk.content.split("\n").entries()) {
			const line = raw.trim();
			if (!line || line.length > 1200 || suspect.test(line)) continue;
			const record = (title: string, score: number) => {
				if (!safe(title) || !/^[-\w ./+:#()[\]{}*]{1,120}$/.test(title)) return;
				candidates.push({
					title,
					path: chunk.path,
					line: chunk.startLine + offset,
					group: `${row.module} / ${row.category}`,
					score,
				});
			};
			if (row.category === "Documentation") {
				if (line.startsWith("#")) {
					const keys: Record<string, RegExp> = {
						planned: /future|roadmap|planned/,
						problem: /problem|motivation/,
						users: /audience|users/,
						limitations: /limitations|constraints/,
						architecture: /architecture|design/,
						stack: /technolog|stack/,
						usage: /setup|usage|install/,
						features: /features|capabilities/,
					};
					section =
						Object.entries(keys).find(([, re]) =>
							re.test(line.toLowerCase()),
						)?.[0] ?? "purpose";
				} else if (
					/^[-* ]*[a-z][a-z .,()-]{14,98}$/i.test(line) &&
					!/(?:https?|www|email|contact|copyright|license|run |install |npm |instructions?|previous|please|you must)/i.test(
						line,
					)
				)
					record(
						"Doc " +
							section +
							": " +
							line.replace(/^[-* ]+/, "").replaceAll(",", ""),
						section === "purpose" ? 124 : 93,
					);
				continue;
			}
			if (/^(?:#|\/\/|\/\*|\*)/.test(line)) continue;
			if (/hello[ ,]+world/i.test(line)) record("Hello World", 130);
			if (/viteLogo|next\.svg|create-react-app|reactLogo/.test(line))
				record("Framework starter", 130);
			const comparison =
				/\bif\s+\w+\[['"]([a-zA-Z_]{2,24})['"]\]\s*==\s*\w+/.exec(line)?.[1];
			if (comparison) record(`Match rows by ${comparison}`, row.score + 34);
			const group = /^(\w+)\s*=\s*\w+\[['"]([a-zA-Z_]{2,24})['"]\]/.exec(line);
			if (
				group &&
				chunk.content.includes(`[${group[1]}] = `) &&
				chunk.content.includes(`.get(${group[1]},`)
			)
				record(`Group rows by ${group[2]}`, row.score + 34);
			const metric = /\b(mean_squared_error|f1_score|accuracy_score)\(/.exec(
				line,
			)?.[1];
			if (metric)
				record(`Evaluate with ${metric.replaceAll("_", " ")}`, row.score + 32);
			if (/\bLinearRegression\s*\(/.test(line))
				record("Estimate the target with linear regression", row.score + 32);
			for (const [re, title] of operations)
				if (re.test(line)) record(title, row.score + 30);
			const name = /(?:^|\s)(?:def|function|fn|func|fun)\s+(\w+)\s*\(/.exec(
				line,
			)?.[1];
			if (name) record(`Declares ${name}`, row.score + 23);
		}
	}
	for (const fact of detectedFacts) {
		const { path, startLine: line } = fact.evidence;
		const row = rows.get(path);
		if (!row) continue;
		row.findings++;
		if (!publicPath(path)) continue;
		let title = "",
			weight = 0;
		const n = fact.name;
		if (fact.kind === "route") {
			title = n;
			weight = /health|ping|status/i.test(n) ? -35 : 35;
		} else if (fact.kind === "schema") {
			title = `Schema: ${n}`;
			weight = 12;
		} else if (fact.kind === "symbol" && /^[\w]{3,54}$/.test(n)) {
			title = `Declares ${n}`;
			weight = 15;
		} else if (fact.kind === "behavior") {
			if (/model fit|\.fit\(/i.test(n)) title = "Calls model fit";
			else if (/\.predict\(/i.test(n)) title = "Calls model prediction";
			else if (/train_test_split/.test(n))
				title = "Splits training and test data";
			else if (
				/Creates an Express application|Displays a Streamlit title|Returns JSX markup/.test(
					n,
				)
			)
				title = n;
			else if (/SQL (?:SELECT|INSERT|UPDATE|DELETE)/i.test(n))
				title = "Executes a SQL operation";
			weight = 25;
		} else if (fact.kind === "framework") {
			title =
				(row.category === "Manifest"
					? "Manifest lists "
					: "Framework signal: ") + n;
			weight = -18;
		} else if (fact.kind === "entry") {
			title = "Potential entry point";
			weight = -15;
		}
		if (!title || !safe(title) || !/^[-\w ./+:#()[\]{}*]{1,120}$/.test(title))
			continue;
		const group = `${row.module} / ${row.category}`;
		if (group.length > 140) continue;
		candidates.push({ title, path, line, group, score: row.score + weight });
	}
	const findings: { title: string; path: string; line: number }[] = [],
		groups: string[] = [];
	const used = new Set<string>(),
		modules = new Set<string>(),
		perFile = new Map<string, number>();
	candidates.sort((a, b) => b.score - a.score);
	for (const limit of [1, 2, 4, 12]) {
		const turns = new Map<string, number>();
		for (const item of candidates) {
			const row = rows.get(item.path);
			if (!row) continue;
			const key = item.title.toLowerCase();
			if (
				used.has(key) ||
				findings.length >= 40 ||
				(perFile.get(item.path) ?? 0) >= limit ||
				(turns.get(row.module) ?? 0) >= limit
			)
				continue;
			turns.set(row.module, (turns.get(row.module) ?? 0) + 1);
			used.add(key);
			perFile.set(item.path, (perFile.get(item.path) ?? 0) + 1);
			modules.add(row.module);
			row.evidence = true;
			findings.push({ title: item.title, path: item.path, line: item.line });
			groups.push(item.group);
		}
	}
	const imports = [
		...new Set(
			links
				.filter(
					(l) =>
						rows.get(l.from)?.analyzed &&
						rows.get(l.to)?.analyzed &&
						publicPath(l.from) &&
						publicPath(l.to),
				)
				.sort(
					(a, b) =>
						Number(rows.get(b.from)?.evidence) -
						Number(rows.get(a.from)?.evidence),
				)
				.map((l) => `${l.from} -> ${l.to}`)
				.filter((s) => s.length <= 100),
		),
	].slice(0, 12);
	const missing = new Set(
		[...rows.values()]
			.filter(
				(r) => r.score >= 80 && !modules.has(r.module) && publicPath(r.path),
			)
			.map((r) => r.module),
	);
	const warnings = [...missing]
		.slice(0, 8)
		.map((m) => `No transferred finding for ${m.slice(0, 100)}`);
	if (
		[...rows.values()].some(
			(r) =>
				/(^|\/)(readme\b|architecture\.)/i.test(r.path) &&
				r.reason === "possibleSecret",
		)
	) {
		warnings.unshift(
			"Documentation excluded by sensitive content filter. Review README and architecture files locally.",
		);
		warnings.splice(8);
	}
	const tags = (items: string[]) =>
		items.filter((s) => safe(s) && /^[\w.+#/ -]{1,48}$/.test(s)).slice(0, 48);
	const total = report.statistics.totalFilesDiscovered;
	const investigation = investigate(map, rows, total);
	const result = {
		name,
		fingerprint: createHash("sha256")
			.update(plan.fingerprint + investigation.digest)
			.digest("hex"),
		languages: tags(report.languages),
		frameworks: tags(report.frameworks),
		coverage: { selected: report.statistics.includedFiles, total },
		findings,
		metrics: {
			version: 2,
			investigation,
			eligible,
			selected: report.statistics.includedFiles,
			analyzed: meta.filesAnalyzed,
			excluded: total - eligible,
			partial: meta.filesPartial,
			modules: [...modules],
			warnings,
			groups,
			imports,
		},
	};
	while (
		investigation.facts.length &&
		Buffer.byteLength(JSON.stringify(result)) > 46000
	)
		investigation.facts.pop();
	if (audit) {
		const files = Array.from(rows.values(), (r) =>
			publicPath(r.path)
				? r
				: { ...r, path: "[redacted]", module: "[redacted]" },
		);
		writeFileSync(
			audit,
			JSON.stringify(
				{
					files,
					metrics: result.metrics,
					transferBytes: Buffer.byteLength(JSON.stringify(result)),
					findingCount: findings.length,
					duplicateTitles: findings.length - used.size,
					evidenceCount: findings.length,
				},
				null,
				2,
			),
			{ flag: "wx", mode: 0o600 },
		);
	}
	return result;
}

export function origin(value: string) {
	const url = new URL(value);
	if (
		url.origin !== value ||
		!(
			url.protocol === "https:" ||
			(url.protocol === "http:" &&
				["localhost", "127.0.0.1"].includes(url.hostname))
		)
	)
		throw new Problem("Use an HTTPS origin or local development URL.");
	return value;
}
function openPage(url: string) {
	const [program, args]: [string, string[]] =
		process.platform === "win32"
			? [
					resolve(
						process.env.SystemRoot || "C:/Windows",
						"System32",
						"rundll32.exe",
					),
					["url.dll,FileProtocolHandler", url],
				]
			: process.platform === "darwin"
				? ["/usr/bin/open", [url]]
				: ["/usr/bin/xdg-open", [url]];
	console.log("Open in your trusted browser", url);
	spawn(program, args, { windowsHide: true, stdio: "ignore", detached: true })
		.on("error", () => console.log("Open the printed URL manually."))
		.unref();
}
const poll = z.discriminatedUnion("state", [
	z.object({ state: z.literal("approved"), account: z.email() }),
	z.object({ state: z.enum(["pending", "rejected"]) }),
]);
type IO = {
	post: (body: object) => Promise<unknown>;
	open: (url: string) => void;
	wait: () => Promise<void>;
	confirm: (
		account: string,
		payload: ReturnType<typeof preview>,
	) => Promise<boolean>;
};
export async function connect(base: string, path: string, io: IO) {
	origin(base);
	console.log("Mapping repository and investigating core modules locally…");
	const payload = preview(path);
	console.log(
		"Verifying project purpose and architecture",
		payload.metrics.investigation.coverage,
	);
	const review = intelligence(payload);
	console.log("Presentation eligibility", review.eligibility);
	if (review.eligibility.status !== "eligible")
		throw new Problem(
			review.eligibility.reason + " " + review.eligibility.action,
		);
	if (review.knowledge?.status !== "complete")
		throw new Problem(
			"Incomplete analysis. Select a focused application with a verifiable workflow.",
		);
	console.log(
		"Selected",
		payload.coverage.selected,
		"of",
		payload.coverage.total,
		"files. Analyzed",
		payload.metrics.analyzed,
		"files. Findings:",
		payload.findings.length,
	);
	for (const warning of payload.metrics.warnings) console.log(warning);
	const secret = randomBytes(32).toString("hex");
	const { id } = z
		.object({ id: z.uuidv4() })
		.parse(await io.post({ action: "start", secret }));
	const device = { id, secret };
	let complete = false;
	try {
		console.log("Check this connection ID before approving", id);
		io.open(`${base}/connect/${id}`);
		for (let i = 0; i < 108; i++) {
			await io.wait();
			const status = poll.parse(await io.post({ ...device, action: "poll" }));
			if (status.state === "rejected")
				throw new Problem("Connection rejected.");
			if (status.state !== "approved") continue;
			if (!(await io.confirm(status.account, payload)))
				throw new Problem("Cancelled. Repository details stayed local.");
			const { projectId } = z
				.object({ projectId: z.uuidv4() })
				.parse(await io.post({ ...device, action: "transfer", payload }));
			complete = true;
			console.log("Repository connected. Opening your workspace.");
			io.open(`${base}/playground/${projectId}`);
			return;
		}
		throw new Problem("Connection timed out. Run repodeck init again.");
	} finally {
		if (!complete)
			await io.post({ ...device, action: "cancel" }).catch(() => {});
	}
}
export async function init(path: string, server: string) {
	const base = origin(server);
	if (!process.stdin.isTTY)
		throw new Problem("Open an interactive terminal to review the transfer.");
	console.log(
		"Scanning and ranking locally. Confirm your account in the browser. Destination",
		base,
	);
	const controller = new AbortController();
	const stop = () => controller.abort();
	process.once("SIGINT", stop);
	try {
		await connect(base, path, {
			open: openPage,
			wait: () => sleep(5000, undefined, { signal: controller.signal }),
			async post(body) {
				const cancel = "action" in body && body.action === "cancel";
				const timeout = AbortSignal.timeout(cancel ? 3000 : 12000);
				const r = await fetch(`${base}/api/v1/cli`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					redirect: "error",
					body: JSON.stringify(body),
					signal: cancel
						? timeout
						: AbortSignal.any([timeout, controller.signal]),
				});
				if (!r.ok)
					throw new Problem(
						r.status === 410
							? "Session expired or already used. Start again."
							: r.status === 429
								? "Too many requests. Try later."
								: r.status === 503
									? "Check the server and database migrations."
									: "Connection request was refused. Check the destination and metadata.",
					);
				return r.json();
			},
			async confirm(account, payload) {
				console.log(
					"Review all metadata including any documentation excerpts before sharing with",
					base,
				);
				console.log(JSON.stringify(payload, null, 2));
				console.log("Authorizing account", account);
				const rl = createInterface({
					input: process.stdin,
					output: process.stdout,
				});
				rl.once("SIGINT", stop);
				try {
					return (
						(await rl.question(
							"Review the account, documentation excerpts, operations, identifiers and paths above. No raw code files. Type SEND to transfer, or Enter to cancel. ",
							{ signal: controller.signal },
						)) === "SEND"
					);
				} finally {
					rl.close();
				}
			},
		});
	} catch (error) {
		if (controller.signal.aborted)
			throw new Problem(
				"Connection interrupted. Check the dashboard before retrying.",
			);
		throw error;
	} finally {
		process.removeListener("SIGINT", stop);
	}
}
