import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { normalizeHead, normalizePr, readRecord, recordRound, roundsFile, settle, verdict } from "./rounds.ts";
import { dropHero, makeHero, SHA } from "./test-hero.ts";

const PR = "example/widgets#12";
const ISSUE = "https://github.com/example/widgets/issues/40";
const check = (hero: string, head: string) => verdict(readRecord(hero, normalizePr(PR)), head);
const codes = (v: ReturnType<typeof verdict>) => v.gaps.map((g) => g.code);

function withHero(fn: (hero: string) => void) {
	const hero = makeHero();
	try {
		fn(hero);
	} finally {
		dropHero(hero);
	}
}

test("normalizePr spells a GitHub PR one way and keeps other links; normalizeHead takes 7 to 40 hex digits", () => {
	assert.equal(normalizePr("Example/Widgets#12"), "example/widgets#12");
	assert.equal(normalizePr("https://github.com/Example/Widgets/pull/12/"), "example/widgets#12");
	assert.equal(normalizePr("https://dev.azure.com/org/proj/_git/repo/pullrequest/7?_a=files"), "https://dev.azure.com/org/proj/_git/repo/pullrequest/7");
	assert.throws(() => normalizePr("widgets 12"), /not a PR/);
	assert.throws(() => normalizePr(""), /give the PR/);
	assert.equal(normalizeHead("ABCDEF1"), "abcdef1");
	assert.throws(() => normalizeHead("abc"), /commit sha/);
});

test("no round yet: not ready, naming the command that records one", () =>
	withHero((hero) => {
		const v = check(hero, SHA("a"));
		assert.equal(v.ready, false);
		assert.equal(v.latest, null);
		assert.deepEqual(codes(v), ["no-rounds"]);
		assert.match(v.gaps[0]!.fix, /moot:round/);
		assert.equal(existsSync(roundsFile(hero, normalizePr(PR))), false, "a verdict writes nothing");
	}));

test("round 1 fixes its nits and should-fixes too; once all are settled, a clean round on the new head is ready", () =>
	withHero((hero) => {
		recordRound(hero, {
			pr: PR,
			head: SHA("a"),
			findings: [
				{ sage: "risk", severity: "should-fix", finding: "The retry loop has no cap" },
				{ sage: "simplicity", severity: "nit", finding: "Rename tmp to staged" },
				{ sage: "cost", severity: "should-fix", finding: "Caching the whole index widens this PR" },
			],
		});
		let v = check(hero, SHA("a"));
		assert.equal(v.clean, true, "round 1 had no blockers");
		assert.deepEqual(codes(v), ["unsettled", "unsettled", "unsettled"], "every round-1 finding needs an outcome");
		assert.match(v.gaps[0]!.fix, /fix it in the PR/);
		settle(hero, { pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }, { n: 2, outcome: "fixed" }, { n: 3, outcome: "follow-up", issue: ISSUE }] });
		v = check(hero, SHA("b"));
		assert.deepEqual(codes(v), ["stale-head"], "the fixes moved the head: a new round is needed");
		recordRound(hero, { pr: PR, head: SHA("b"), findings: [] });
		v = check(hero, SHA("b"));
		assert.equal(v.ready, true);
		assert.deepEqual(
			v.rounds[0]!.findings.map((f) => f.status),
			["fixed-in-round-1", "fixed-in-round-1", "followed-up"],
		);
		assert.equal(v.rounds[0]!.findings[2]!.issue, ISSUE);
	}));

test("from round 2 on, new nits and should-fixes are followed up, never fixed in the PR, and don't block", () =>
	withHero((hero) => {
		recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Deletes the wrong branch", outcome: "fixed" }] });
		recordRound(hero, {
			pr: PR,
			head: SHA("b"),
			findings: [
				{ sage: "experience", severity: "nit", finding: "Message says 'ok' twice" },
				{ sage: "delivery", severity: "should-fix", finding: "No test for the empty list" },
			],
		});
		let v = check(hero, SHA("b"));
		assert.equal(v.clean, true);
		assert.deepEqual(codes(v), ["unsettled", "unsettled"]);
		assert.match(v.gaps[0]!.fix, /follow-up issue/);
		assert.throws(() => settle(hero, { pr: PR, round: 2, findings: [{ n: 1, outcome: "fixed" }] }), /from round 2 on only blockers are fixed/);
		settle(hero, { pr: PR, round: 2, findings: [{ n: 1, outcome: "follow-up", issue: ISSUE }, { n: 2, outcome: "follow-up", issue: "example/widgets#41" }] });
		v = check(hero, SHA("b"));
		assert.equal(v.ready, true, "no new round: the head didn't move");
		assert.deepEqual(v.rounds.map((r) => r.findings.map((f) => f.status)), [["fixed-in-round-1"], ["followed-up", "followed-up"]]);
	}));

