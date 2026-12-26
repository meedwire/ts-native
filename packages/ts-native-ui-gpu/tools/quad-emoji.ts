import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { drawEmojiScenes } from "./emoji-scenes.tsx";

try {
  if (!drawEmojiScenes()) console.log("NO_ADAPTER");
} catch (e) {
  console.log("QUAD_EMOJI_ERROR " + (e instanceof Error ? e.message : "?"));
  toolFail();
}
