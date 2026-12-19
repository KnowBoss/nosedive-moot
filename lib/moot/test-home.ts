import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Args, Ctx } from "nosedive-core";

// Moot's tests run with a throwaway home, so records land in `<tmp>/.nosedive/moots/rounds/`, never the user's. Each
// test file runs in its own process; `freshHome` gives each test its own.

export function freshHome(): string {
	const home = mkdtempSync(join(tmpdir(), "moot-home-"));
	process.env.HOME = home;
	process.env.USERPROFILE = home;
	return home;
}

export const dropHome = (home: string) => rmSync(home, { recursive: true, force: true });

/** Runs `fn` with a fresh home, dropped after. */
export async function withHome<T>(fn: (home: string) => T | Promise<T>): Promise<T> {
	const home = freshHome();
	try {
		return await fn(home);
	} finally {
		dropHome(home);
	}
}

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
