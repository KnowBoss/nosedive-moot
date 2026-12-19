import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { lockFile, normalizeHead, normalizePr, readRecord, recordRound, roundsDir, roundsFile, settle, verdict, writeRecordWith } from "./rounds.ts";
import { SHA, withHome } from "./test-home.ts";

const PR = "example/widgets#12";
const ISSUE = "https://github.com/example/widgets/issues/40";
const WHY = "Caching the whole index is its own feature";
const check = (head: string) => verdict(readRecord(normalizePr(PR)), head);
const codes = (v: ReturnType<typeof verdict>) => v.gaps.map((g) => g.code);

test("normalizePr spells GitHub and Azure DevOps PRs one way and refuses any other link; normalizeHead takes only full shas", () => {
	assert.equal(normalizePr("Example/Widgets#12"), "example/widgets#12");
	assert.equal(normalizePr("https://github.com/Example/Widgets/pull/12/"), "example/widgets#12");
	assert.equal(normalizePr("https://dev.azure.com/Org/Proj/_git/Repo/pullrequest/7?_a=files"), "https://dev.azure.com/org/proj/_git/repo/pullrequest/7");
	assert.equal(normalizePr("https://org.visualstudio.com/DefaultCollection/Proj/_git/Repo/pullrequest/7"), "https://dev.azure.com/org/proj/_git/repo/pullrequest/7");
	assert.throws(() => normalizePr("https://forge.example/p?id=12"), /not a PR moot knows/);
	assert.throws(() => normalizePr("https://user:pw@github.com/example/widgets/pull/12"), /carries credentials/);
	assert.throws(() => normalizePr("http://github.com/example/widgets/pull/12"), /not a PR moot knows/);
	assert.throws(() => normalizePr("widgets 12"), /not a PR moot knows/);
	assert.throws(() => normalizePr(""), /give the PR/);
	assert.equal(normalizeHead(SHA("A")), SHA("a"));
	assert.throws(() => normalizeHead("abcdef1"), /full commit sha/, "a short sha could name another commit");
});

test("no round yet: not ready, naming the command that records one, and nothing written", () =>
	withHome(() => {
		const v = check(SHA("a"));
		assert.equal(v.ready, false);
		assert.equal(v.latest, null);
		assert.deepEqual(codes(v), ["no-rounds"]);
		assert.match(v.gaps[0]!.fix, /moot:round/);
		assert.equal(existsSync(roundsFile(normalizePr(PR))), false);
	}));

test("records live under the home's .nosedive/moots/rounds, one file per PR", () =>
	withHome((home) => {
		assert.equal(roundsDir(), join(home, ".nosedive", "moots", "rounds"));
		recordRound({ pr: PR, head: SHA("a"), findings: [] });
		recordRound({ pr: "example/widgets#13", head: SHA("a"), findings: [] });
		assert.equal(readdirSync(roundsDir()).filter((f) => f.endsWith(".json")).length, 2);
		assert.equal(readdirSync(roundsDir()).some((f) => f.endsWith(".tmp") || f.endsWith(".lock")), false, "no temp file or lock is left behind");
	}));

test("round 1 fixes its nits and should-fixes too; once all are settled, a clean round on the new head is ready", () =>
	withHome(() => {
		recordRound({
			pr: PR,
			head: SHA("a"),
			findings: [
				{ sage: "risk", severity: "should-fix", finding: "The retry loop has no cap" },
				{ sage: "simplicity", severity: "nit", finding: "Rename tmp to staged" },
				{ sage: "cost", severity: "should-fix", finding: "Caching the whole index widens this PR" },
			],
		});
		let v = check(SHA("a"));
		assert.equal(v.clean, true, "round 1 had no blockers");
		assert.deepEqual(codes(v), ["unsettled", "unsettled", "unsettled"], "every round-1 finding needs an outcome");
		assert.match(v.gaps[0]!.fix, /fix it in the PR/);
		assert.throws(() => settle({ pr: PR, round: 1, findings: [{ n: 3, outcome: "follow-up", issue: ISSUE }] }), /needs a why/, "a round-1 follow-up says why it widens scope");
		settle({ pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }, { n: 2, outcome: "fixed" }, { n: 3, outcome: "follow-up", issue: ISSUE, why: WHY }] });
		v = check(SHA("b"));
		assert.deepEqual(codes(v), ["stale-head"], "the fixes moved the head: a new round is needed");
		recordRound({ pr: PR, head: SHA("b"), findings: [] });
		v = check(SHA("b"));
		assert.equal(v.ready, true);
		assert.deepEqual(v.rounds[0]!.findings.map((f) => f.status), ["fixed-in-round-1", "fixed-in-round-1", "followed-up"]);
		assert.equal(v.rounds[0]!.findings[2]!.issue, ISSUE);
		assert.equal(v.rounds[0]!.findings[2]!.why, WHY);
	}));

