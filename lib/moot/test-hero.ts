import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Args, Ctx } from "nosedive-core";

// Throwaway heroes for moot's tests: a git checkout with a `.nosedive/config.yaml`, synthetic data only.

// The tests' heroes are their cwd, never a hero the caller's environment names.
delete process.env.NOSEDIVE_HERO;

const git = (dir: string, ...args: string[]) => {
	const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
	if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
};

export function makeHero(): string {
	const base = mkdtempSync(join(tmpdir(), "moot-hero-"));
	const dir = join(base, "hero");
	mkdirSync(join(dir, ".nosedive"), { recursive: true });
	git(base, "init", "-q", "-b", "main", dir);
	writeFileSync(join(dir, ".nosedive", "config.yaml"), "id: 01a30000-0000-7000-8000-000000000001\nroots: []\n");
	return dir;
}

export const dropHero = (dir: string) => rmSync(dirname(dir), { recursive: true, force: true });

/** Runs a usage impl in `cwd`, with `stdin` for a `-` source, and parses the one JSON line it prints. */
export async function runImpl(impl: (args: Args, ctx: Ctx) => Promise<void>, cwd: string, args: Args = {}, stdin = "") {
	const out: string[] = [];
	const ctx = { cwd, out: (text: string) => void out.push(text), err: () => undefined, stdin: async () => stdin, capes: [] } as Ctx;
	let failed = false;
	try {
		await impl(args, ctx);
	} catch {
		failed = true;
	}
	if (out.length !== 1) throw new Error(`expected one line, got ${JSON.stringify(out)}`);
	return { json: JSON.parse(out[0]!) as Record<string, any>, failed };
}

export const SHA = (c: string) => c.repeat(40);
