import type { Args, Ctx } from "nosedive-core";
import { i01a1335487317576a0afd03506ef5555 as readSource } from "nosedive-core";
import { checkVerdictSource, findDoc, findSage, i01a1ff87eb6373f7a293b23503f7d34e as openCouncil, mintLinked, optionsOf, roundsOf, verdictsOf } from "./i01a1ff87eb6373f7a293b23503f7d34e.ts";

/**
 * Records one sage's verdict on a doc in the round its moot has open: `recommends` an option, `why`, and at most one `own` option.
 *
 * `<source>` is YAML, or `-` for stdin. Refused: an unknown sage, a doc with no moot open, a second verdict by the sage in the round, and an own option given beside a recommended option it does not prefer.
 */
export async function i4e99d56c190b53cfb87ec4d7429e4a66(args: Args, ctx: Ctx): Promise<void> {
	const council = openCouncil(ctx);
	const sage = findSage(council, String(args.sage));
	const doc = findDoc(council, String(args.doc));
	const rounds = roundsOf(council, doc.id);
	const round = rounds.at(-1)?.round;
	if (round === undefined) throw new Error(`${doc.name} is in no open moot: \`nosedive moot ${doc.name}\` opens one`);
	const verdicts = verdictsOf(council, doc.id);
	if (verdicts.some((verdict) => verdict.round === round && verdict.sage === sage.id)) throw new Error(`${sage.name} has given a verdict on ${doc.name} in round ${round} already: a sage gives one a round, and \`nosedive moot ${doc.name}\` opens the next`);
	const given = checkVerdictSource(await readSource(String(args.source), ctx), optionsOf(doc, verdicts, council).map((option) => option.label));
	const id = await mintLinked(
		council,
		"verdict",
		`${sage.name} recommends ${given.recommends} on ${doc.name}, round ${round}`,
		`${doc.name}.${sage.name}.${round}`,
		{ round, recommends: given.recommends, ...(given.own ? { own: given.own } : {}) },
		{ [doc.path]: "about.moot", [sage.path]: "by.moot" },
		doc.dir,
		given.why,
	);
	ctx.out(`${sage.name} recommends ${given.recommends} on ${doc.name}, round ${round}: ${id}`);
}
