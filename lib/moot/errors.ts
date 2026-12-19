import type { Ctx } from "nosedive-core";

/** A failure moot reports as JSON, with a stable `code` for programs. */
export class MootError extends Error {
	readonly code: string;
	constructor(message: string, code: string) {
		super(message);
		this.code = code;
	}
}

/** A failure already printed as JSON: nosedive only turns it into exit code 1. */
export class MootFailed extends Error {}

/** Runs one action and prints its answer as one line of JSON; a failure prints `{"ok":false,"error","code"}`, then throws. */
export async function cli(run: () => Promise<Record<string, unknown>> | Record<string, unknown>, ctx: Ctx): Promise<void> {
	try {
		ctx.out(JSON.stringify({ ok: true, ...(await run()) }));
	} catch (error) {
		const e = error as Partial<MootError> & Error;
		const failed = { ok: false, error: e?.message ?? String(error), code: typeof e?.code === "string" ? e.code : "failed" };
		ctx.out(JSON.stringify(failed));
		throw new MootFailed(failed.error);
	}
}
