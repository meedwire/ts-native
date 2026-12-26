// Prova da swapchain DXGI (flip model) sobre um HWND real: abre uma janela, desenha um triangulo colorido por quadro e
// apresenta; redimensiona no meio e apresenta de novo. Precisa de desktop interativo (tarefa agendada).
//   WINDOW_OK <largura> <altura> dpi=<n>      janela criada
//   FRAME <n> <ms>                            tempo de cada quadro (QPC)
//   RESIZED <largura> <altura>                ResizeBuffers aceito
//   PRESENT_DONE
import "./platform-init.ts";
import { console } from "native:console";
import "native:string";
import { win32CreateWindow, win32ClientHeight, win32ClientWidth, win32EnablePerMonitorDpi, win32PumpMessages, win32WindowDpi } from "@meedwire/native-win32/window";
import { GPUTextureUsage } from "../src/index.ts";
import { createD3d12DeviceSync } from "../src/d3d12/device.ts";
import { toolNowMicros } from "./tool-clock.ts";

const SHADER =
  "struct VsOut { @builtin(position) position: vec4f, @location(0) color: vec4f };\n" +
  "@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {\n" +
  "  var p = array<vec2f, 3>(vec2f(-0.8, -0.8), vec2f(0.8, -0.8), vec2f(0.0, 0.8));\n" +
  "  var c = array<vec4f, 3>(vec4f(1.0, 0.0, 0.0, 1.0), vec4f(0.0, 1.0, 0.0, 1.0), vec4f(0.0, 0.0, 1.0, 1.0));\n" +
  "  var o: VsOut;\n" +
  "  o.position = vec4f(p[i], 0.0, 1.0);\n" +
  "  o.color = c[i];\n" +
  "  return o;\n" +
  "}\n" +
  "@fragment fn fs(in: VsOut) -> @location(0) vec4f { return in.color; }\n";

function run(): void {
  win32EnablePerMonitorDpi();
  const hwnd = win32CreateWindow("Static", "NtscPresent", 100, 100, 640, 480);
  if (hwnd === 0) {
    console.log("NO_WINDOW");
    return;
  }
  win32PumpMessages();
  console.log("WINDOW_OK " + win32ClientWidth(hwnd) + " " + win32ClientHeight(hwnd) + " dpi=" + win32WindowDpi(hwnd));
  const device = createD3d12DeviceSync();
  if (device === null) {
    console.log("NO_DEVICE");
    return;
  }
  const surface = device.createSurface(hwnd);
  const module = device.createShaderModule({ code: SHADER });
  const pipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format: "bgra8unorm" }] },
  });
  let width = win32ClientWidth(hwnd);
  let height = win32ClientHeight(hwnd);
  for (let frame = 0; frame < 360; frame++) {
    if (frame === 60) {
      width = win32ClientWidth(hwnd);
      height = win32ClientHeight(hwnd);
      surface.configure("bgra8unorm", width - 100, height - 60, GPUTextureUsage.RENDER_ATTACHMENT);
      console.log("RESIZED " + (width - 100) + " " + (height - 60));
    } else if (frame === 0) {
      surface.configure("bgra8unorm", width, height, GPUTextureUsage.RENDER_ATTACHMENT);
    }
    const started = toolNowMicros();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: surface.getCurrentTexture().createView(), clearValue: { r: 0.1, g: 0.2, b: 0.4, a: 1 }, loadOp: "clear", storeOp: "store" }],
    });
    pass.setPipeline(pipeline);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    win32PumpMessages();
    if (frame % 60 === 0) console.log("FRAME " + frame + " " + Math.round((toolNowMicros() - started) / 100) / 10);
  }
  device.queue.completePending();
  console.log("PRESENT_DONE");
}
run();
