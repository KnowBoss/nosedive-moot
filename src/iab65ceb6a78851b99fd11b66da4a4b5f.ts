import type { Args, Ctx } from "nosedive-core";
import { cli } from "../lib/moot/errors.ts";
import { heroDir, readSource } from "../lib/moot/hero.ts";
import { recordRound } from "../lib/moot/rounds.ts";

/**
 * Records a PR's next moot round: its head and each finding's sage, severity and outcome, as one line of JSON
 *
 * Prints `{"ok":true,"pr","round","head","blockers","findings"}`, each finding numbered `n` within the round.
 *
 * @param args What the usage matched: <source>, a YAML or JSON file or `-` for stdin.
 * @param ctx Where it runs, and how it reads and prints.
 * @returns Nothing; it throws to fail.
 */
export async function iab65ceb6a78851b99fd11b66da4a4b5f(args: Args, ctx: Ctx): Promise<void> {
	return cli(async () => {
		const hero = heroDir(ctx.cwd);
		const { record, round } = recordRound(hero, await readSource(args.source, ctx));
		return { pr: record.pr, round: round.round, head: round.head, ...(round.moot ? { moot: round.moot } : {}), blockers: round.findings.filter((f) => f.severity === "blocker").length, findings: round.findings };
	}, ctx);
}
