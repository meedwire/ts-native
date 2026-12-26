import { abi, foreign, type i32, type usize } from "native:ffi";

const gcCollect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const gcTelemetry = foreign.lib("c").fn<(selector: usize) => usize>("ntsc_gc_telemetry");

type ProbeBox = { value: number; child: { value: number } };

let probeResult = 0;
const survivors: ProbeBox[] = [];
let expected = 0;
let i = 0;
while (i < 6000) {
  const box: ProbeBox = { value: i, child: { value: i + 1 } };
  const garbage = { value: i * 3, child: { value: i * 7 } };
  if (garbage.value < 0) survivors.push(garbage);
  if (i % 500 === 0) {
    survivors.push(box);
    expected += i + (i + 1);
  }
  i += 1;
}

const collected = gcCollect();
let actual = 0;
let survivorIndex = 0;
while (survivorIndex < survivors.length) {
  actual += survivors[survivorIndex].value + survivors[survivorIndex].child.value;
  survivorIndex += 1;
}

const markUs = gcTelemetry(1);
const rootWords = gcTelemetry(5);
const markedAllocations = gcTelemetry(7);
const sweptHeaders = gcTelemetry(9);
const deadHeaders = gcTelemetry(10);
if (collected > 0) probeResult += 1;
if (actual === expected) probeResult += 2;
if (markUs > 0) probeResult += 4;
if (rootWords > 0) probeResult += 8;
if (markedAllocations > 0) probeResult += 16;
if (sweptHeaders > 0) probeResult += 32;
if (deadHeaders > 0) probeResult += 64;

@abi("value", "raw-return")
function ntsc_gc_shared_telemetry_probe_result(): i32 {
  return probeResult;
}
