// The pipelines that a run of the program compiled are there for the next one. Android only: run by `webgpu-vulkan.test.ts`.
//
// Output lines (parsed by the test):
//   FOUND <bytes the file had>
//   KEPT <bytes the file has now>
import { console } from "native:console";
import "native:string";
import { createVulkanDeviceSync } from "../src/vulkan/device.ts";
import { keepPipelinesIn } from "../src/vulkan/pipeline-cache.ts";

const SHADER =
  "@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i) - 1.0, f32(i & 1u), 0.0, 1.0); }\n" +
  "@fragment fn fs() -> @location(0) vec4f { return vec4f(1.0, 0.5, 0.0, 1.0); }\n";

keepPipelinesIn("/data/local/tmp/ntwg-pipelines.bin");
const device = createVulkanDeviceSync();
if (device === null) console.log("NO_DEVICE");
else {
  console.log("FOUND " + device.pipelines.saved);
  const module = device.createShaderModule({ code: SHADER });
  device.createRenderPipeline({ layout: "auto", vertex: { module, entryPoint: "vs" }, fragment: { module, entryPoint: "fs", targets: [{ format: "rgba8unorm" }] } });
  device.pipelines.save();
  console.log("KEPT " + device.pipelines.saved);
}