test("from round 2 on, new nits and should-fixes are followed up, never fixed in the PR, and don't block", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Deletes the wrong branch", outcome: "fixed" }] });
		recordRound({
			pr: PR,
			head: SHA("b"),
			findings: [
				{ sage: "experience", severity: "nit", finding: "Message says 'ok' twice" },
				{ sage: "delivery", severity: "should-fix", finding: "No test for the empty list" },
			],
		});
		let v = check(SHA("b"));
		assert.equal(v.clean, true);
		assert.deepEqual(codes(v), ["unsettled", "unsettled"]);
		assert.match(v.gaps[0]!.fix, /follow-up issue/);
		assert.throws(() => settle({ pr: PR, round: 2, findings: [{ n: 1, outcome: "fixed" }] }), /from round 2 on only blockers are fixed/);
		settle({ pr: PR, round: 2, findings: [{ n: 1, outcome: "follow-up", issue: ISSUE }, { n: 2, outcome: "follow-up", issue: "example/widgets#41" }] });
		v = check(SHA("b"));
		assert.equal(v.ready, true, "no new round: the head didn't move, and a later follow-up needs no why");
		assert.deepEqual(v.rounds.map((r) => r.findings.map((f) => f.status)), [["fixed-in-round-1"], ["followed-up", "followed-up"]]);
	}));

test("a blocker fixed in a later round, then a clean full round on the fixed head: ready", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [] });
		recordRound({ pr: PR, head: SHA("b"), moot: "01a30000-0000-7000-8000-0000000000aa", findings: [{ sage: "architecture", severity: "blocker", finding: "The lock is never released on error" }] });
		let v = check(SHA("b"));
		assert.equal(v.clean, false);
		assert.deepEqual(codes(v), ["blockers"], "the blockers gap covers the open blocker");
		assert.match(v.gaps[0]!.message, /1 not yet marked fixed/);
		assert.match(v.gaps[0]!.fix, /^fix each in the PR/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("b"), findings: [] }), /had blockers on/, "a re-moot of the same head after blockers is refused");
		settle({ pr: PR, round: 2, findings: [{ n: 1, outcome: "fixed" }] });
		v = check(SHA("b"));
		assert.match(v.gaps[0]!.message, /all marked fixed/);
		assert.match(v.gaps[0]!.fix, /^push the fixes, then re-moot/, "every blocker is marked fixed: only the push and re-moot remain");
		v = check(SHA("c"));
		assert.match(v.gaps[0]!.fix, new RegExp(`^re-moot ${SHA("c")}`), "pushed: only the re-moot remains");
		recordRound({ pr: PR, head: SHA("c"), findings: [] });
		v = check(SHA("c"));
		assert.equal(v.ready, true);
		assert.equal(v.rounds[1]!.moot, "01a30000-0000-7000-8000-0000000000aa");
		assert.equal(v.rounds[1]!.findings[0]!.status, "fixed-as-blocker");
	}));

test("an unsettled blocker from an earlier round, round 1 included, is told to be marked fixed, never followed up", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Leaks the token" }] });
		recordRound({ pr: PR, head: SHA("b"), findings: [] });
		const v = check(SHA("b"));
		assert.deepEqual(codes(v), ["unsettled"]);
		assert.match(v.gaps[0]!.fix, /never followed up/);
		assert.doesNotMatch(v.gaps[0]!.fix, /file an issue/);
	}));

