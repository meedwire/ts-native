// How long the programs of the renderer take on Direct3D 12, with the stages of the library or (argument `compile`) from the source. With a file as
// the second argument, what the driver compiled is kept there. Windows only:
// run by `scripts/windows/kept-programs-prove.ts`.
import "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { createD3d12DeviceSync } from "@meedwire/native-webgpu/d3d12/device";
import { d3NowMicros } from "@meedwire/native-webgpu/d3d12/d3d";
import { keepPipelinesIn } from "@meedwire/native-webgpu/d3d12/pipeline-library";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { toolArgument } from "@meedwire/native-webgpu/tools/platform-init";
import { FILTER_STAGES } from "../src/generated/filter-dxbc.ts";
import { QUAD_STAGES } from "../src/generated/quad-dxbc.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

if (toolArgument(0) !== "compile") {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
}
if (toolArgument(1) !== "") keepPipelinesIn(toolArgument(1));
const device = createD3d12DeviceSync();
if (device === null) console.log("NO_DEVICE");
else {
  const start = d3NowMicros(), renderer = new QuadRenderer(device, "bgra8unorm"), made = d3NowMicros();
  let worst = 0, before = made;
  while (true) {
    const more = renderer.warm(), now = d3NowMicros();
    if (now - before > worst) worst = now - before;
    before = now;
    if (!more) break;
  }
  console.log("PROGRAMS " + renderer.pipelines.length + " COMPILED " + device.bytecodes.length + " READY " + device.readyBytecodes.length + " KEPT " + device.pipelines.found);
  const save = d3NowMicros();
  device.pipelines.save();
  console.log("TIME renderer " + Math.round(made - start) + " programs " + Math.round(before - made) + " worst " + Math.round(worst) + " save " + Math.round(d3NowMicros() - save) + " us");
}
