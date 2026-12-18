import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import type { Ctx } from "nosedive-core";
import { parse } from "yaml";
import { MootError } from "./errors.ts";

function git(cwd: string, ...args: string[]): { ok: boolean; out: string } {
	const res = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", windowsHide: true });
	return { ok: res.status === 0, out: (res.stdout ?? "").trim() };
}

/** The main checkout of the repo `cwd` is in, so every worktree of a hero shares one record. */
function mainCheckout(cwd: string): string {
	const common = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir");
	if (!common.ok) throw new MootError(`moot: ${cwd} is not in a git checkout. Run moot from the hero's checkout (or set NOSEDIVE_HERO).`, "no-hero");
	const dir = isAbsolute(common.out) ? common.out : resolve(cwd, common.out);
	if (basename(dir) === ".git") return dirname(dir);
	const top = git(cwd, "rev-parse", "--show-toplevel");
	return top.ok ? top.out : cwd;
}

/** The hero moot records for: `NOSEDIVE_HERO` when it names a directory, else `cwd`; its main checkout, which must be seeded. */
export function heroDir(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
	const start = env.NOSEDIVE_HERO && isAbsolute(env.NOSEDIVE_HERO) && existsSync(env.NOSEDIVE_HERO) ? env.NOSEDIVE_HERO : cwd;
	const main = mainCheckout(start);
	if (!existsSync(join(main, ".nosedive", "config.yaml"))) throw new MootError(`moot: ${main} is not seeded with nosedive (no .nosedive/config.yaml).`, "no-hero");
	return main;
}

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
