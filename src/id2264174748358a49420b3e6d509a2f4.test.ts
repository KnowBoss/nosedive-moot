import assert from "node:assert/strict";
import { test } from "node:test";
import { runImpl, SHA, withHome } from "../lib/moot/test-home.ts";
import { iab65ceb6a78851b99fd11b66da4a4b5f as round } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";
import { id2264174748358a49420b3e6d509a2f4 as verdict } from "./id2264174748358a49420b3e6d509a2f4.ts";

const PR = "example/widgets#12";
const codes = (json: Record<string, any>) => json.gaps.map((g: { code: string }) => g.code);

test("verdict <pr> --head <sha> prints the rounds and gaps, ok even when not ready; a bad PR or head fails as JSON", () =>
	withHome(async (home) => {
		const none = await runImpl(verdict, home, { pr: PR, head: SHA("a") });
		assert.equal(none.failed, false);
		assert.equal(none.json.ok, true);
		assert.equal(none.json.ready, false);
		assert.deepEqual(codes(none.json), ["no-rounds"]);

		await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: PR, head: SHA("a"), findings: [{ sage: "risk", severity: "blocker", finding: "Leaks the token" }, { sage: "cost", severity: "nit", finding: "Typo" }] }));
		const blocked = await runImpl(verdict, home, { pr: PR, head: SHA("a") });
		assert.equal(blocked.json.ready, false);
		assert.equal(blocked.json.clean, false);
		assert.deepEqual(codes(blocked.json), ["blockers", "unsettled"]);
		assert.deepEqual(Object.keys(blocked.json.gaps[1]).sort(), ["code", "finding", "fix", "message", "round"]);

		await runImpl(round, home, { source: "-" }, JSON.stringify({ pr: PR, head: SHA("b"), findings: [] }));
		const run = await runImpl(verdict, home, { pr: `https://github.com/${PR.replace("#", "/pull/")}`, head: SHA("b").toUpperCase() });
		assert.deepEqual(codes(run.json), ["unsettled", "unsettled"], "round 1's blocker and nit still need outcomes");
		const at = run.json.rounds[1].at;
		assert.deepEqual(run.json.rounds[1], { round: 2, head: SHA("b"), at, blockers: 0, findings: [] });
		assert.deepEqual(
			{ ...run.json, rounds: undefined, gaps: undefined },
			{ ok: true, pr: PR, head: SHA("b"), rounds: undefined, latest: 2, clean: true, onHead: true, ready: false, gaps: undefined },
		);
		const pushed = await runImpl(verdict, home, { pr: PR, head: SHA("c") });
		assert.equal(pushed.json.onHead, false);
		assert.equal(pushed.json.gaps[0].code, "stale-head");

		const badHead = await runImpl(verdict, home, { pr: PR, head: "abcdef1" });
		assert.equal(badHead.failed, true);
		assert.equal(badHead.json.code, "invalid");
		assert.match(badHead.json.error, /--head/);
		assert.equal((await runImpl(verdict, home, { pr: "nope", head: SHA("a") })).json.code, "invalid");
	}));
