// Blob and File imported from native:buffer, one of them under another name: the same classes as the globals, stream included.
import { Blob, File as Archive } from "native:buffer";
import { console } from "native:console";

const part = new Blob(["olá ", new Uint8Array([33])], { type: "Text/Plain" });
const file = new Archive([part, "fim"], "a.txt", { type: "text/plain", lastModified: 5 });
console.log(part.size, part.type, await part.text(), await part.slice(0, 3).text());
console.log(file.name, file.size, file.lastModified, file instanceof Blob, file instanceof File, part instanceof File, new File([], "b") instanceof Archive);
let size = 0;
for await (const chunk of file.stream()) size += chunk.length;
console.log(size, (await file.arrayBuffer()).byteLength);
