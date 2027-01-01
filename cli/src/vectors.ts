import {
	appendFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
} from "node:fs";
import { join } from "node:path";
import { digest } from "./chunks";

// One content-addressed record per completed chunk. A torn final line is ignored.
export class Vectors {
	private file: string;
	private rows = new Map<string, Float32Array[]>();
	readonly profile = {
		loadMs: 0,
		persistMs: 0,
		loaded: 0,
		writes: 0,
		errors: 0,
	};
	constructor(
		dir: string,
		scope: string,
		private dimension: number,
	) {
		if (
			!/^[a-f0-9]{64}$/.test(scope) ||
			!Number.isInteger(dimension) ||
			dimension < 1 ||
			dimension > 4096
		)
			throw Error("Invalid vector namespace");
		this.file = join(dir, scope + ".vectors");
		const start = performance.now();
		try {
			mkdirSync(dir, { recursive: true, mode: 0o700 });
			if (!this.valid()) return;
			for (const line of readFileSync(this.file, "ascii").split("\n")) {
				const [key, stamp, encoded] = line.split(" ");
				if (!key || !stamp || !encoded || encoded.length > 700000) continue;
				const raw = Buffer.from(encoded, "base64");
				if (
					!raw.length ||
					raw.length % (4 * dimension) ||
					raw.length > 32 * 4 * dimension ||
					digest(Buffer.concat([Buffer.from(key), raw])) !== stamp
				)
					continue;
				const v = new Float32Array(
					raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
				);
				const rows = [];
				for (let i = 0; i < v.length; i += dimension)
					rows.push(v.subarray(i, i + dimension));
				this.rows.set(key, rows);
			}
			this.profile.loaded = this.rows.size;
		} catch {
			this.profile.errors++;
		} finally {
			this.profile.loadMs = performance.now() - start;
		}
	}
	private valid() {
		if (!existsSync(this.file)) return false;
		const st = lstatSync(this.file);
		if (!st.isFile() || st.size >= 48 * 1024 * 1024)
			throw Error("Journal unavailable");
		return true;
	}
	get(key: string) {
		return this.rows.get(key);
	}
	put(key: string, rows: Float32Array[]) {
		if (!rows.length || rows.some((v) => v.length !== this.dimension))
			throw Error("Vector mismatch");
		const start = performance.now();
		try {
			this.valid();
			const raw = Buffer.concat(
				rows.map((r) => Buffer.from(r.buffer, r.byteOffset, r.byteLength)),
			);
			const stamp = digest(Buffer.concat([Buffer.from(key), raw]));
			appendFileSync(
				this.file,
				"\n" + key + " " + stamp + " " + raw.toString("base64"),
				{ mode: 0o600 },
			);
			this.profile.writes++;
		} catch {
			this.profile.errors++;
		} finally {
			this.profile.persistMs += performance.now() - start;
		}
		this.rows.set(key, rows);
	}
}
