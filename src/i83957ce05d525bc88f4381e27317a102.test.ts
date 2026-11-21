// moot [<argv>...]
import assert from "node:assert/strict";
import { test } from "node:test";
import { hero, ok, verdict } from "../test/harness.ts";

const h = hero();
h.sage("pennywise", "You weigh what a choice costs to undo. You distrust anything with no way back.");
h.sage("elder", "You weigh how it reads in a year.", "elder@example.com");

test("bare, or with --help, it prints each usage and the whole flow", () => {
	for (const args of [["moot"], ["moot", "--help"]]) {
		const out = ok(h.run(args));
		for (const line of ["nosedive moot <doc>", "nosedive moot <doc> --verdicts", "nosedive verdict.moot <doc> --sage <sage> <source>", "nosedive crud moot:sage", "nosedive moot rollout-plan --verdicts"]) assert.ok(out.includes(line), `${args.join(" ")} lacks ${line}`);
	}
});

test("top-level help lists moot and hides verdict.moot; help --more lists both", () => {
	const help = ok(h.run(["help"]));
	assert.match(help, /\n {2}moot {2}Puts a doc before the hero's council/);
	assert.doesNotMatch(help, /verdict\.moot/);
	assert.match(ok(h.run(["help", "--more"])), /\n {2}verdict\.moot {2}Records one sage's verdict/);
});

test("it opens round 1 on a doc: a round doc linked about.moot, the doc untouched, and a brief per sage", () => {
	const doc = h.doc("opens-one");
	const before = h.read(doc);
	const out = ok(h.run(["moot", "opens-one"]));
	assert.match(out, new RegExp(`Opened round 1 of the moot on opens-one \\(${doc}\\) before 2 sages: elder, pennywise\\.`));
	const [round] = h.ofKind("round").filter((id) => h.read(id).includes(`${doc}.md`));
	assert.match(h.read(round!), new RegExp(`^---\\nkind: round\\nid: ${round}\\nname: opens-one-round-1\\n[^]*meta:\\n {2}round: 1\\n[^]*links:\\n {2}- self/${doc}\\.md:\\n {6}rel: about\\.moot\\n---\\n`));
	assert.equal(h.read(doc), before, "the doc it judges is not edited");
	assert.ok(h.clean());
});

test("the brief is complete for a subagent that has seen nothing else", () => {
	const doc = h.doc("brief-one", [{ label: "now", means: "Ship it now" }, { label: "later", means: "Ship it later" }]);
	const out = ok(h.run(["moot", doc]));
	const brief = /== pennywise: played by a subagent\.[^\n]*\n-----\n([^]*?)\n-----/.exec(out)?.[1];
	assert.ok(brief, "pennywise's brief is printed between dashes");
	for (const part of [
		"You are pennywise",
		"You weigh what a choice costs to undo",
		`nosedive crud --read ${doc}`,
		"  - now: Ship it now",
		"  - later: Ship it later",
		`nosedive verdict.moot ${doc} --sage pennywise -`,
		"recommends: now",
		"own: {label: <your label>, means: <the decision it records>}",
		"Never add an option and recommend a different one",
		"round 1",
	]) assert.ok(brief.includes(part), `the brief lacks: ${part}`);
	assert.ok(!brief.includes("You weigh how it reads in a year"), "a sage's brief holds its own lens only");
});

test("a sage with an email is a real person to contact; one with none is played by a subagent", () => {
	const out = ok(h.run(["moot", h.doc("who-plays")]));
	assert.match(out, /== elder: a real person\. Contact elder@example\.com \(or look them up by that email in a chat system\)/);
	assert.match(out, /== pennywise: played by a subagent\. Spawn one with the brief and no other context/);
});

test("a doc with no options asks each sage to add its own", () => {
	const out = ok(h.run(["moot", h.doc("no-options", [])]));
	assert.match(out, /The doc lists no options, so you must add one of your own\./);
});

test("a second moot opens round 2, and its briefs carry what was said and any option added", () => {
	const doc = h.doc("two-rounds");
	ok(h.run(["moot", doc]));
	ok(h.run(["verdict.moot", doc, "--sage", "pennywise", "-"], verdict({ recommends: "now", why: "Reversible.\nEasy." })));
	ok(h.run(["verdict.moot", doc, "--sage", "elder", "-"], verdict({ recommends: "stage", own: { label: "stage", means: "Ship it in stages" }, why: "A third way." })));
	const out = ok(h.run(["moot", doc]));
	assert.match(out, /Opened round 2 of the moot on two-rounds/);
	assert.match(out, /  - stage: Ship it in stages \(added by elder in round 1\)/);
	assert.match(out, /round 1, pennywise recommended now: Reversible\./);
	assert.match(out, /round 1, elder recommended stage: A third way\./);
});

test("--verdicts lists each round's verdicts: sage, recommends, one-line why, each option added, and who is yet to answer", () => {
	const doc = h.doc("listed");
	ok(h.run(["moot", doc]));
	ok(h.run(["verdict.moot", doc, "--sage", "pennywise", "-"], verdict({ recommends: "later", why: "Wait and see.\nMore reasons." })));
	assert.equal(
		ok(h.run(["moot", "listed", "--verdicts"])),
		`listed (${doc}): 1 round\n\nround 1\n  pennywise: recommends later: Wait and see.\n  waiting on: elder`,
	);
	ok(h.run(["verdict.moot", doc, "--sage", "elder", "-"], verdict({ recommends: "stage", own: { label: "stage", means: "Ship it in stages" }, why: "A third way." })));
	ok(h.run(["moot", doc]));
	ok(h.run(["verdict.moot", doc, "--sage", "pennywise", "-"], verdict({ recommends: "stage", why: "Fine, stage it." })));
	assert.equal(
		ok(h.run(["moot", doc, "--verdicts"])),
		`listed (${doc}): 2 rounds\n\nround 1\n  elder: recommends stage: A third way.\n    adds the option stage: Ship it in stages\n  pennywise: recommends later: Wait and see.\n\nround 2\n  pennywise: recommends stage: Fine, stage it.\n  waiting on: elder`,
	);
});

test("it refuses an unknown doc, no doc or two, an unknown option, and --verdicts on a doc no moot opened, writing nothing", () => {
	const doc = h.doc("refusals");
	const before = h.commits();
	for (const [args, message] of [
		[["moot", "no-such-doc"], /no doc no-such-doc is in this hero's roots/],
		[["moot", doc, "--sage", "pennywise"], /moot has no option --sage/],
		[["moot", doc, "listed"], /moot takes one doc/],
		[["moot", "--verdicts"], /moot takes one doc/],
		[["moot", doc, "--verdicts"], /no moot has been opened on refusals/],
	] as [string[], RegExp][]) {
		const run = h.run(args);
		assert.notEqual(run.code, 0, args.join(" "));
		assert.match(run.err, message);
	}
	assert.equal(h.commits(), before);
	assert.ok(h.clean());
});

test("it refuses a hero with no sages, and tells how to mint one", () => {
	const empty = hero();
	empty.doc("alone");
	const run = empty.run(["moot", "alone"]);
	assert.notEqual(run.code, 0);
	assert.match(run.err, /the council has no sages: mint one with `nosedive crud moot:sage/);
	assert.ok(empty.clean());
});

test("a doc is found by quid, by name or by a path ending its quid", () => {
	const doc = h.doc("by-any-ref");
	ok(h.run(["moot", doc]));
	for (const ref of [doc, "by-any-ref", `self/${doc}.md`]) assert.match(ok(h.run(["moot", ref, "--verdicts"])), /^by-any-ref \(/);
});
