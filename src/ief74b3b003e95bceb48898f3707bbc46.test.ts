import assert from "node:assert/strict";
import { test } from "node:test";
import { runImpl, SHA, withHome } from "../lib/moot/test-home.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";
import { ief74b3b003e95bceb48898f3707bbc46 as settle } from "./ief74b3b003e95bceb48898f3707bbc46.ts";

const PR = "example/widgets#12";
const settleJson = (findings: unknown[], r = 1) => JSON.stringify({ pr: PR, round: r, findings });

test("settle <source> sets outcomes and prints the round's findings with their status; refusals fail as JSON", () =>
	withHome(async (home) => {
		const findings = [
			{ sage: "risk", severity: "should-fix", finding: "No cap on retries" },
			{ sage: "cost", severity: "nit", finding: "Widens scope" },
			{ sage: "hitter", severity: "blocker", finding: "Token in the log" },
		];
		await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: PR, head: SHA("a"), findings }));
		const done = await runImpl(settle, home, { source: "-" }, settleJson([{ n: 1, outcome: "fixed" }, { n: 2, outcome: "follow-up", issue: "example/widgets#13", why: "A new feature" }, { n: 3, outcome: "fixed" }]));
		assert.equal(done.failed, false);
		assert.deepEqual(done.json, {
			ok: true,
			pr: PR,
			round: 1,
			findings: [
				{ n: 1, sage: "risk", severity: "should-fix", finding: "No cap on retries", outcome: "fixed", status: "fixed-in-round-1" },
				{ n: 2, sage: "cost", severity: "nit", finding: "Widens scope", outcome: "follow-up", issue: "example/widgets#13", why: "A new feature", status: "followed-up" },
				{ n: 3, sage: "hitter", severity: "blocker", finding: "Token in the log", outcome: "fixed", status: "fixed-in-round-1" },
			],
		});
		const refusals: [unknown[], RegExp, number?][] = [
			[[{ n: 2, outcome: "follow-up", why: "x" }], /link/],
			[[{ n: 2, outcome: null }], /give an outcome/],
			[[{ n: 3, outcome: "follow-up", issue: "example/widgets#14", why: "x" }], /never followed up/],
			[[{ n: 2, outcome: "follow-up", issue: "example/widgets#14" }], /needs a why/],
		];
		for (const [f, why] of refusals) {
			const r = await runImpl(settle, home, { source: "-" }, settleJson(f));
			assert.equal(r.failed, true);
			assert.equal(r.json.code, "invalid");
			assert.match(r.json.error, why);
		}
		await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: PR, head: SHA("b"), findings: [{ sage: "risk", severity: "nit", finding: "Typo" }] }));
		const laterFixed = await runImpl(settle, home, { source: "-" }, settleJson([{ n: 1, outcome: "fixed" }], 2));
		assert.equal(laterFixed.json.code, "invalid");
		assert.match(laterFixed.json.error, /from round 2 on only blockers are fixed/);
		assert.equal((await runImpl(settle, home, { source: "-" }, settleJson([{ n: 1, outcome: "fixed" }], 4))).json.code, "missing");
	}));