test("a push after a clean round: not ready until a round runs on the new head", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [] });
		assert.equal(check(SHA("a")).ready, true);
		const v = check(`${"a".repeat(39)}b`);
		assert.equal(v.ready, false, "a head sharing a long prefix is another commit");
		assert.equal(v.clean, true);
		assert.equal(v.onHead, false);
		assert.deepEqual(codes(v), ["stale-head"]);
	}));

test("settle refuses a missing or null outcome, so a follow-up never loses its link; a record with one shows a no-link gap", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue: ISSUE, why: WHY }] });
		assert.throws(() => settle({ pr: PR, round: 1, findings: [{ n: 1, outcome: null }] }), /give an outcome/);
		assert.throws(() => settle({ pr: PR, round: 1, findings: [{ n: 1 }] }), /give an outcome/);
		assert.equal(readRecord(normalizePr(PR)).rounds[0]!.findings[0]!.issue, ISSUE);
		// A record edited by hand (or by an older moot) with a follow-up and no link.
		const file = roundsFile(normalizePr(PR));
		const rec = JSON.parse(readFileSync(file, "utf8"));
		delete rec.rounds[0].findings[0].issue;
		writeFileSync(file, JSON.stringify(rec));
		const v = check(SHA("a"));
		assert.equal(v.ready, false);
		assert.deepEqual(codes(v), ["no-link"]);
		assert.match(v.gaps[0]!.fix, /and why/, "a round-1 follow-up's advice asks for the why settle needs");
	}));

test("findings marked fixed on the latest round's own head: not ready until a round judges a head with the fixes", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "simplicity", severity: "nit", finding: "Rename tmp" }] });
		settle({ pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }] });
		const v = check(SHA("a"));
		assert.equal(v.ready, false);
		assert.deepEqual(codes(v), ["unmooted-fixes"]);
		assert.match(v.gaps[0]!.fix, /push the fixes, then re-moot/);
		assert.deepEqual(codes(check(SHA("b"))), ["stale-head"]);
		recordRound({ pr: PR, head: SHA("b"), findings: [] });
		assert.equal(check(SHA("b")).ready, true);
	}));

test("the verdict checks stored outcomes against the rules, so a record edited by hand can't read as ready", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Leaks the token", outcome: "fixed" }] });
		recordRound({ pr: PR, head: SHA("b"), findings: [{ sage: "cost", severity: "nit", finding: "Typo", outcome: "follow-up", issue: ISSUE }] });
		assert.equal(check(SHA("b")).ready, true);
		const file = roundsFile(normalizePr(PR));
		const rec = JSON.parse(readFileSync(file, "utf8"));
		rec.rounds[1].findings[0] = { ...rec.rounds[1].findings[0], outcome: "fixed", issue: undefined };
		rec.rounds[0].findings[0] = { ...rec.rounds[0].findings[0], outcome: "follow-up", issue: ISSUE, why: WHY };
		writeFileSync(file, JSON.stringify(rec));
		const v = check(SHA("b"));
		assert.equal(v.ready, false);
		assert.deepEqual(codes(v), ["unmooted-fixes", "bad-outcome", "bad-outcome"], "the forged fix also asks for a round on its head");
		assert.match(v.gaps[1]!.message, /a blocker is fixed in the PR/);
		assert.match(v.gaps[2]!.message, /from round 2 on only blockers are fixed/);
	}));

test("a later round on the same head can't hide a finding marked fixed on that head", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "simplicity", severity: "nit", finding: "Rename tmp" }] });
		recordRound({ pr: PR, head: SHA("a"), findings: [] });
		settle({ pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }] });
		const v = check(SHA("a"));
		assert.equal(v.ready, false);
		assert.deepEqual(codes(v), ["unmooted-fixes"]);
		assert.match(v.gaps[0]!.message, /round 1/);
		recordRound({ pr: PR, head: SHA("b"), findings: [] });
		assert.equal(check(SHA("b")).ready, true);
	}));

