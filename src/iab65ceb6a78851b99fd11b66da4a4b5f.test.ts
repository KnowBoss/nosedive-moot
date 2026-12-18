import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { dropHero, makeHero, runImpl, SHA } from "../lib/moot/test-hero.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";

test("round <source> records the next round from a YAML file or JSON on stdin, and fails as JSON", async () => {
	const hero = makeHero();
	try {
		writeFileSync(
			join(hero, "round.yaml"),
			`pr: https://github.com/example/widgets/pull/12\nhead: ${SHA("a")}\nmoot: q1\nfindings:\n  - sage: risk\n    severity: blocker\n    finding: Deletes the wrong branch\n  - sage: simplicity\n    severity: nit\n    finding: Rename tmp\n`,
		);
		const first = await runImpl(round, hero, { source: "round.yaml" });
		assert.equal(first.failed, false);
		assert.deepEqual(first.json, {
			ok: true,
			pr: "example/widgets#12",
			round: 1,
			head: SHA("a"),
			moot: "q1",
			blockers: 1,
			findings: [
				{ n: 1, sage: "risk", severity: "blocker", finding: "Deletes the wrong branch" },
				{ n: 2, sage: "simplicity", severity: "nit", finding: "Rename tmp" },
			],
		});
		const second = await runImpl(round, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", head: SHA("b"), round: 2, findings: [] }));
		assert.deepEqual(second.json, { ok: true, pr: "example/widgets#12", round: 2, head: SHA("b"), blockers: 0, findings: [] });

		const bad = await runImpl(round, hero, { source: "-" }, "pr: example/widgets#12\nhead: nope\nfindings: []\n");
		assert.equal(bad.failed, true);
		assert.equal(bad.json.ok, false);
		assert.equal(bad.json.code, "invalid");
		assert.match(bad.json.error, /commit sha/);
		assert.equal((await runImpl(round, hero, { source: "missing.yaml" })).json.code, "missing");
		assert.equal((await runImpl(round, hero, { source: "-" }, "- a list")).json.code, "invalid");
		const outside = await runImpl(round, "/", { source: "-" }, "{}");
		assert.equal(outside.failed, true);
		assert.equal(outside.json.code, "no-hero");
	} finally {
		dropHero(hero);
	}
});