test("a blocker fixed in a later round, then a clean full round on the fixed head: ready", () =>
	withHero((hero) => {
		recordRound(hero, { pr: PR, head: SHA("a"), findings: [] });
		recordRound(hero, { pr: PR, head: SHA("b"), moot: "01a30000-0000-7000-8000-0000000000aa", findings: [{ sage: "architecture", severity: "blocker", finding: "The lock is never released on error" }] });
		let v = check(hero, SHA("b"));
		assert.equal(v.clean, false);
		assert.deepEqual(codes(v), ["blockers"], "the blockers gap covers the open blocker");
		assert.match(v.gaps[0]!.fix, /re-moot the new head/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("b"), findings: [] }), /had blockers on/, "a re-moot of the same head after blockers is refused");
		recordRound(hero, { pr: PR, head: SHA("c"), findings: [] });
		v = check(hero, SHA("c"));
		assert.deepEqual(codes(v), ["unsettled"], "the round-2 blocker must be marked fixed");
		assert.match(v.gaps[0]!.fix, /outcome fixed/);
		settle(hero, { pr: PR, round: 2, findings: [{ n: 1, outcome: "fixed" }] });
		v = check(hero, SHA("c"));
		assert.equal(v.ready, true);
		assert.equal(v.rounds[1]!.moot, "01a30000-0000-7000-8000-0000000000aa");
		assert.equal(v.rounds[1]!.findings[0]!.status, "fixed-as-blocker");
	}));

test("a push after a clean round: not ready until a round runs on the new head", () =>
	withHero((hero) => {
		recordRound(hero, { pr: PR, head: SHA("a"), findings: [] });
		assert.equal(check(hero, SHA("a")).ready, true);
		assert.equal(check(hero, "aaaaaaa").ready, true, "a short sha names the same head");
		const v = check(hero, SHA("d"));
		assert.equal(v.ready, false);
		assert.equal(v.clean, true);
		assert.equal(v.onHead, false);
		assert.deepEqual(codes(v), ["stale-head"]);
	}));

test("refusals write nothing: a follow-up with no link, a followed-up blocker, a later nit fixed, a wrong round number, unknown fields", () =>
	withHero((hero) => {
		const file = roundsFile(hero, normalizePr(PR));
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "nit", finding: "x", outcome: "follow-up" }] }), /needs the follow-up issue's link/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "x", outcome: "follow-up", issue: ISSUE }] }), /never followed up/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "major", finding: "x" }] }), /severity must be/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "nit", finding: "x\ny" }] }), /one line/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), round: 2, findings: [] }), /the next is 1/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a"), findings: [], extra: 1 }), /unknown field extra/);
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("a") }), /findings must be a list/);
		assert.equal(existsSync(file), false);
		const { round } = recordRound(hero, { pr: PR, head: SHA("a"), round: 1, findings: [{ sage: "risk", severity: "nit", finding: "x", outcome: "fixed" }] }, new Date(0));
		assert.deepEqual(round, { round: 1, head: SHA("a"), at: "1970-01-01T00:00:00.000Z", findings: [{ n: 1, sage: "risk", severity: "nit", finding: "x", outcome: "fixed" }] });
	}));

test("a later round refuses a fixed nit at record time too, and settle refuses all of a batch when one fails", () =>
	withHero((hero) => {
		recordRound(hero, { pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "nit", finding: "x" }, { sage: "cost", severity: "should-fix", finding: "y" }] });
		assert.throws(() => recordRound(hero, { pr: PR, head: SHA("b"), findings: [{ sage: "risk", severity: "nit", finding: "z", outcome: "fixed" }] }), /only blockers are fixed/);
		assert.throws(() => settle(hero, { pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }, { n: 2, outcome: "follow-up" }] }), /link/);
		assert.equal(readRecord(hero, normalizePr(PR)).rounds[0]!.findings[0]!.outcome, undefined, "the first settle wasn't written");
		assert.throws(() => settle(hero, { pr: PR, round: 3, findings: [{ n: 1, outcome: "fixed" }] }), /has no round 3/);
		assert.throws(() => settle(hero, { pr: PR, round: 1, findings: [{ n: 9, outcome: "fixed" }] }), /has no finding 9/);
		assert.throws(() => settle(hero, { pr: "example/other#1", round: 1, findings: [{ n: 1, outcome: "fixed" }] }), /no round is recorded/);
		const { round } = settle(hero, { pr: PR, round: 1, findings: [{ n: 2, outcome: "follow-up", issue: ISSUE }] });
		assert.equal(round.findings[1]!.issue, ISSUE);
		settle(hero, { pr: PR, round: 1, findings: [{ n: 2, outcome: "fixed" }] });
		assert.equal(readRecord(hero, normalizePr(PR)).rounds[0]!.findings[1]!.issue, undefined, "a changed outcome drops the old link");
	}));
