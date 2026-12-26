import { JSON } from "native:json";
import { console } from "native:console";

// Empty, inline capacity and grown key arrays exercise the allocator seam.
console.log(JSON.stringify({ omitted: undefined }));
console.log(JSON.stringify({ ok: true, value: 42 }));
console.log(JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 }));
