import type { Args, Ctx } from "nosedive-core";
import { cli } from "../lib/moot/errors.ts";
import { heroDir, readSource } from "../lib/moot/hero.ts";
import { settle, statusOf } from "../lib/moot/rounds.ts";

/**
 * Sets the outcome of findings in a PR's recorded moot round: fixed, or followed up with the issue's link, as one line of JSON
 *
 * Prints `{"ok":true,"pr","round","findings"}`: every finding of the round, each with its `status`.
 *
 * @param args What the usage matched: <source>, a YAML or JSON file or `-` for stdin.
 * @param ctx Where it runs, and how it reads and prints.
 * @returns Nothing; it throws to fail.
 */
export async function ief74b3b003e95bceb48898f3707bbc46(args: Args, ctx: Ctx): Promise<void> {
	return cli(async () => {
		const hero = heroDir(ctx.cwd);
		const { record, round } = settle(hero, await readSource(args.source, ctx));
		return { pr: record.pr, round: round.round, findings: round.findings.map((f) => ({ ...f, status: statusOf(f, round.round) })) };
	}, ctx);
}
