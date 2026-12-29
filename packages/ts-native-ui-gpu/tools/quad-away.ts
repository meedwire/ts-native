import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { drawAwayScenes } from "./away-scenes.tsx";

try {
  if (!drawAwayScenes()) console.log("NO_ADAPTER");
} catch (e) {
  console.log("QUAD_AWAY_ERROR " + (e instanceof Error ? e.message : "?"));
  toolFail();
}