test("a refused PR link isn't echoed; an issue is taken only in a form that names it by id and carries no token", () =>
	withHome(() => {
		assert.throws(
			() => normalizePr("https://forge.example/pr?id=12&token=s3cr3t"),
			(e: any) => e.code === "invalid" && !e.message.includes("s3cr3t") && !e.message.includes("forge.example"),
		);
		const nit = (issue: string) => ({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue, why: WHY }] });
		for (const bad of [
			"https://github.com/example/widgets/issues/40?token=s3cr3t#top",
			"https://bugs.example/show_bug.cgi?id=42",
			"https://bugs.example/",
			"http://github.com/example/widgets/issues/40",
			"https://github.com/example/widgets",
			"https://github.com/example/widgets/pull/41",
		]) {
			assert.throws(() => recordRound(nit(bad)), (e: any) => e.code === "invalid" && /needs the follow-up issue as/.test(e.message) && !e.message.includes("s3cr3t") && !e.message.includes("bugs.example"), bad);
		}
		assert.equal(existsSync(roundsFile(normalizePr(PR))), false);
		for (const good of ["example/widgets#40", ISSUE, "https://dev.azure.com/org/proj/_workitems/edit/7"]) {
			assert.doesNotThrow(() => recordRound({ ...nit(good), head: SHA(String(good.length % 10)) }), good);
		}
	}));

test("the PR under review is never its own follow-up, as a short reference or as an issue link", () =>
	withHome(() => {
		const nit = (issue: string) => ({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue, why: WHY }] });
		for (const self of ["example/widgets#12", "Example/Widgets#12", "https://github.com/example/widgets/issues/12"])
			assert.throws(() => recordRound(nit(self)), /the PR under review itself/, self);
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue: ISSUE, why: WHY }] });
		const file = roundsFile(normalizePr(PR));
		const rec = JSON.parse(readFileSync(file, "utf8"));
		rec.rounds[0].findings[0].issue = "example/widgets#12";
		writeFileSync(file, JSON.stringify(rec));
		assert.deepEqual(codes(check(SHA("a"))), ["no-link"], "a record edited to point at the PR itself reads as no link");
	}));

test("number zero names no issue and no PR", () =>
	withHome(() => {
		for (const pr of ["example/widgets#0", "https://github.com/example/widgets/pull/0", "https://dev.azure.com/org/proj/_git/repo/pullrequest/0"])
			assert.throws(() => normalizePr(pr), /not a PR moot knows/, pr);
		assert.equal(normalizePr("example/widgets#012"), "example/widgets#12");
		const nit = (issue: string) => ({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue, why: WHY }] });
		for (const issue of ["example/widgets#0", "https://github.com/example/widgets/issues/0", "https://dev.azure.com/org/proj/_workitems/edit/0"])
			assert.throws(() => recordRound(nit(issue)), /needs the follow-up issue as/, issue);
	}));

test("a short or failed write never replaces the last good record, and leaves no temp file", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Leaks the token" }] });
		const pr = normalizePr(PR);
		const before = readFileSync(roundsFile(pr), "utf8");
		const rec = readRecord(pr);
		rec.rounds.push({ round: 2, head: SHA("b"), at: "1970-01-01T00:00:00.000Z", findings: [] });
		// A writer that writes 7 bytes at a time: the whole record still lands.
		writeRecordWith(rec, (fd, data, offset, length) => writeSync(fd, data, offset, Math.min(7, length)));
		assert.equal(readRecord(pr).rounds.length, 2);
		const after = readFileSync(roundsFile(pr), "utf8");
		// A writer that stalls, then one that fails mid-way: the record is untouched, and no temp file is left.
		rec.rounds.push({ round: 3, head: SHA("c"), at: "1970-01-01T00:00:00.000Z", findings: [] });
		assert.throws(() => writeRecordWith(rec, () => 0), /made no progress/);
		let calls = 0;
		assert.throws(() => writeRecordWith(rec, (fd, data, offset) => (++calls > 1 ? (() => { throw new Error("ENOSPC"); })() : writeSync(fd, data, offset, 10))), /ENOSPC/);
		assert.equal(readFileSync(roundsFile(pr), "utf8"), after);
		assert.notEqual(after, before);
		assert.deepEqual(readdirSync(roundsDir()).filter((f) => f.endsWith(".tmp")), []);
	}));

test("an Azure DevOps PR id moot returns is one it takes back unchanged", () => {
	const id = normalizePr("https://dev.azure.com/org/100%25/_git/Repo/pullrequest/7");
	assert.equal(id, "https://dev.azure.com/org/100%25/_git/repo/pullrequest/7");
	assert.equal(normalizePr(id), id);
	const spaced = normalizePr("https://dev.azure.com/Org/My%20Proj/_git/Repo/pullrequest/7");
	assert.equal(normalizePr(spaced), spaced);
});

