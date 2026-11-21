import type { Args, Ctx } from "nosedive-core";
import { findDoc, i01a1ff87eb6373f7a293b23503f7d34e as openCouncil, mintLinked, renderRound, renderVerdicts, roundsOf, verdictsOf } from "./i01a1ff87eb6373f7a293b23503f7d34e.ts";

export const HELP = `nosedive moot: put a doc before the hero's council of sages and gather each one's verdict as a doc.

Usage:
  nosedive moot <doc>
      Opens a round on a doc and prints, per sage, the brief to hand it.
  nosedive moot <doc> --verdicts
      Lists the verdicts given on a doc, round by round, with any options sages added.
  nosedive verdict.moot <doc> --sage <sage> <source>
      Records one sage's verdict in the round the doc's moot has open. <source> is YAML,
      or - for stdin. A subcommand: \`nosedive help\` hides it, \`nosedive help --more\` lists it.

<doc> is a quid, a name or a path ending <quid>.md, of a doc in the hero's roots. The council is
every doc of kind moot:sage in the hero; its body is the lens the sage judges by. A sage with
meta.email is a real person, contacted at it; one without is played by a subagent. A sage's
verdict recommends one of the doc's meta.options, or adds at most one option of its own.

The whole flow:

  nosedive crud moot:sage "Weighs what it costs to undo" --name pennywise
  nosedive crud pennywise --body -          # its lens, on stdin; once per sage
  nosedive moot rollout-plan                # opens round 1; prints each sage's brief
      ...hand each brief to its sage (a subagent, or the person at the email); each runs:
  nosedive verdict.moot rollout-plan --sage pennywise - <<'YAML'
  recommends: phased
  why: |
    Cheapest to back out of.
  YAML
  nosedive moot rollout-plan --verdicts     # weigh the verdicts, then decide
  nosedive moot rollout-plan                # to debate on: opens round 2

A round is the newest one of a doc; a sage gives one verdict per round.`;

/**
 * Puts a doc before the council: opens a round and prints each sage's brief, or with --verdicts lists the verdicts given.
 *
 * Run it bare, or with --help, for the usage and the whole flow.
 */
export async function i83957ce05d525bc88f4381e27317a102(args: Args, ctx: Ctx): Promise<void> {
	const argv = Array.isArray(args.argv) ? args.argv : [];
	const flags = argv.filter((token) => token.startsWith("-"));
	const refs = argv.filter((token) => !token.startsWith("-"));
	if (argv.length === 0 || flags.some((flag) => ["--help", "-h", "--more"].includes(flag))) return ctx.out(HELP);
	const unknown = flags.find((flag) => flag !== "--verdicts");
	if (unknown) throw new Error(`moot has no option ${unknown}; \`nosedive moot --help\` shows its usages`);
	if (refs.length !== 1) throw new Error("moot takes one doc: `nosedive moot <doc> [--verdicts]`");
	const council = openCouncil(ctx);
	const doc = findDoc(council, refs[0]!);
	const rounds = roundsOf(council, doc.id);
	if (flags.length > 0) {
		if (rounds.length === 0) throw new Error(`no moot has been opened on ${doc.name}: \`nosedive moot ${doc.name}\` opens one`);
		return ctx.out(renderVerdicts(council, doc, rounds, verdictsOf(council, doc.id)));
	}
	if (council.sages.length === 0) throw new Error(`the council has no sages: mint one with \`nosedive crud moot:sage "<gist>" --name <name>\`, then give it a lens with \`nosedive crud <name> --body -\``);
	const round = (rounds.at(-1)?.round ?? 0) + 1;
	await mintLinked(council, "round", `${doc.name} before the council, round ${round}`, `${doc.name}-round-${round}`, { round }, { [doc.path]: "about.moot" }, doc.dir);
	ctx.out(renderRound(council, doc, round, verdictsOf(council, doc.id)));
}
