// council
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Ctx } from "nosedive-core";
import { checkVerdictSource, type Council, type Doc, findDoc, lensOf, oneLine, optionsOf, renderBrief, renderVerdicts, type Sage, type Verdict } from "./i01a1ff87eb6373f7a293b23503f7d34e.ts";

const doc = (id: string, name: string, extra: Partial<Doc> = {}): Doc => ({ id, name, gist: `About ${name}`, path: `/hero/self/${id}.md`, dir: "/hero/self", fm: {}, body: "", ...extra });
const ID = (n: number) => `01a1ff87-0000-7000-8000-${String(n).padStart(12, "0")}`;
const topic = doc(ID(1), "topic", { fm: { meta: { options: [{ label: "now", means: "Ship it now" }, { label: "later", means: "Ship it later" }] } } });
const sage = (n: number, name: string): Sage => ({ ...doc(ID(n), name), lens: `You weigh ${name}.` });
const council = { ctx: {} as Ctx, hero: { dir: "/hero" } as Council["hero"], docs: [topic, sage(2, "pennywise"), sage(3, "elder")], sages: [sage(2, "pennywise"), sage(3, "elder")] } satisfies Council;

test("a verdict source is a mapping of recommends, why and at most one own option", () => {
	assert.deepEqual(checkVerdictSource({ recommends: "now", why: " Cheap. " }, ["now", "later"]), { recommends: "now", why: "Cheap." });
	assert.deepEqual(checkVerdictSource({ recommends: "stage", why: "x", own: { label: "stage", means: "In stages" } }, ["now"]), { recommends: "stage", why: "x", own: { label: "stage", means: "In stages" } });
	for (const [source, message] of [
		[null, /no mapping/],
		[["now"], /no mapping/],
		[{ why: "x" }, /gives no recommends/],
		[{ recommends: "now" }, /gives no why/],
		[{ recommends: "now", why: "x", more: 1 }, /a field more/],
		[{ recommends: "gone", why: "x" }, /none of the options: now, later/],
		[{ recommends: "now", why: "x", own: { label: "now", means: "m" } }, /an option already/],
		[{ recommends: "now", why: "x", own: { label: "stage", means: "m" } }, /does not prefer/],
		[{ recommends: "gone", why: "x", own: { label: "stage", means: "m" } }, /none of the options: now, later, stage/],
		[{ recommends: "stage", why: "x", own: { label: "stage" } }, /no label and means/],
		[{ recommends: "stage", why: "x", own: [] }, /at most one/],
	] as [unknown, RegExp][]) assert.throws(() => checkVerdictSource(source, ["now", "later"]), message);
});

test("a lens is a body under its title, and a why is kept to a line", () => {
	assert.equal(lensOf("# Sage\n\nYou weigh cost.\n\nAnd more.\n"), "You weigh cost.\n\nAnd more.");
	assert.equal(oneLine("\n  First line.\nSecond."), "First line.");
	assert.equal(oneLine("x".repeat(120)), `${"x".repeat(99)}…`);
});

test("a doc is found by quid, name or path, and refused when it is none or ambiguous", () => {
	const twin = doc(ID(9), "topic");
	const two = { ...council, docs: [...council.docs, twin] };
	assert.equal(findDoc(council, ID(1)).name, "topic");
	assert.equal(findDoc(council, `self/${ID(1)}.md`).id, ID(1));
	assert.equal(findDoc(council, "elder").id, ID(3));
	assert.throws(() => findDoc(council, "ghost"), /no doc ghost/);
	assert.throws(() => findDoc(two, "topic"), /names 2 docs/);
});

test("the options a doc puts to the council are its own, then each a sage added", () => {
	const verdicts: Verdict[] = [{ id: ID(7), round: 1, sage: ID(3), recommends: "stage", why: "x", own: { label: "stage", means: "In stages" } }];
	assert.deepEqual(optionsOf(topic, verdicts, council).map((option) => option.label), ["now", "later", "stage"]);
	assert.equal(optionsOf(topic, verdicts, council).at(-1)!.by, "elder in round 1");
});

test("a brief names the sage, its lens, how to read the doc, the options and the command that records the verdict", () => {
	const brief = renderBrief(council, topic, council.sages[0]!, 1, []);
	for (const part of ["You are pennywise", "You weigh pennywise.", `nosedive crud --read ${ID(1)}`, "  - now: Ship it now", `nosedive verdict.moot ${ID(1)} --sage pennywise -`, "round 1"]) assert.ok(brief.includes(part), part);
	assert.ok(!brief.includes("earlier rounds"));
	const later = renderBrief(council, topic, council.sages[0]!, 2, [{ id: ID(7), round: 1, sage: ID(3), recommends: "now", why: "Cheap.\nMore." }]);
	assert.ok(later.includes("round 1, elder recommended now: Cheap."));
});

test("verdicts list per round, with who is yet to answer", () => {
	const verdicts: Verdict[] = [{ id: ID(7), round: 1, sage: ID(3), recommends: "now", why: "Cheap.\nMore." }];
	assert.equal(renderVerdicts(council, topic, [{ id: ID(8), round: 1 }], verdicts), `topic (${ID(1)}): 1 round\n\nround 1\n  elder: recommends now: Cheap.\n  waiting on: pennywise`);
});
