// Many programs of the renderer draw with the same vertex stage: the device makes each stage once. Android only: run by `quad-programs.test.ts`.
import { console } from "native:console";
import { createVulkanDeviceSync } from "@meedwire/native-webgpu/vulkan/device";
import { addReadyShader } from "@meedwire/native-webgpu/vulkan/ready-shader";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { QUAD_WGSL } from "../src/quad-shader.ts";

addReadyShader(QUAD_WGSL, QUAD_STAGES);
const device = createVulkanDeviceSync();
if (device === null) console.log("NO_DEVICE");
else {
  const renderer = new QuadRenderer(device, "rgba8unorm", (_face: number) => ({ address: 0, width: 0, height: 0 }));
  console.log("START " + device.readyStages.length);
  while (renderer.warm()) {}
  console.log("PROGRAMS " + renderer.pipelines.length + " STAGES " + device.readyStages.length + " OF " + QUAD_STAGES.length);
}
