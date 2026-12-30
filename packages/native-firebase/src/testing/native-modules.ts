// O que o pacote importa do compilador, no Bun, é o da linguagem. Cada teste importa este arquivo antes, e o código do pacote com `await import`.
import { createHash, randomBytes } from "node:crypto";
import { plugin } from "bun";

const modules: Record<string, Record<string, unknown>> = {
  string: {}, console: { console }, crypto: { createHash, randomBytes }, date: { Date }, json: { JSON }, map: { Map }, set: { Set }, timers: { setTimeout, clearTimeout },
};
plugin({
  name: "native modules of native-firebase",
  setup(build) {
    for (const [name, exports] of Object.entries(modules)) build.module(`native:${name}`, () => ({ exports, loader: "object" }));
  },
});
