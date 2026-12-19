import type { ActionCall } from "nosedive-core";
import { iab65ceb6a78851b99fd11b66da4a4b5f } from "./iab65ceb6a78851b99fd11b66da4a4b5f.ts";

export async function i01a28b4d0f3c72bfba1d1c4d6702d813(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "uab65ceb6a78851b99fd11b66da4a4b5f": // round <source>
			return iab65ceb6a78851b99fd11b66da4a4b5f(call.args, call.ctx);
		default:
			throw new Error(`round has no impl for ${call.usage}`);
	}
}
