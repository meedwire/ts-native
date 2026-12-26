import { console } from "native:console";

async function load(): Promise<number> { return 7; }

// Each of these was dropped in silence.
await load();
const value = await load();
if (value > 0) { await load(); }
async function main(): Promise<void> { console.log(await load()); }
void main();