test("one Azure DevOps PR has one record however its link is spelled", () => {
	const one = normalizePr("https://dev.azure.com/Org/My%20Proj/_git/Repo/pullrequest/7");
	assert.equal(normalizePr("https://dev.azure.com/org/my%20proj/_git/%52epo/pullrequest/7"), one);
	assert.equal(normalizePr("https://org.visualstudio.com/My%20Proj/_git/repo/pullrequest/7"), one);
	assert.throws(() => normalizePr("https://dev.azure.com/org/proj/_git/a%2Fb/pullrequest/7"), /decodes to a separator/);
	assert.throws(() => normalizePr("https://dev.azure.com/org/proj/_git/%E0%A4%A/pullrequest/7"), /badly encoded/);
});

test("a stored follow-up whose issue isn't an issue reference reads as no link", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "cost", severity: "nit", finding: "x", outcome: "follow-up", issue: ISSUE, why: WHY }] });
		const file = roundsFile(normalizePr(PR));
		const rec = JSON.parse(readFileSync(file, "utf8"));
		rec.rounds[0].findings[0].issue = "https://bugs.example/";
		writeFileSync(file, JSON.stringify(rec));
		assert.deepEqual(codes(check(SHA("a"))), ["no-link"]);
	}));

test("a stored record of the wrong shape is refused as corrupt, so a misspelled severity can't read as clean", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Leaks the token" }] });
		const file = roundsFile(normalizePr(PR));
		const good = readFileSync(file, "utf8");
		const edits: [(rec: any) => void, RegExp][] = [
			[(rec) => (rec.rounds[0].findings[0].severity = "Blocker"), /unknown severity "Blocker"/],
			[(rec) => (rec.rounds[0].findings[0].outcome = "done"), /unknown outcome/],
			[(rec) => delete rec.rounds[0].findings[0].sage, /no sage or finding/],
			[(rec) => (rec.rounds[0].findings[0].n = 3), /numbered 3/],
			[(rec) => (rec.rounds[0].round = 2), /round 1 is numbered 2/],
			[(rec) => (rec.rounds[0].head = "abc1234"), /no full head sha/],
			[(rec) => delete rec.rounds[0].findings, /no findings list/],
		];
		for (const [edit, why] of edits) {
			const rec = JSON.parse(good);
			edit(rec);
			writeFileSync(file, JSON.stringify(rec));
			assert.throws(() => check(SHA("a")), (e: any) => e.code === "corrupt" && why.test(e.message) && e.message.includes(file));
		}
	}));

test("a PR link with credentials is refused without echoing them", () => {
	assert.throws(
		() => normalizePr("https://someone:s3cr3t-t0ken@github.com/example/widgets/pull/12"),
		(e: any) => e.code === "invalid" && /carries credentials/.test(e.message) && !e.message.includes("s3cr3t") && !e.message.includes("someone"),
	);
});

test("refusals write nothing: a follow-up with no link or with credentials, a followed-up blocker, a later nit fixed, a wrong round number, unknown fields", () =>
	withHome(() => {
		const file = roundsFile(normalizePr(PR));
		const nit = (extra: Record<string, unknown>) => ({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "nit", finding: "x", ...extra }] });
		assert.throws(() => recordRound(nit({ outcome: "follow-up", why: WHY })), /needs the follow-up issue as/);
		assert.throws(() => recordRound(nit({ outcome: "follow-up", why: WHY, issue: "https://user:secret@github.com/example/widgets/issues/1" })), /carries credentials/);
		assert.throws(() => recordRound(nit({ outcome: "fixed", issue: ISSUE })), /goes with outcome follow-up/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "x", outcome: "follow-up", issue: ISSUE, why: WHY }] }), /never followed up/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "major", finding: "x" }] }), /severity must be/);
		assert.throws(() => recordRound(nit({ finding: "x\ny" })), /one line/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("a"), round: 2, findings: [] }), /the next is 1/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("a"), findings: [], extra: 1 }), /unknown field extra/);
		assert.throws(() => recordRound({ pr: PR, head: SHA("a") }), /findings must be a list/);
		assert.equal(existsSync(file), false);
		const { round } = recordRound({ pr: PR, head: SHA("a"), round: 1, findings: [{ sage: "risk", severity: "nit", finding: "x", outcome: "fixed" }] }, new Date(0));
		assert.deepEqual(round, { round: 1, head: SHA("a"), at: "1970-01-01T00:00:00.000Z", findings: [{ n: 1, sage: "risk", severity: "nit", finding: "x", outcome: "fixed" }] });
	}));

