import type { ActionCall } from "nosedive-core";
import { id2264174748358a49420b3e6d509a2f4 } from "./id2264174748358a49420b3e6d509a2f4.ts";

export async function i01a28b4d201672a1b217bac1e8231434(call: ActionCall): Promise<void> {
	switch (call.usage) {
		case "ud2264174748358a49420b3e6d509a2f4": // verdict <pr> --head <sha>
			return id2264174748358a49420b3e6d509a2f4(call.args, call.ctx);
		default:
			throw new Error(`verdict has no impl for ${call.usage}`);
	}
}
