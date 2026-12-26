import "native:string";

const text = "bananas";
const len = text.length;
const part = text.slice(1, 4);
const idx = text.indexOf("na");
const match = text.startsWith("ba");
const done = len + part.length + idx + (match ? 1 : 0);
