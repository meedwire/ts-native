// An app that asks a server, without the package. It is only compiled.
import { console } from "native:console";

const read = async (signal: AbortSignal): Promise<string> => (await fetch("http://localhost/", { signal })).text();
read(new AbortController().signal).then((text) => console.log(text));
