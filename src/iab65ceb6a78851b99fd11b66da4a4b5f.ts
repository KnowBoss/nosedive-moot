import type { Args, Ctx } from "nosedive-core";
import { cli } from "../lib/moot/errors.ts";
import { blockersIn, recordRound } from "../lib/moot/rounds.ts";
import { readSource } from "../lib/moot/source.ts";

/**
 * Records a PR's next moot round: its head and each finding's sage, severity and outcome, as one line of JSON
 *
 * Prints `{"ok":true,"pr","round","head","moot","blockers","findings"}` (`moot` only when given), each finding numbered
 * `n` within the round.
 *
 * @param args What the usage matched: <source>, a YAML or JSON file or `-` for stdin.
 * @param ctx Where it runs, and how it reads and prints.
 * @returns Nothing; it throws to fail.
 */
export async function iab65ceb6a78851b99fd11b66da4a4b5f(args: Args, ctx: Ctx): Promise<void> {
	return cli(async () => {
		const { record, round } = recordRound(await readSource(args.source, ctx));
		return { pr: record.pr, round: round.round, head: round.head, ...(round.moot ? { moot: round.moot } : {}), blockers: blockersIn(round), findings: round.findings };
	}, ctx);
}
