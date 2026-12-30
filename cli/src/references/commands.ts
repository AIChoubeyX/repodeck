import type { Command } from "commander";
import { benchmark } from "./benchmark";
import { ingest, PresentationIndex, review } from "./search";
import { home, type Item, inventory, load } from "./store";
export function references(cli: Command) {
	const group = cli
		.command("references")
		.description("Private presentation pattern inspection on this machine");
	for (const name of [
		"inventory",
		"ingest",
		"inspect",
		"search",
		"review",
		"benchmark",
	]) {
		const cmd = group.command(name);
		if (name === "search")
			cmd
				.argument("<text>")
				.option(
					"--mode <name>",
					"metadata, sparse, dense, hybrid, hierarchical",
					"hierarchical",
				)
				.option("--level <level>", "deck, section, slide, element", "slide")
				.option("--role <role>")
				.option("--layout <layout>")
				.option("--category <category>")
				.option("--purpose <purpose>")
				.option("--parent <id>")
				.option("--reviewed-only");
		if (name === "inspect") cmd.option("--id <id>").option("--level <level>");
		if (name === "review") cmd.argument("<id>").argument("<status>");
		cmd.action(async (a, b) => {
			try {
				let result: unknown;
				const opts = cmd.opts();
				if (name === "inventory") {
					const r = await inventory();
					result = {
						...r,
						items: r.items.map(({ parsed, path, ...entry }) => entry),
					};
				} else if (name === "ingest") result = await ingest();
				else if (name === "benchmark") result = await benchmark();
				else if (name === "review") {
					review(a, b);
					result = await ingest();
				} else {
					const index = PresentationIndex.open();
					result =
						name === "inspect"
							? {
									model: index.state.model,
									version: index.state.version,
									vectors: Object.keys(index.state.vectors).length,
									records: index.state.records.filter(
										(p) =>
											(!opts.level || p.level === opts.level) &&
											(!opts.id || p.id === opts.id || p.doc === opts.id),
									),
									documents: load<{ items: Item[] }>(home, "private.json")
										?.items.length,
								}
							: await index.search({ ...opts, level: opts.level, text: a });
				}
				console.log(JSON.stringify(result, null, 2));
			} catch {
				console.error(
					"Local reference operation failed. Check input, limits, labels, model and index. Run references ingest to refresh.",
				);
				process.exitCode = 1;
			}
		});
	}
}
