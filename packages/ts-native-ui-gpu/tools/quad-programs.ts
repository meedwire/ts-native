// A renderer makes a program when a frame draws with it, and the others when nothing moves. macOS only: run by `quad-programs.test.ts`.
import { console } from "native:console";
import { createMetalDeviceSync } from "@meedwire/native-webgpu/metal/device";
import { QuadRenderer } from "../src/quad-renderer.ts";

const device = createMetalDeviceSync();
if (device === null) console.log("NO_DEVICE");
else {
  const renderer = new QuadRenderer(device, "bgra8unorm", (_face: number) => ({ address: 0, width: 0, height: 0 }));
  const made = (): number => {
    let count = 0;
    for (const pipeline of renderer.pipelines) if (pipeline !== null) count += 1;
    return count;
  };
  console.log("START " + made() + " OF " + renderer.pipelines.length);
  let turns = 1;
  while (renderer.warm()) {
    if (made() !== turns) console.log("MORE THAN ONE");
    turns += 1;
  }
  console.log("AFTER " + made() + " IN " + turns);
  console.log("AGAIN " + renderer.warm());
}
