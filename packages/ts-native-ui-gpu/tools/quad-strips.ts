import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { drawStrips } from "./strips-scene.tsx";

try {
  if (!drawStrips()) console.log("NO_ADAPTER");
} catch (e) {
  console.log("QUAD_STRIPS_ERROR " + (e instanceof Error ? e.message : "?"));
  toolFail();
}
