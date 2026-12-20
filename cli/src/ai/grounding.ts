import type { Chunk, Ref } from "./schema";
export class Diagnostic extends Error {
	constructor(
		reason: string,
		readonly needed = "implementation",
	) {
		super(reason);
	}
}

const manifest =
	/(?:^|\/)(?:package\.json|requirements[^/]*\.txt|pyproject\.toml)$/i;
const implementation = /\.(?:[cm]?[jt]sx?|py|sql)$/i;
const metric =
	/\b(?:accuracy|latency|coverage|precision|recall|f1|throughput|auc|rmse|mae|performance|scalability|speedup|faster|requests per second|rps|benchmark|score)\b/i;
const number = /(?<![\w.])-?\d+(?:\.\d+)?(?!\w)/g;
function reject(): never {
	throw new Diagnostic(
		"unverified_metric",
		"numeric declaration or calculation",
	);
}
function equal(x: number, y: number) {
	return Math.abs(x - y) < 1e-8;
}

function checkNumbers(claim: string, code: string, declarations: string) {
	// Measured results belong in the local, verbatim metric inventory.
	if (
		claim
			.split(/[,;]|\band\b/i)
			.some(
				(clause) =>
					metric.test(clause) &&
					(/\d/.test(clause.replace(/\bf1\b/gi, "")) ||
						/\b(high|low|excellent|improves?|fast|optimal)\b/i.test(clause)),
			)
	)
		reject();
	if (/\b\d+(?:\.\d+)?\s*(?:x|k|m|b|ms|rps|qps|req\/s)\b/i.test(claim))
		reject();
	if (
		/\d\s*(?:ms|req\/s|x faster|million|thousand|users|requests per)\b/i.test(
			claim,
		)
	)
		reject();
	const split = code.match(/\btest_size\s*=\s*(0?\.\d+)/);
	const test = split ? Number(split[1]) * 100 : NaN;
	const training = 100 - test;
	const ratio = claim.match(/\b(\d+)\s*[/:]\s*(\d+)\b/);
	if (ratio) {
		if (
			!/split|train/i.test(claim) ||
			!equal(Number(ratio[1]), training) ||
			!equal(Number(ratio[2]), test)
		)
			reject();
		claim = claim.replace(ratio[0], "");
	}
	claim = claim.replace(
		/(-?\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi,
		(_, raw: string, pos: number) => {
			const n = Number(raw);
			const around = claim.slice(Math.max(0, pos - 32), pos + 32);
			if (/discount|off\b|reduc(?:es?|tion)/i.test(around)) {
				if (/member/i.test(around) && !/member/i.test(code)) reject();
				const factors = code.matchAll(
					/\b(?:total|amount|price|cost|subtotal)\s*\*=?\s*(0?\.\d+)/gi,
				);
				if (
					[...factors].some((m) => equal(n, (1 - Number(m[1])) * 100)) &&
					n > 0 &&
					n <= 100
				)
					return "";
				if (
					[...code.matchAll(/\bdiscount(?:Rate)?\s*=\s*(0?\.\d+)/gi)].some(
						(m) => equal(n, Number(m[1]) * 100),
					)
				)
					return "";
			}
			const label =
				claim
					.slice(pos + _.length)
					.match(/^\s*(?:for\s+)?(train|test|held|hold)/i)?.[1] ??
				claim
					.slice(0, pos)
					.match(
						/(train|test|held|hold)\w*\s*(?:set|size)?\s*(?:of|=|:)?\s*$/i,
					)?.[1];
			if (label && equal(n, /^train/i.test(label) ? training : test)) return "";
			return reject();
		},
	);
	for (const match of claim.matchAll(number)) {
		const value = match[0];
		const nearby = claim.slice(Math.max(0, match.index - 36), match.index + 24);
		const lines = `${code}\n${declarations}`
			.split("\n")
			.filter((line) => line.match(number)?.includes(value));
		if (!lines.length) reject();
		if (
			/test_size|test size/i.test(nearby) &&
			!lines.some((l) => l.match(/test_size\s*=\s*(0?\.\d+)/)?.[1] === value)
		)
			reject();
		if (
			/ceiling|maximum|limit|\bcap(?:ped)?\b/i.test(nearby) &&
			!lines.some((l) => /ceiling|max|limit|cap|[<>]/i.test(l))
		)
			reject();
		if (
			/iterations?|max_iter/i.test(nearby) &&
			!lines.some((l) => /max_iter|iterations?/i.test(l))
		)
			reject();
		if (
			/^[1-5]\d\d$/.test(value) &&
			/\b(?:HTTP|status|responds?|returns?)\b/i.test(nearby)
		) {
			if (
				!lines.some(
					(l) =>
						l.includes(`Status(${value})`) ||
						l.includes(`status(${value})`) ||
						l.includes(`status_code=${value}`),
				)
			)
				reject();
			continue;
		}
		const words = nearby.toLowerCase().match(/[a-z_]{3,}/g) ?? [];
		const terms = words.filter(
			(w) =>
				![
					"the",
					"and",
					"for",
					"with",
					"from",
					"uses",
					"set",
					"value",
					"returns",
					"this",
					"that",
					"const",
					"number",
				].includes(w),
		);
		if (
			!lines.some(
				(l) =>
					terms.some((w) => l.toLowerCase().includes(w)) ||
					(/limit|cap|maximum/i.test(nearby) &&
						/ceiling|max|limit|cap/i.test(l)) ||
					(/iteration/i.test(nearby) && /max_iter/.test(l)),
			)
		)
			reject();
	}
}

export function ground(
	text: string,
	refs: Ref[],
	chunks: Chunk[],
	security = false,
) {
	if (
		/\b(?:incorrect\w*|should instead|is a mistake|is a security issue|improperly|leads to (?:a )?(?:failure|corruption)|causes? (?:a )?(?:failure|corruption)|violates?|is invalid|defective|is faulty|is reversed|data leakage|out of order|bad practice|mismatch\w*|wrong(?:ly)?|erroneous\w*|bugs?|defects?|flaws?|broken|vulnerab\w*|unsafe|misus\w*|misconfigur\w*|crash\w*|fails? to|should (?:be|use)|must (?:be changed|instead)|security risks?|exploitable|caus(?:es|ing) .*errors?|improper\w*|invalid implementation|not correct|reversed order)\b/i.test(
			text,
		)
	)
		throw new Diagnostic(
			"unsolicited_diagnosis",
			"descriptive implementation only",
		);
	const parts = refs.map((r) => {
		const c = chunks.find(
			(x) =>
				x.path === r.path &&
				x.startLine <= r.startLine &&
				x.endLine >= r.endLine,
		);
		if (!c) throw new Diagnostic("unknown_evidence");
		return {
			path: r.path,
			body: c.content
				.split("\n")
				.slice(r.startLine - c.startLine, r.endLine - c.startLine + 1)
				.join("\n"),
		};
	});
	const collect = (pattern: RegExp) =>
		parts
			.filter((p) => pattern.test(p.path))
			.map((p) => p.body)
			.join("\n");
	const declarations = collect(manifest);
	const code = collect(implementation)
		.replace(/^\s*(?:\/\/|#|--).*$/gm, "")
		.replace(/\/\*[\s\S]*?\*\//g, "");
	const source = `${code}\n${declarations}`.toLowerCase();
	const technologies = text.match(
		/\b(?:redis|docker|kubernetes|mongodb|postgres(?:ql)?|mysql|sqlite|jwt|oauth|stripe|aws|graphql|firebase|django|flask|fastapi|tensorflow|pytorch)\b/gi,
	);
	const declares =
		/dependencies|dependency|declared in|requirements\.txt|package\.json/i.test(
			text,
		);
	if (
		technologies?.some(
			(t) =>
				!(declares ? declarations.toLowerCase() : source).includes(
					t.toLowerCase(),
				),
		)
	)
		throw new Diagnostic("unsupported_technology", "technology declaration");
	checkNumbers(text, code, declarations);
	for (const m of text.matchAll(
		/\b(GET|POST|PATCH|PUT|DELETE)\s+[\x60\x27"]?(\/[\w:/.-]*)/gi,
	)) {
		const method = m[1]?.toLowerCase();
		const path = m[2]?.replace(/\.$/, "");
		if (
			!code
				.split("\n")
				.some(
					(line) =>
						line.toLowerCase().includes(`.${method}(`) &&
						['"', "\x27", "\x60"].some((q) => line.includes(q + path + q)),
				)
		)
			throw new Diagnostic("incompatible_evidence", "route registration");
	}

	for (const m of text.matchAll(
		/\b(GET|POST|PATCH|PUT|DELETE)\s+(?:request|handler|route|endpoint)\b/gi,
	)) {
		if (!code.toLowerCase().includes(`.${m[1]?.toLowerCase()}(`))
			throw new Diagnostic("incompatible_evidence", "route registration");
	}
	for (const m of text.matchAll(
		/\b(?:used by|called by|invoked by)\s+[\x60\x27"]?(\w+)/gi,
	)) {
		if (m[1] && !code.includes(m[1]))
			throw new Diagnostic("incompatible_evidence", "use site");
	}
	function requireEvidence(
		trigger: RegExp,
		support: RegExp,
		body = code,
		needed = "implementation",
	) {
		if (trigger.test(text) && !support.test(body))
			throw new Diagnostic("incompatible_evidence", needed);
	}
	requireEvidence(
		/dependencies|dependency|requirements\.txt|package\.json|declared in|declares (?:packages|libraries)/i,
		/\S/,
		declarations,
		"dependency manifest",
	);
	requireEvidence(
		/\b(?:handler|endpoint|route|workflow|validates?|renders?|queries|retrieves?|updates?|trains?|loads?|database|in.memory|initializes?)\b/i,
		/\S/,
	);
	requireEvidence(
		/in.memory|(?:database|sqlite|db).{0,32}(?:initializ|startup|created|open)|(?:initializ|startup|opens?).{0,40}(?:database|sqlite|db)/i,
		/new\s+(?:\w+\.)?(?:Database|Client)\s*\(|\.connect\s*\(|createConnection\s*\(/i,
		code,
		"database initialization",
	);
	requireEvidence(
		/\b(?:SQL|query|database)\b/i,
		/\b(?:select|update|insert|delete|create|db|database|sql|sqlite|query|connect)\b/i,
	);
	requireEvidence(
		/in.memory/i,
		/:memory:|mode=memory/i,
		code,
		"database initialization",
	);
	requireEvidence(
		/\bExpress\b/i,
		/\bexpress\b/i,
		source,
		"framework declaration",
	);
	requireEvidence(
		/configurable|user.configured|environment variable/i,
		/process\.env|os\.(?:environ|getenv)|config(?:\.|\[)|argparse/i,
		code,
		"configuration input",
	);
	requireEvidence(
		/authenticat|authoriz|access control|permissions?|jwt|oauth/i,
		/\b(?:authenticate\w*|authorize\w*|requireAuth|jwt|oauth\w*|permissions?)\b/i,
	);
	requireEvidence(
		/transaction|atomic|rollback|commit guarantee/i,
		/\b(?:transaction|begin transaction|rollback|commit)\b/i,
	);
	requireEvidence(
		/\b(?:throws?|raises?|exceptions?|error handling|catches)\b/i,
		/\b(?:throw|raise|catch|except|try)\b/,
	);
	requireEvidence(
		/parameteri[sz]ed|placeholders?/i,
		/(?:select|update|insert|delete).*(?:\?|\$\d+|:\w+)/i,
	);

	requireEvidence(
		/integer|validat(?:es?|ion)/i,
		/isInteger|isSafeInteger|isinstance|typeof|\bif\s*[( ]|\.validate\(/i,
	);
	requireEvidence(
		/\b(?:catches|handles errors?|exception handler)\b/i,
		/\b(?:catch|except)\b/,
	);
	requireEvidence(/\b(?:404|not found)\b/i, /404/);
	requireEvidence(/\b(?:encrypts?|encryption)\b/i, /encrypt|cipher/i);
	requireEvidence(/\b(?:hashes|hashing)\b/i, /hash|bcrypt|argon2/i);
	requireEvidence(
		/\b(?:fixed|hard.coded)\s+(?:ceiling|limit|threshold)/i,
		/\b\w+\s*=\s*\d/,
	);
	if (
		security &&
		!/isInteger|isSafeInteger|typeof|validate|jwt|oauth|authenticat|authoriz|bcrypt|encrypt|(?:select|update|insert|delete).*(?:\?|\$\d+)/i.test(
			code,
		)
	)
		throw new Diagnostic(
			"unsupported_security",
			"explicit security implementation",
		);
	const interpretation = text.replace(
		/\b(?:parameteri[sz]ed|bound) (?:inputs|parameters|queries) to prevent (?:sql )?injection/gi,
		(phrase) =>
			/(?:insert|select|update|delete).*(?:\?|\$\d+).*\[.+\]/i.test(code)
				? "bound inputs"
				: phrase,
	);
	if (
		/\b(?:could|might|may|guarantees?|always|never|risk(?:s|ing)?|prevents?|scalable|high.performance|low.latency|secure|production.ready|stack traces?|inconsistent state|hang(?:s|ing)?|any client|expos(?:e|es|ing)|unhandled|vulnerab\w*)\b|(?:no|lacks?|without|missing|does not implement).{0,36}(?:auth|error handling|access control)|(?:failure|fails?).{0,40}(?:throw|crash|reject)/i.test(
			interpretation,
		)
	)
		throw new Diagnostic("unsupported_inference", "observed behavior");
}
