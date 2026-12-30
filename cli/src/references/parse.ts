import { posix } from "node:path";
import { parentPort, Worker, workerData } from "node:worker_threads";
import { SaxesParser } from "saxes";
import { fromBufferPromise } from "yauzl";

type Paragraph = {
	text: string;
	level?: number;
	bullet?: boolean;
	size?: number;
	font?: string;
	bold?: boolean;
	align?: string;
};
export type Box = {
	kind: string;
	id?: string;
	group?: string;
	position?: number[];
	paragraphs: Paragraph[];
	links?: string[];
	rows?: number;
	columns?: number;
	chart?: string;
};
export type Page = {
	width: number;
	height: number;
	boxes: Box[];
	notes?: string;
	layout?: boolean;
	warnings: string[];
};
export type Parsed = {
	pages: Page[];
	warnings: string[];
	themes: number;
	themeMetadata?: { colors: string[]; fonts: string[] }[];
	masters: number;
};
type Tag = {
	name: string;
	a: Record<string, string>;
	children: Tag[];
	text: string;
};
function check(test: unknown): asserts test {
	if (!test) throw Error("Document invalid or over limit");
}
function xml(bytes: Buffer) {
	const parser = new SaxesParser(),
		root: Tag = { name: "", a: {}, children: [], text: "" },
		stack = [root];
	let count = 0;
	parser.on("doctype", () => check(false));
	parser.on("opentag", (t) => {
		check(
			stack.length < 64 &&
				++count <= 60000 &&
				Object.keys(t.attributes).length < 128,
		);
		const node: Tag = {
			name: t.name.split(":").pop() ?? "",
			a: t.attributes,
			children: [],
			text: "",
		};
		stack.at(-1)?.children.push(node);
		stack.push(node);
	});
	parser.on("text", (s) => {
		const t = stack.at(-1);
		if (t) t.text += s;
	});
	parser.on("closetag", () => {
		stack.pop();
	});
	parser.write(bytes.toString("utf8")).close();
	return root;
}
function all(t: Tag | undefined, key: string) {
	const found: Tag[] = [];
	function visit(n: Tag) {
		if (n.name === key) found.push(n);
		for (const c of n.children) visit(c);
	}
	if (t) visit(t);
	return found;
}
const first = (t: Tag | undefined, key: string) => all(t, key)[0];
const round = (n: number) => Math.round(n * 1000) / 1000;
async function pptx(bytes: Buffer): Promise<Parsed> {
	check(bytes.readUInt32LE() === 0x04034b50);
	const zip = await fromBufferPromise(bytes, {
		lazyEntries: true,
		strictFileNames: true,
		validateEntrySizes: true,
	});
	const files = new Map<string, Buffer>(),
		names = new Set<string>(),
		warnings = new Set<string>();
	let total = 0,
		media = 0,
		expanded = 0;
	try {
		check(zip.entryCount <= 4096);
		for await (const e of zip.eachEntry()) {
			const p = e.fileName;
			check(
				!names.has(p) &&
					!e.isEncrypted() &&
					p.length <= 512 &&
					!p.includes("\\") &&
					!p.includes("\0") &&
					!p.startsWith("/") &&
					!p.split("/").includes(".."),
			);
			names.add(p);
			total += e.uncompressedSize;
			check(total <= 128 * 1024 * 1024);
			if (p.startsWith("ppt/media/"))
				check(++media <= 1000 && e.uncompressedSize <= 32 * 1024 * 1024);
			if (/vbaProject|embeddings\/|activeX/i.test(p))
				warnings.add("embedded objects ignored");
			if (
				!/^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|(?:slides|notesSlides|charts|theme)\/(?:_rels\/)?[\w.-]+\.xml(?:\.rels)?)$/.test(
					p,
				)
			)
				continue;
			check(e.uncompressedSize <= 4 * 1024 * 1024);
			const parts: Buffer[] = [];
			for await (const block of await zip.openReadStreamPromise(e)) {
				expanded += block.length;
				check(expanded <= 24000000);
				parts.push(block);
			}
			files.set(p, Buffer.concat(parts));
		}
	} finally {
		zip.close();
	}
	const read = (path: string) => {
		const data = files.get(path);
		check(data);
		return xml(data);
	};
	const rels = (p: string) => {
		const file = posix.join(
			posix.dirname(p),
			"_rels",
			posix.basename(p) + ".rels",
		);
		const result = new Map<string, string>();
		if (files.has(file))
			for (const { a } of all(read(file), "Relationship")) {
				if (
					!a.Id ||
					!a.Target ||
					a.TargetMode === "External" ||
					/[:\\]/.test(a.Target)
				) {
					warnings.add("external or invalid link ignored");
					continue;
				}
				const target = posix.normalize(
					a.Target.startsWith("/")
						? a.Target.slice(1)
						: posix.join(posix.dirname(p), a.Target),
				);
				check(target.startsWith("ppt/") && !result.has(a.Id));
				result.set(a.Id, target);
			}
		return result;
	};
	const root = "ppt/presentation.xml",
		pres = read(root),
		links = rels(root),
		size = first(pres, "sldSz")?.a;
	const width = Number(size?.cx),
		height = Number(size?.cy);
	check(width > 0 && height > 0 && Number.isFinite(width + height));
	const slides = (first(pres, "sldIdLst")?.children ?? []).filter(
			(n) => n.name === "sldId",
		),
		pages: Page[] = [];
	check(slides.length && slides.length <= 120);
	for (const s of slides) {
		const file = links.get(s.a["r:id"] ?? "");
		check(file?.startsWith("ppt/slides/") && file);
		const doc = read(file),
			tree = first(doc, "spTree"),
			targets = rels(file);
		check(tree);
		const boxes: Box[] = [],
			issues = new Set<string>();
		if (first(doc, "AlternateContent")) issues.add("alternate content ignored");
		if (first(doc, "timing") || first(doc, "transition"))
			issues.add("motion ignored");
		if (first(doc, "relIds")) issues.add("SmartArt unsupported");
		function walk(n: Tag, group?: string) {
			for (const t of n.children) {
				const id = first(t, "cNvPr")?.a.id;
				if (t.name === "grpSp") {
					issues.add("group coordinates local");
					walk(t, id ?? "group");
					continue;
				}
				if (!["sp", "pic", "cxnSp", "graphicFrame"].includes(t.name)) continue;
				check(boxes.length < 600);
				const ph = first(t, "ph")?.a.type;
				if (ph && ["ftr", "dt", "sldNum", "hdr"].includes(ph)) continue;
				const x = first(t, "xfrm"),
					off = first(x, "off")?.a,
					ext = first(x, "ext")?.a;
				const rect = [
					Number(off?.x) / width,
					Number(off?.y) / height,
					Number(ext?.cx) / width,
					Number(ext?.cy) / height,
				];
				const paragraphs = all(t, "p")
					.map((p) => {
						const pr = first(p, "pPr"),
							r = first(p, "rPr") ?? first(p, "defRPr");
						return {
							text: all(p, "t")
								.map((a) => a.text)
								.join("")
								.trim(),
							level: Number(pr?.a.lvl ?? 0),
							bullet: !!(first(p, "buChar") || first(p, "buAutoNum")),
							align: pr?.a.algn,
							font: first(r, "latin")?.a.typeface,
							size: Number(r?.a.sz ?? 0) / 100,
							bold: r?.a.b === "1",
						};
					})
					.filter((p) => p.text);
				const table = first(t, "tbl"),
					chart = first(t, "chart");
				const box: Box = {
					id,
					group,
					kind: table
						? "table"
						: chart
							? "chart"
							: (ph ?? first(t, "prstGeom")?.a.prst ?? t.name),
					position:
						!group && rect.every(Number.isFinite) ? rect.map(round) : undefined,
					paragraphs,
				};
				if (t.name === "cxnSp") {
					box.kind = "connector";
					box.links = [
						first(t, "stCxn")?.a.id,
						first(t, "endCxn")?.a.id,
					].filter((x): x is string => !!x);
				}
				if (t.name === "pic") box.kind = "image";
				if (table) {
					box.rows = all(table, "tr").length;
					box.columns = all(table, "gridCol").length;
				}
				if (chart) {
					const target = targets.get(chart.a["r:id"] ?? "");
					if (target && files.has(target))
						box.chart = first(read(target), "plotArea")?.children.find((c) =>
							c.name.endsWith("Chart"),
						)?.name;
					issues.add("chart metadata only");
				}
				boxes.push(box);
			}
		}
		walk(tree);
		const targetsList = [...targets.values()],
			note = targetsList.find((p) => p.startsWith("ppt/notesSlides/"));
		const notes =
			note && files.has(note)
				? all(read(note), "sp")
						.filter((n) => first(n, "ph")?.a.type === "body")
						.flatMap((n) => all(n, "t").map((a) => a.text))
						.join(" ")
						.slice(0, 8192)
				: undefined;
		pages.push({
			width,
			height,
			boxes,
			notes,
			layout: targetsList.some((p) => p.includes("/slideLayouts/")),
			warnings: [...issues],
		});
	}
	return {
		pages,
		warnings: [...warnings],
		themeMetadata: [...files.keys()]
			.filter((p) => p.startsWith("ppt/theme/"))
			.slice(0, 10)
			.map((p) => {
				const theme = read(p);
				return {
					colors: all(first(theme, "clrScheme"), "srgbClr")
						.map((x) => x.a.val ?? "")
						.filter((x) => /^[A-Fa-f0-9]{6}$/.test(x))
						.slice(0, 16),
					fonts: all(first(theme, "fontScheme"), "latin")
						.map((x) => x.a.typeface?.slice(0, 96) ?? "")
						.slice(0, 2),
				};
			}),
		themes: [...names].filter((p) => /^ppt\/theme\/theme\d+\.xml$/.test(p))
			.length,
		masters: [...names].filter((p) =>
			/^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(p),
		).length,
	};
}
async function pdf(bytes: Buffer): Promise<Parsed> {
	check(bytes.subarray(0, 5).toString() === "%PDF-");
	check(!bytes.includes(Buffer.from("/Encrypt ")));
	const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const task = lib.getDocument({
		data: Uint8Array.from(bytes),
		disableFontFace: true,
		useSystemFonts: false,
		useWasm: false,
		disableAutoFetch: true,
		disableStream: true,
		maxImageSize: 4000000,
		verbosity: 0,
		stopAtErrors: true,
	});
	const pages: Page[] = [];
	try {
		const doc = await task.promise;
		check(doc.numPages > 0 && doc.numPages <= 120);
		for (let i = 1; i <= doc.numPages; i++) {
			const page = await doc.getPage(i),
				v = page.getViewport({ scale: 1 }),
				{ width, height } = v;
			check(width > 0 && height > 0 && Number.isFinite(width + height));
			const boxes: Box[] = [];
			const items = await page.getTextContent();
			check(items.items.length < 6000);
			for (const item of items.items) {
				if (!("str" in item) || !item.str.trim()) continue;
				const [x, y] = v.convertToViewportPoint(
					item.transform[4],
					item.transform[5],
				);
				const h = Math.abs(item.height);
				boxes.push({
					kind: "text",
					position: [
						(x ?? 0) / width,
						((y ?? 0) - h) / height,
						item.width / width,
						h / height,
					].map(round),
					paragraphs: [
						{
							text: item.str,
							font: items.styles[item.fontName]?.fontFamily,
							size: round(h),
						},
					],
				});
			}
			const warnings = ["PDF graphics and reading order unverified"];
			if (!boxes.length) warnings.push("image-only or missing text");
			if (v.rotation) warnings.push("rotated geometry approximate");
			pages.push({ width, height, boxes, warnings });
			page.cleanup();
		}
		return {
			pages,
			themes: 0,
			masters: 0,
			warnings: ["PDF vector semantics unavailable"],
		};
	} finally {
		await task.destroy();
	}
}
if (parentPort && workerData?.job === "reference") {
	globalThis.fetch = async () => {
		throw Error("Offline parser");
	};
	const port = parentPort;
	const bytes = Buffer.from(workerData.bytes);
	void (workerData.format === "pptx" ? pptx(bytes) : pdf(bytes))
		.then((d) => {
			check(JSON.stringify(d).length <= 8000000);
			port.postMessage(d);
		})
		.catch(() => port.postMessage(null));
}
export function parseDocument(
	bytes: Buffer,
	format: "pptx" | "pdf",
): Promise<Parsed> {
	check(bytes.length <= 32 * 1024 * 1024);
	return new Promise((resolve, reject) => {
		const worker = new Worker(__filename, {
			workerData: { job: "reference", bytes, format },
			resourceLimits: {
				maxOldGenerationSizeMb: 192,
				maxYoungGenerationSizeMb: 16,
			},
			stdout: true,
			stderr: true,
		});
		worker.stdout.resume();
		worker.stderr.resume();
		const baseline = process.memoryUsage.rss();
		const timeout = setTimeout(fail, 30000);
		const memory = setInterval(() => {
			if (process.memoryUsage.rss() - baseline > 340 * 1024 * 1024) fail();
		}, 100);
		function finish() {
			clearInterval(memory);
			clearTimeout(timeout);
			void worker.terminate();
		}
		function fail() {
			finish();
			reject(
				Error("Invalid, encrypted, unsupported or resource-limited document"),
			);
		}
		worker.once("error", fail);
		worker.once("exit", () => {
			clearInterval(memory);
			clearTimeout(timeout);
			reject(Error("Parser stopped"));
		});
		worker.once("message", (data) => {
			if (!data) return fail();
			finish();
			resolve(data);
		});
	});
}
