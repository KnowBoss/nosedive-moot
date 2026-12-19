import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Ctx } from "nosedive-core";
import { parse } from "yaml";
import { MootError } from "./errors.ts";

/** A YAML or JSON mapping from a file (relative to `ctx.cwd`) or `-` for stdin. */
export async function readSource(source: unknown, ctx: Ctx): Promise<Record<string, unknown>> {
	if (typeof source !== "string" || source === "") throw new MootError("moot: give a source: a YAML or JSON file, or - for stdin", "invalid");
	let text: string;
	if (source === "-") text = await ctx.stdin();
	else {
		try {
			text = readFileSync(resolve(ctx.cwd, source), "utf8");
		} catch {
			throw new MootError(`moot: can't read the source ${source}`, "missing");
		}
	}
	let value: unknown;
	try {
		value = parse(text);
	} catch (e) {
		throw new MootError(`moot: the source is not YAML or JSON: ${(e as Error).message.split("\n")[0]}`, "invalid");
	}
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new MootError("moot: the source must be a mapping", "invalid");
	return value as Record<string, unknown>;
}