test("a later round refuses a fixed nit at record time too, and settle refuses all of a batch when one fails", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "nit", finding: "x" }, { sage: "cost", severity: "should-fix", finding: "y" }] });
		assert.throws(() => recordRound({ pr: PR, head: SHA("b"), findings: [{ sage: "risk", severity: "nit", finding: "z", outcome: "fixed" }] }), /only blockers are fixed/);
		assert.throws(() => settle({ pr: PR, round: 1, findings: [{ n: 1, outcome: "fixed" }, { n: 2, outcome: "follow-up" }] }), /link/);
		assert.equal(readRecord(normalizePr(PR)).rounds[0]!.findings[0]!.outcome, undefined, "the first settle wasn't written");
		assert.throws(() => settle({ pr: PR, round: 3, findings: [{ n: 1, outcome: "fixed" }] }), /has no round 3/);
		assert.throws(() => settle({ pr: PR, round: 1, findings: [{ n: 9, outcome: "fixed" }] }), /has no finding 9/);
		assert.throws(() => settle({ pr: "example/other#1", round: 1, findings: [{ n: 1, outcome: "fixed" }] }), /no round is recorded/);
		const { round } = settle({ pr: PR, round: 1, findings: [{ n: 2, outcome: "follow-up", issue: ISSUE, why: WHY }] });
		assert.equal(round.findings[1]!.issue, ISSUE);
		settle({ pr: PR, round: 1, findings: [{ n: 2, outcome: "fixed" }] });
		const f = readRecord(normalizePr(PR)).rounds[0]!.findings[1]!;
		assert.equal(f.issue, undefined, "a changed outcome drops the old link");
		assert.equal(f.why, undefined);
	}));

test("an unreadable or corrupt record is never read as empty, so its rounds are never overwritten", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "x" }] });
		const file = roundsFile(normalizePr(PR));
		const before = readFileSync(file, "utf8");
		writeFileSync(file, "{ not json");
		assert.throws(() => readRecord(normalizePr(PR)), (e: any) => e.code === "corrupt" && e.message.includes(file));
		assert.throws(() => recordRound({ pr: PR, head: SHA("b"), findings: [] }), (e: any) => e.code === "corrupt");
		assert.equal(readFileSync(file, "utf8"), "{ not json");
		writeFileSync(file, before);
		if (process.platform !== "win32" && process.getuid?.() !== 0) {
			chmodSync(file, 0o000);
			try {
				assert.throws(() => recordRound({ pr: PR, head: SHA("b"), findings: [] }), (e: any) => e.code === "unreadable" && e.message.includes(file));
			} finally {
				chmodSync(file, 0o600);
			}
			assert.equal(readFileSync(file, "utf8"), before);
		}
	}));

test("a held lock makes a writer wait and then fail busy, writing nothing; a symlinked record is refused", () =>
	withHome(() => {
		recordRound({ pr: PR, head: SHA("a"), findings: [] });
		writeFileSync(lockFile(normalizePr(PR)), "");
		const start = Date.now();
		assert.throws(() => recordRound({ pr: PR, head: SHA("b"), findings: [] }), (e: any) => e.code === "busy" && e.message.includes(".lock"));
		assert.ok(Date.now() - start >= 4000, "it waited for the lock first");
		assert.equal(readRecord(normalizePr(PR)).rounds.length, 1);
		const other = normalizePr("example/widgets#99");
		mkdirSync(roundsDir(), { recursive: true });
		symlinkSync(roundsFile(normalizePr(PR)), roundsFile(other));
		assert.throws(() => readRecord(other), (e: any) => e.code === "refused");
		assert.throws(() => recordRound({ pr: other, head: SHA("a"), findings: [] }), (e: any) => e.code === "refused");
	}));
