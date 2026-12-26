import { JSON } from "native:json";

const out = JSON.parse<{ id: number }>(
  "{\"id\":1}",
  (key, value) => value,
);
const __ntsc_native_json_negative_reviver_typed = out;
