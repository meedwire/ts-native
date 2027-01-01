import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { takeScene } from "./capture-scene.tsx";

takeScene().catch((e: unknown) => {
  console.log("CAPTURE_ERROR " + (e instanceof Error ? e.message : "?"));
  toolFail();
});
