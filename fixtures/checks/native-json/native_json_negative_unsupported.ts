import { JSON } from "native:json";
import { Map } from "native:map";

const bad = new Map<number, number>();
bad.set(1, 2);
const out = JSON.stringify(bad, null, 2);
const __ntsc_native_json_negative_unsupported = out;
