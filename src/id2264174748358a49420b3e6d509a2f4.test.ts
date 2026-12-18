import assert from "node:assert/strict";
import { test } from "node:test";
import { dropHero, makeHero, runImpl, SHA } from "../lib/moot/test-hero.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";
import { id2264174748358a49420b3e6d509a2f4 as verdict } from "./id2264174748358a49420b3e6d509a2f4.ts";

test("verdict <pr> --head <sha> prints the rounds and gaps, ok even when not ready; a bad PR or head fails as JSON", async () => {
	const hero = makeHero();
	try {
		const none = await runImpl(verdict, hero, { pr: "example/widgets#12", head: SHA("a") });
		assert.equal(none.failed, false);
		assert.equal(none.json.ok, true);
		assert.equal(none.json.ready, false);
		assert.deepEqual(none.json.gaps.map((g: { code: string }) => g.code), ["no-rounds"]);

		await runImpl(round, hero, { source: "-" }, JSON.stringify({ pr: "example/widgets#12", head: SHA("a"), findings: [] }));
		const run = await runImpl(verdict, hero, { pr: "https://github.com/example/widgets/pull/12", head: SHA("a").toUpperCase() });
		const at = run.json.rounds[0].at;
		assert.deepEqual(run.json, {
			ok: true,
			pr: "example/widgets#12",
			head: SHA("a"),
			rounds: [{ round: 1, head: SHA("a"), at, blockers: 0, findings: [] }],
			latest: 1,
			clean: true,
			onHead: true,
			ready: true,
			gaps: [],
		});
		const pushed = await runImpl(verdict, hero, { pr: "example/widgets#12", head: SHA("b") });
		assert.equal(pushed.json.ready, false);
		assert.equal(pushed.json.onHead, false);
		assert.equal(pushed.json.gaps[0].code, "stale-head");

		const badHead = await runImpl(verdict, hero, { pr: "example/widgets#12", head: "HEAD" });
		assert.equal(badHead.failed, true);
		assert.equal(badHead.json.code, "invalid");
		assert.match(badHead.json.error, /--head/);
		assert.equal((await runImpl(verdict, hero, { pr: "nope", head: SHA("a") })).json.code, "invalid");
	} finally {
		dropHero(hero);
	}
});
