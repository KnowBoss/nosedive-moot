import type { ActionCall } from "nosedive-core";
import { i83957ce05d525bc88f4381e27317a102 } from "./i83957ce05d525bc88f4381e27317a102.ts";

export async function i01a1ff87d82e7941a0f59d9e10d2dc5e(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "u83957ce05d525bc88f4381e27317a102": // moot [<argv>...]
			return i83957ce05d525bc88f4381e27317a102(call.args, call.ctx);
		default:
			throw new Error(`moot has no impl for ${call.usage}`);
	}
}
