import assert from "node:assert/strict";
import { test } from "node:test";
import { dropHero, makeHero, runImpl, SHA } from "../lib/moot/test-hero.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";
import { ief74b3b003e95bceb48898f3707bbc46 as settle } from "./ief74b3b003e95bceb48898f3707bbc46.ts";

test("settle <source> sets outcomes and prints the round's findings with their status; refusals fail as JSON", async () => {
	const hero = makeHero();
	try {
		const findings = [
			{ sage: "risk", severity: "should-fix", finding: "No cap on retries" },
			{ sage: "cost", severity: "nit", finding: "Widens scope" },
		];
		await runImpl(round, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", head: SHA("a"), findings }));
		const done = await runImpl(settle, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", round: 1, findings: [{ n: 1, outcome: "fixed" }, { n: 2, outcome: "follow-up", issue: "example/widgets#13" }] }));
		assert.equal(done.failed, false);
		assert.deepEqual(done.json, {
			ok: true,
			pr: "example/widgets#12",
			round: 1,
			findings: [
				{ n: 1, sage: "risk", severity: "should-fix", finding: "No cap on retries", outcome: "fixed", status: "fixed-in-round-1" },
				{ n: 2, sage: "cost", severity: "nit", finding: "Widens scope", outcome: "follow-up", issue: "example/widgets#13", status: "followed-up" },
			],
		});
		const noLink = await runImpl(settle, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", round: 1, findings: [{ n: 2, outcome: "follow-up" }] }));
		assert.equal(noLink.failed, true);
		assert.equal(noLink.json.code, "invalid");
		const noRound = await runImpl(settle, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", round: 4, findings: [{ n: 1, outcome: "fixed" }] }));
		assert.equal(noRound.json.code, "missing");
	} finally {
		dropHero(hero);
	}
});
