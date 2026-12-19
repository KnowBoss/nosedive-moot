import { createHash, randomBytes } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { MootError } from "./errors.ts";

// A PR's moot rounds. Round 1 fixes its blockers, should-fixes and nits alike; only a finding whose fix would widen the
// PR's scope is followed up instead, saying why. From round 2 on, each round is a full re-moot (every sage, the whole PR
// diff), but only blockers are fixed in the PR; new should-fixes and nits are followed up. Rounds repeat until one has
// no blockers, and the PR is ready only once a blocker-free round ran on its current head and every finding is settled.

export const SEVERITIES = ["blocker", "should-fix", "nit"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const OUTCOMES = ["fixed", "follow-up"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Finding = { n: number; sage: string; severity: Severity; finding: string; outcome?: Outcome; issue?: string; why?: string };
export type Round = { round: number; head: string; moot?: string; at: string; findings: Finding[] };
export type PrRecord = { pr: string; rounds: Round[] };

/** What a finding came to: fixed in round 1, fixed as a blocker in a later round, followed up, or still open. */
export type Status = "fixed-in-round-1" | "fixed-as-blocker" | "followed-up" | "open";
export type Gap = { code: "no-rounds" | "blockers" | "stale-head" | "unmooted-fixes" | "unsettled" | "no-link" | "bad-outcome"; message: string; fix: string; round?: number; finding?: number };

const invalid = (message: string) => new MootError(`moot: ${message}`, "invalid");

/**
 * One Azure DevOps path segment in a single spelling: percent-decoded, lowercased (Azure DevOps names are
 * case-insensitive, so `Repo` and `%52epo` are one repo), then percent-encoded again, so the PR id moot returns is a
 * link it takes back unchanged (`100%25` stays `100%25`). A segment that decodes to a separator is refused.
 */
function segment(raw: string): string {
	let text: string;
	try {
		text = decodeURIComponent(raw);
	} catch {
		throw invalid("not a PR moot knows: a path segment of the link is badly encoded");
	}
	if (text === "" || /[/?#\\]/.test(text)) throw invalid("not a PR moot knows: a path segment of the link decodes to a separator");
	return encodeURIComponent(text.toLowerCase());
}

/**
 * The PR's one spelling: `<owner>/<repo>#<n>` for GitHub (its link becomes that), or
 * `https://dev.azure.com/<org>/<project>/_git/<repo>/pullrequest/<n>` for Azure DevOps (its `visualstudio.com` link too).
 * Every other link is refused, so two PRs never share one record.
 */
export function normalizePr(pr: unknown): string {
	if (typeof pr !== "string" || pr.trim() === "") throw invalid("give the PR as <owner>/<repo>#<n> or its GitHub or Azure DevOps link");
	const text = pr.trim();
	const short = /^([\w.-]+)\/([\w.-]+)#(0*[1-9]\d*)$/.exec(text);
	if (short) return `${short[1]}/${short[2]}#${Number(short[3])}`.toLowerCase();
	let url: URL | undefined;
	try {
		url = new URL(text);
	} catch {}
	// Never echo a link that carries credentials: the error goes to logs and agents.
	if (url && (url.username || url.password)) throw invalid("the PR link carries credentials; give it without them (or as <owner>/<repo>#<n>)");
	if (url && url.protocol === "https:") {
		const host = url.hostname.toLowerCase();
		const path = url.pathname.replace(/\/+$/, "");
		let m: RegExpExecArray | null;
		if (host === "github.com" && (m = /^\/([\w.-]+)\/([\w.-]+)\/pull\/(0*[1-9]\d*)$/.exec(path))) return `${m[1]}/${m[2]}#${Number(m[3])}`.toLowerCase();
		if (host === "dev.azure.com" && (m = /^\/([^/]+)\/([^/]+)\/_git\/([^/]+)\/pullrequest\/(0*[1-9]\d*)$/.exec(path)))
			return `https://dev.azure.com/${segment(m[1]!)}/${segment(m[2]!)}/_git/${segment(m[3]!)}/pullrequest/${Number(m[4])}`;
		const vs = /^([^.]+)\.visualstudio\.com$/.exec(host);
		if (vs && (m = /^(?:\/defaultcollection)?\/([^/]+)\/_git\/([^/]+)\/pullrequest\/(0*[1-9]\d*)$/i.exec(path)))
			return `https://dev.azure.com/${segment(vs[1]!)}/${segment(m[1]!)}/_git/${segment(m[2]!)}/pullrequest/${Number(m[3])}`;
	}
	// The refused text isn't echoed: a link may carry a token in its query.
	throw invalid("not a PR moot knows: give <owner>/<repo>#<n>, or a GitHub or Azure DevOps PR link");
}

/** A commit: its full 40-digit sha, lowercased. A short sha could name another commit, so it is refused. */
export function normalizeHead(head: unknown, what = "head"): string {
	if (typeof head !== "string" || !/^[0-9a-f]{40}$/i.test(head.trim())) throw invalid(`${what} must be a full commit sha (40 hex digits), not ${JSON.stringify(head ?? null)}`);
	return head.trim().toLowerCase();
}

/** Where records live: `~/.nosedive/moots/rounds/`, outside every checkout, so no repo's content can supply one. */
export const roundsDir = () => join(homedir(), ".nosedive", "moots", "rounds");

/** The record's file: one per PR, named for a hash of the PR. */
export const roundsFile = (pr: string) => join(roundsDir(), `${createHash("sha256").update(pr).digest("hex").slice(0, 16)}.json`);

const isSymlink = (p: string) => {
	try {
		return lstatSync(p).isSymbolicLink();
	} catch {
		return false;
	}
};

function refuseLinks(file: string): void {
	for (const p of [join(homedir(), ".nosedive"), join(homedir(), ".nosedive", "moots"), roundsDir(), file])
		if (isSymlink(p)) throw new MootError(`moot: ${p} is a symlink; moot reads and writes its records only through real files`, "refused");
}

const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";

/**
 * What is wrong with a stored record's rounds, or null: each round numbered in order with a full head, each finding
 * numbered in order with a sage, a known severity, a finding, and a known outcome if any. Outcomes the rules forbid are
 * the verdict's to report (bad-outcome); a shape it can't read is refused, so a misspelled severity can't read as clean.
 */
function shapeError(rounds: unknown[]): string | null {
	for (const [i, r] of rounds.entries()) {
		const at = `round ${i + 1}`;
		if (!r || typeof r !== "object") return `${at} is not a mapping`;
		const round = r as Record<string, unknown>;
		if (round.round !== i + 1) return `${at} is numbered ${JSON.stringify(round.round ?? null)}`;
		if (typeof round.head !== "string" || !/^[0-9a-f]{40}$/.test(round.head)) return `${at} has no full head sha`;
		if (typeof round.at !== "string") return `${at} has no time`;
		if (round.moot !== undefined && !isText(round.moot)) return `${at} has a bad moot id`;
		if (!Array.isArray(round.findings)) return `${at} has no findings list`;
		for (const [j, f] of round.findings.entries()) {
			const where = `${at} finding ${j + 1}`;
			if (!f || typeof f !== "object") return `${where} is not a mapping`;
			const finding = f as Record<string, unknown>;
			if (finding.n !== j + 1) return `${where} is numbered ${JSON.stringify(finding.n ?? null)}`;
			if (!isText(finding.sage) || !isText(finding.finding)) return `${where} has no sage or finding`;
			if (!SEVERITIES.includes(finding.severity as Severity)) return `${where} has an unknown severity ${JSON.stringify(finding.severity ?? null)}`;
			if (finding.outcome !== undefined && !OUTCOMES.includes(finding.outcome as Outcome)) return `${where} has an unknown outcome ${JSON.stringify(finding.outcome)}`;
			if ((finding.issue !== undefined && !isText(finding.issue)) || (finding.why !== undefined && !isText(finding.why))) return `${where} has a bad issue or why`;
		}
	}
	return null;
}

/** The PR's record: empty only when its file doesn't exist; any other read or parse failure names the file. */
export function readRecord(pr: string): PrRecord {
	const file = roundsFile(pr);
	refuseLinks(file);
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "ENOENT") return { pr, rounds: [] };
		throw new MootError(`moot: can't read ${file}: ${(e as Error).message}. Fix or move it; moot won't start ${pr}'s rounds over.`, "unreadable");
	}
	let rec: PrRecord;
	try {
		rec = JSON.parse(text) as PrRecord;
	} catch (e) {
		throw new MootError(`moot: ${file} is not valid JSON (${(e as Error).message}). Fix or move it; moot won't start ${pr}'s rounds over.`, "corrupt");
	}
	if (!rec || typeof rec !== "object" || !Array.isArray(rec.rounds)) throw new MootError(`moot: ${file} is not a moot rounds record. Fix or move it.`, "corrupt");
	const bad = shapeError(rec.rounds);
	if (bad) throw new MootError(`moot: ${file} is not a valid moot rounds record: ${bad}. Fix or move it.`, "corrupt");
	if (rec.pr !== pr) throw new MootError(`moot: ${file} holds ${String(rec.pr)}, not ${pr}`, "corrupt");
	return rec;
}

/**
 * Replaces the record through a temp file: every byte written (a short write is retried, never renamed in) and synced
 * to disk before the rename, and the temp file removed on any failure, so the last good record survives.
 */
type Write = (fd: number, data: Buffer, offset: number, length: number) => number;

function writeRecord(rec: PrRecord, write: Write = (fd, data, offset, length) => writeSync(fd, data, offset, length)): void {
	const file = roundsFile(rec.pr);
	const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
	const data = Buffer.from(`${JSON.stringify(rec, null, "\t")}\n`);
	const fd = openSync(tmp, "wx", 0o600);
	let renamed = false;
	try {
		try {
			for (let at = 0; at < data.length; ) {
				const n = write(fd, data, at, data.length - at);
				if (n <= 0) throw new MootError(`moot: writing ${file} made no progress; the last good record is kept`, "failed");
				at += n;
			}
			fsyncSync(fd);
		} finally {
			closeSync(fd);
		}
		renameSync(tmp, file);
		renamed = true;
	} finally {
		if (!renamed) rmSync(tmp, { force: true });
	}
}

/** For tests: `writeRecord` with a stand-in for `writeSync`. */
export const writeRecordWith = (rec: PrRecord, write: Write) => writeRecord(rec, write);

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The lock file that serializes writes to a PR's record. */
export const lockFile = (pr: string) => `${roundsFile(pr)}.lock`;

/** Runs `change` on the PR's record under its lock, so no two writers lose each other's rounds, and writes the result. */
function update<T>(pr: string, change: (rec: PrRecord) => T, waitMs = 5000): T {
	mkdirSync(roundsDir(), { recursive: true, mode: 0o700 });
	const file = roundsFile(pr);
	refuseLinks(file);
	const lock = lockFile(pr);
	const until = Date.now() + waitMs;
	let fd: number;
	for (;;) {
		try {
			fd = openSync(lock, "wx", 0o600);
			break;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
			if (Date.now() >= until) throw new MootError(`moot: ${pr}'s record is locked by ${lock}. Another moot command is writing it; if none runs, remove the lock and retry.`, "busy");
			sleep(50);
		}
	}
	try {
		const rec = readRecord(pr);
		const out = change(rec);
		writeRecord(rec);
		return out;
	} finally {
		closeSync(fd);
		unlinkSync(lock);
	}
}

function only(where: string, value: Record<string, unknown>, keys: string[]): void {
	const extra = Object.keys(value).filter((k) => !keys.includes(k));
	if (extra.length) throw invalid(`${where} has unknown field${extra.length > 1 ? "s" : ""} ${extra.join(", ")} (it takes ${keys.join(", ")})`);
}

function line(value: unknown, what: string): string {
	if (typeof value !== "string" || value.trim() === "") throw invalid(`${what} must be a non-empty string`);
	if (/[\r\n]/.test(value.trim())) throw invalid(`${what} must be one line`);
	return value.trim();
}

const ISSUE_FORMS = "<owner>/<repo>#<n>, a GitHub issue link (/issues/<n>), or an Azure DevOps work item link";

/**
 * A follow-up's issue, as one of the forms that name an issue by its id and can carry no token: `<owner>/<repo>#<n>`,
 * `https://github.com/<owner>/<repo>/issues/<n>`, or `https://dev.azure.com/<org>/<project>/_workitems/edit/<n>`. A PR
 * link is no issue, and the PR under review (`pr`) is never its own follow-up. Anything else is refused, never trimmed
 * to fit, and the refused text is not echoed.
 */
function issueLink(value: unknown, what: string, pr: string): string {
	const text = typeof value === "string" ? value.trim() : "";
	const self = (owner: string, repo: string, n: string) => {
		if (`${owner}/${repo}#${Number(n)}`.toLowerCase() === pr) throw invalid(`${what}: the follow-up issue is the PR under review itself; file an issue for it`);
	};
	let m = /^([\w.-]+)\/([\w.-]+)#(0*[1-9]\d*)$/.exec(text);
	if (m) {
		self(m[1]!, m[2]!, m[3]!);
		return text;
	}
	let url: URL | undefined;
	try {
		url = new URL(text);
	} catch {}
	if (url && (url.username || url.password)) throw invalid(`${what}: the issue link carries credentials; give it without them, as ${ISSUE_FORMS}`);
	if (url && url.protocol === "https:" && !url.port && !url.search && !url.hash) {
		const host = url.hostname.toLowerCase();
		const path = url.pathname.replace(/\/+$/, "");
		if (host === "github.com" && (m = /^\/([\w.-]+)\/([\w.-]+)\/issues\/(0*[1-9]\d*)$/.exec(path))) {
			self(m[1]!, m[2]!, m[3]!); // GitHub numbers issues and PRs alike: /issues/<the PR's n> is the PR
			return `https://github.com${path}`;
		}
		if (host === "dev.azure.com" && /^\/[^/]+\/[^/]+\/_workitems\/edit\/0*[1-9]\d*$/.test(path)) return `https://dev.azure.com${path}`;
	}
	throw invalid(`${what} needs the follow-up issue as ${ISSUE_FORMS}`);
}

/** Whether a stored issue is one of the forms `issueLink` takes, so a record edited by hand can't count a page as a follow-up. */
function isIssueRef(issue: string | undefined, pr: string): boolean {
	try {
		return issue !== undefined && issueLink(issue, "issue", pr) === issue;
	} catch {
		return false;
	}
}

/**
 * Checks an outcome against the rules: a follow-up carries its issue's link, and in round 1 a one-line `why` (its fix
 * would widen the PR's scope); a blocker is fixed in the PR, never followed up; from round 2 on, a should-fix or nit is
 * followed up, never fixed in the PR.
 */
function outcomeOf(raw: Record<string, unknown>, severity: Severity, round: number, what: string, required: boolean, pr: string): Pick<Finding, "outcome" | "issue" | "why"> {
	if (raw.outcome === undefined || raw.outcome === null) {
		if (required) throw invalid(`${what}: give an outcome, ${OUTCOMES.join(" or ")}`);
		if (raw.issue !== undefined || raw.why !== undefined) throw invalid(`${what}: an issue or why goes with outcome follow-up`);
		return {};
	}
	if (!OUTCOMES.includes(raw.outcome as Outcome)) throw invalid(`${what}: outcome must be ${OUTCOMES.join(" or ")}, not ${JSON.stringify(raw.outcome)}`);
	const outcome = raw.outcome as Outcome;
	if (outcome === "fixed") {
		if (raw.issue !== undefined || raw.why !== undefined) throw invalid(`${what}: an issue or why goes with outcome follow-up, not fixed`);
		if (round > 1 && severity !== "blocker") throw invalid(`${what}: from round 2 on only blockers are fixed in the PR; follow this ${severity} up (outcome follow-up, with its issue)`);
		return { outcome };
	}
	if (severity === "blocker") throw invalid(`${what}: a blocker is fixed in the PR, never followed up (if it doesn't block, record it as a should-fix)`);
	const issue = issueLink(raw.issue, what, pr);
	if (round === 1 && raw.why === undefined) throw invalid(`${what}: round 1 fixes everything in scope; a round-1 follow-up needs a why (how its fix would widen the PR's scope)`);
	return { outcome, issue, ...(raw.why === undefined ? {} : { why: line(raw.why, `${what}: why`) }) };
}

export const blockersIn = (r: Round) => r.findings.filter((f) => f.severity === "blocker").length;

/** Records the PR's next round, from a `moot:round` source. */
export function recordRound(source: Record<string, unknown>, now = new Date()): { record: PrRecord; round: Round } {
	only("the source", source, ["pr", "head", "round", "moot", "findings"]);
	const pr = normalizePr(source.pr);
	const head = normalizeHead(source.head);
	if (!Array.isArray(source.findings)) throw invalid("findings must be a list (empty for a round with none)");
	const rawFindings = source.findings;
	const moot = source.moot === undefined ? undefined : line(source.moot, "moot");
	return update(pr, (rec) => {
		const next = rec.rounds.length + 1;
		if (source.round !== undefined && source.round !== next) throw invalid(`${pr} has ${rec.rounds.length} round${rec.rounds.length === 1 ? "" : "s"}: the next is ${next}, not ${JSON.stringify(source.round)}`);
		const prev = rec.rounds.at(-1);
		if (prev && prev.head === head && blockersIn(prev)) throw invalid(`round ${prev.round} had blockers on ${prev.head}: fix them, push, and re-moot the new head, not ${head} again`);
		const findings = rawFindings.map((raw, i): Finding => {
			const what = `finding ${i + 1}`;
			if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${what} must be a mapping`);
			const f = raw as Record<string, unknown>;
			only(what, f, ["sage", "severity", "finding", "outcome", "issue", "why"]);
			if (!SEVERITIES.includes(f.severity as Severity)) throw invalid(`${what}: severity must be ${SEVERITIES.join(", ")}, not ${JSON.stringify(f.severity ?? null)}`);
			const severity = f.severity as Severity;
			return { n: i + 1, sage: line(f.sage, `${what}: sage`), severity, finding: line(f.finding, `${what}: finding`), ...outcomeOf(f, severity, next, what, false, pr) };
		});
		const round: Round = { round: next, head, ...(moot === undefined ? {} : { moot }), at: now.toISOString(), findings };
		rec.rounds.push(round);
		return { record: rec, round };
	});
}

/** Sets outcomes of findings in a recorded round, from a `moot:settle` source. Writes nothing unless every one passes. */
export function settle(source: Record<string, unknown>): { record: PrRecord; round: Round } {
	only("the source", source, ["pr", "round", "findings"]);
	const pr = normalizePr(source.pr);
	if (!Number.isInteger(source.round)) throw invalid("round must be a round number");
	if (!Array.isArray(source.findings) || !source.findings.length) throw invalid("findings must list at least one finding to settle");
	const raws = source.findings;
	if (!readRecord(pr).rounds.length) throw new MootError(`moot: no round is recorded for ${pr}: record one with moot:round`, "missing");
	return update(pr, (rec) => {
		const round = rec.rounds.find((r) => r.round === source.round);
		if (!round) throw new MootError(`moot: ${pr} has no round ${String(source.round)} (it has 1 to ${rec.rounds.length})`, "missing");
		const updates = raws.map((raw, i) => {
			const what = `settle ${i + 1}`;
			if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${what} must be a mapping`);
			const u = raw as Record<string, unknown>;
			only(what, u, ["n", "outcome", "issue", "why"]);
			const finding = round.findings.find((f) => f.n === u.n);
			if (!finding) throw new MootError(`moot: round ${round.round} of ${pr} has no finding ${JSON.stringify(u.n ?? null)} (it has ${round.findings.length})`, "missing");
			return { finding, outcome: outcomeOf(u, finding.severity, round.round, `round ${round.round} finding ${finding.n}`, true, pr) };
		});
		for (const { finding, outcome } of updates) {
			delete finding.issue;
			delete finding.why;
			Object.assign(finding, outcome);
		}
		return { record: rec, round };
	});
}

export function statusOf(f: Finding, round: number): Status {
	if (f.outcome === "follow-up") return "followed-up";
	if (f.outcome === "fixed") return round === 1 ? "fixed-in-round-1" : "fixed-as-blocker";
	return "open";
}

/** The PR's verdict on `head`: its rounds, whether the latest is clean and on `head`, and every gap to ready. */
export function verdict(rec: PrRecord, head: string) {
	const gaps: Gap[] = [];
	const record = "nosedive moot:round <source>";
	const settleCmd = "nosedive moot:settle <source>";
	const latest = rec.rounds.at(-1);
	if (!latest) gaps.push({ code: "no-rounds", message: `no moot round is recorded for ${rec.pr}`, fix: `moot the PR on ${head} (every sage, the whole PR diff), then record it: ${record}` });
	else if (blockersIn(latest)) {
		const n = blockersIn(latest);
		const open = latest.findings.filter((f) => f.severity === "blocker" && f.outcome !== "fixed").length;
		gaps.push({
			code: "blockers",
			round: latest.round,
			message: `round ${latest.round} (on ${latest.head}) has ${n} blocker${n === 1 ? "" : "s"}, ${open ? `${open} not yet marked fixed` : "all marked fixed"}`,
			fix: open
				? `fix each in the PR and mark it (outcome fixed): ${settleCmd}; push, then re-moot the new head (every sage, the whole PR diff) and record it: ${record}`
				: latest.head === head
					? `push the fixes, then re-moot the new head (every sage, the whole PR diff) and record it: ${record}`
					: `re-moot ${head} (every sage, the whole PR diff) and record it: ${record}`,
		});
	} else if (latest.head !== head) {
		gaps.push({ code: "stale-head", round: latest.round, message: `round ${latest.round} was clean on ${latest.head}, but the PR's head is ${head}`, fix: `re-moot ${head} (every sage, the whole PR diff) and record it: ${record}` });
	} else {
		// A finding raised on this head can't already be fixed in it: the fix is on a head no round has judged yet. Any
		// round on this head counts, so a later round recorded on the same head can't hide one.
		const raisedHere = rec.rounds.filter((r) => r.head === head && r.findings.some((f) => f.outcome === "fixed")).map((r) => r.round);
		if (raisedHere.length)
			gaps.push({ code: "unmooted-fixes", round: latest.round, message: `findings of round ${raisedHere.join(", ")} are marked fixed, but they were raised on ${head}, so no round has judged a head with those fixes`, fix: `push the fixes, then re-moot the new head (every sage, the whole PR diff) and record it: ${record}` });
	}
	for (const r of rec.rounds) {
		for (const f of r.findings) {
			const where = `round ${r.round} ${f.severity} ${f.n} (${f.sage})`;
			// The record is checked against the rules here too, not only when written: a record edited by hand can't read as ready.
			if (f.outcome === "fixed") {
				if (r.round > 1 && f.severity !== "blocker") gaps.push({ code: "bad-outcome", round: r.round, finding: f.n, message: `${where} is marked fixed, but from round 2 on only blockers are fixed in the PR: ${f.finding}`, fix: `follow it up instead (outcome follow-up, with its link): ${settleCmd}` });
				continue;
			}
			if (f.outcome === "follow-up") {
				if (f.severity === "blocker") gaps.push({ code: "bad-outcome", round: r.round, finding: f.n, message: `${where} is followed up, but a blocker is fixed in the PR: ${f.finding}`, fix: `fix it in the PR and mark it (outcome fixed): ${settleCmd}` });
				else if (!isIssueRef(f.issue, rec.pr) || (r.round === 1 && !f.why))
					gaps.push({ code: "no-link", round: r.round, finding: f.n, message: `${where} is followed up with no valid issue link${r.round === 1 ? " or no why" : ""}: ${f.finding}`, fix: `give its issue (outcome follow-up, with its link as ${ISSUE_FORMS}${r.round === 1 ? " and why: how its fix would widen the PR's scope" : ""}): ${settleCmd}` });
				continue;
			}
			if (r === latest && f.severity === "blocker") continue; // the blockers gap covers it
			const fix =
				f.severity === "blocker" ? `a blocker is fixed in the PR, never followed up: once it is fixed, mark it (outcome fixed): ${settleCmd}`
				: r.round === 1 ? `fix it in the PR (outcome fixed), or, only if its fix would widen the PR's scope, file an issue (outcome follow-up, with its link and why): ${settleCmd}`
				: `file a follow-up issue and record it (outcome follow-up, with its link); from round 2 on it isn't fixed in the PR: ${settleCmd}`;
			gaps.push({ code: "unsettled", round: r.round, finding: f.n, message: `round ${r.round} ${f.severity} ${f.n} (${f.sage}) has no outcome: ${f.finding}`, fix });
		}
	}
	const clean = !!latest && blockersIn(latest) === 0;
	const onHead = !!latest && latest.head === head;
	return {
		pr: rec.pr,
		head,
		rounds: rec.rounds.map((r) => ({ round: r.round, head: r.head, ...(r.moot ? { moot: r.moot } : {}), at: r.at, blockers: blockersIn(r), findings: r.findings.map((f) => ({ ...f, status: statusOf(f, r.round) })) })),
		latest: latest?.round ?? null,
		clean,
		onHead,
		ready: gaps.length === 0,
		gaps,
	};
}
