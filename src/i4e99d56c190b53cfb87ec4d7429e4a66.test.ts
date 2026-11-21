// verdict.moot <doc> --sage <sage> <source>
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hero, ok, verdict, write } from "../test/harness.ts";

const h = hero();
const pennywise = h.sage("pennywise", "You weigh what a choice costs to undo.");
h.sage("elder", "You weigh how it reads in a year.", "elder@example.com");
let count = 0;
/** A doc with a moot open on it. */
function opened() {
	const name = `doc-${++count}`;
	const id = h.doc(name);
	ok(h.run(["moot", id]));
	return { id, name };
}
const give = (doc: string, sage: string, change: Record<string, unknown> = {}) => h.run(["verdict.moot", doc, "--sage", sage, "-"], verdict(change));
/** Whether a refused verdict left the hero as it was: no commit, no change, nothing untracked. */
const untouched = (commits: number) => h.commits() === commits && h.clean();

test("it records a verdict as a doc linking the doc judged and its sage, with the round and recommendation as meta and the reasoning as body", () => {
	const { id, name } = opened();
	const out = ok(give(id, "pennywise"));
	const [made] = h.ofKind("verdict").filter((each) => h.read(each).includes(`${id}.md`));
	assert.match(out, new RegExp(`^pennywise recommends now on ${name}, round 1: ${made}$`));
	assert.equal(
		h.read(made!).replace(/scopes:[^]*?\nmeta:/, "scopes:\nmeta:"),
		`---\nkind: verdict\nid: ${made}\nname: ${name}.pennywise.1\ngist: "pennywise recommends now on ${name}, round 1"\nscopes:\nmeta:\n  round: 1\n  recommends: now\nlinks:\n  - self/${id}.md:\n      rel: about.moot\n  - self/${pennywise}.md:\n      rel: by.moot\n---\n\n# Doc 1.pennywise.1\n\n## Reasoning\n\nIt is cheap to undo.\nAnd the risk is low.\n`,
	);
	assert.ok(h.clean());
});

test("it takes its source from a file as well as stdin, and records the verdict of a sage by its quid", () => {
	const { id } = opened();
	const file = write(mkdtempSync(join(tmpdir(), "moot-source-")), "source.yaml", "recommends: later\nwhy: From a file.\n");
	assert.match(ok(h.run(["verdict.moot", id, "--sage", pennywise, file])), /recommends later/);
	assert.ok(h.clean());
});

test("a sage may add one option of its own, which it recommends, and a later verdict may recommend it", () => {
	const { id, name } = opened();
	ok(give(id, "pennywise", { recommends: "stage", own: { label: "stage", means: "Ship it in stages" } }));
	const [made] = h.ofKind("verdict").filter((each) => h.read(each).includes(`${id}.md`));
	assert.match(h.read(made!), /meta:\n {2}round: 1\n {2}recommends: stage\n {2}own:\n {4}label: stage\n {4}means: Ship it in stages\n/);
	ok(h.run(["moot", id]));
	ok(give(id, "pennywise", { recommends: "stage" }));
	assert.match(ok(h.run(["moot", name, "--verdicts"])), /round 2\n {2}pennywise: recommends stage/);
});

test("it refuses an unknown sage, naming the council", () => {
	const { id } = opened();
	const before = h.commits();
	const run = give(id, "nobody");
	assert.notEqual(run.code, 0);
	assert.match(run.err, /no sage nobody is on the council: elder, pennywise/);
	assert.ok(untouched(before));
});

test("it refuses a doc no moot is open on, and a doc that is none", () => {
	const idle = h.doc("idle");
	const before = h.commits();
	assert.match(give(idle, "pennywise").err, /idle is in no open moot: `nosedive moot idle` opens one/);
	assert.match(give("ghost", "pennywise").err, /no doc ghost is in this hero's roots/);
	assert.ok(untouched(before));
});

test("it refuses a second verdict by the same sage in a round, and takes it once the next round is open", () => {
	const { id, name } = opened();
	ok(give(id, "pennywise"));
	const before = h.commits();
	const run = give(id, "pennywise", { recommends: "later" });
	assert.notEqual(run.code, 0);
	assert.match(run.err, new RegExp(`pennywise has given a verdict on ${name} in round 1 already`));
	assert.ok(untouched(before));
	ok(h.run(["moot", id]));
	ok(give(id, "pennywise", { recommends: "later" }));
});

test("it refuses an own option given beside a recommended option it does not prefer", () => {
	const { id } = opened();
	const before = h.commits();
	const run = give(id, "pennywise", { recommends: "now", own: { label: "stage", means: "Ship it in stages" } });
	assert.notEqual(run.code, 0);
	assert.match(run.err, /own option stage is given alongside recommends now, an option it does not prefer/);
	assert.ok(untouched(before));
});

test("it refuses what a source gets wrong, writing and committing nothing", () => {
	const { id } = opened();
	const before = h.commits();
	const own = { label: "stage", means: "Ship it in stages" };
	for (const [change, message] of [
		[{ recommends: "never" }, /recommends never is none of the options: now, later/],
		[{ recommends: "never", own }, /recommends never is none of the options: now, later, stage/],
		[{ recommends: undefined }, /the source gives no recommends/],
		[{ why: undefined }, /the source gives no why/],
		[{ why: "  " }, /the source gives no why/],
		[{ colour: "blue" }, /the source has a field colour/],
		[{ recommends: "now", own: { label: "later", means: "Ship it later" } }, /own option later is an option already/],
		[{ recommends: "stage", own: { label: "stage" } }, /own gives no label and means/],
		[{ recommends: "stage", own: { ...own, extra: 1 } }, /own has a field extra/],
		[{ recommends: "stage", own: [own, { label: "other", means: "Another" }] }, /at most one own option/],
	] as [Record<string, unknown>, RegExp][]) {
		const run = give(id, "pennywise", change);
		assert.notEqual(run.code, 0, message.source);
		assert.match(run.err, message);
		assert.ok(untouched(before), `${message} left something behind`);
	}
	assert.match(h.run(["verdict.moot", id, "--sage", "pennywise", "-"], "[1]").err, /the source is no mapping/);
	assert.ok(untouched(before));
});

test("it needs a recommendation among the options, and an own one when the doc lists none", () => {
	const name = "optionless";
	const id = h.doc(name, []);
	ok(h.run(["moot", id]));
	assert.match(give(id, "pennywise", { recommends: "now" }).err, /recommends now is none of the options: \(the doc lists none: add one of your own\)/);
	ok(give(id, "pennywise", { recommends: "stage", own: { label: "stage", means: "Ship it in stages" } }));
});
