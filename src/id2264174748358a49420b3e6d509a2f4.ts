import type { Args, Ctx } from "nosedive-core";
import { cli } from "../lib/moot/errors.ts";
import { heroDir } from "../lib/moot/hero.ts";
import { normalizeHead, normalizePr, readRecord, verdict } from "../lib/moot/rounds.ts";

/**
 * Whether a PR has a blocker-free moot round on its current head: its rounds, each finding's outcome, and every gap with the command that closes it, as one line of JSON
 *
 * Prints `{"ok":true,"pr","head","rounds","latest","clean","onHead","ready","gaps"}`. It only reads: a PR that isn't
 * ready is still `ok`, with `ready` false and its gaps.
 *
 * @param args What the usage matched: <pr>, and <sha> as `head`, the PR's current head.
 * @param ctx Where it runs, and how it reads and prints.
 * @returns Nothing; it throws to fail.
 */
export async function id2264174748358a49420b3e6d509a2f4(args: Args, ctx: Ctx): Promise<void> {
	return cli(() => {
		const pr = normalizePr(args.pr);
		const head = normalizeHead(args.head, "--head");
		return verdict(readRecord(heroDir(ctx.cwd), pr), head);
	}, ctx);
}
