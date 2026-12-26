import { performance } from "native:performance";

const start = performance.now();
const end = performance.now();
const delta = end - start;
const stable = delta >= 0 ? 1 : 0;
const __ntsc_runtime_minimal_performance_now = stable;
