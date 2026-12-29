// The server and the devices together, compiled: what travels and what is kept is read back by the typed JSON reader, which Bun does not have.
import { console } from "native:console";
import { JSON } from "native:json";
import { everyCut, FIRST, listed, Machine, program, Store } from "../../../packages/native-updates/src/world.ts";
import { otherPublicKey, signKey, signPublicKey } from "../native-crypto/sign_keys.ts";

const keys = { publicKey: signPublicKey, privateKey: signKey };
const NEXT = program("program 1");

async function started(): Promise<Machine> {
  const store = new Store(keys);
  store.publish(NEXT);
  return new Machine("a", store);
}

async function main(): Promise<void> {
  const store = new Store(keys), good = new Machine("good", store), bad = new Machine("bad", store), waiting = new Machine("waiting", store);
  const first = store.publish(NEXT);
  console.log("update", (await good.update()).release, good.content() === listed(NEXT), good.came.join());
  good.confirm();
  good.updates.health({ opens: 1, crashes: 0, errors: 2, stalls: 0, openMs: 120.5, memory: 90 });
  await good.updates.check();
  await bad.update();
  console.log("crash", bad.crash(139).release, bad.content() === listed(FIRST), await bad.updates.check());
  store.server.pause(first, store.at);
  store.server.resume(first, store.at);
  store.server.percent(first, 50, store.at);
  store.server.percent(first, 100, store.at);
  await waiting.updates.check();
  await waiting.updates.fetch();
  store.cancel(first);
  console.log("canceled", await good.updates.check(), good.updates.now.recalled, await waiting.updates.check(), waiting.updates.now.ready === null);
  for (const machine of [good, waiting]) { machine.close(); console.log("back", machine.open().release, await machine.updates.check()); }
  const before = JSON.stringify([store.server.ledger.releases(store.at), store.server.ledger.devicesOf(first, store.at)]);
  store.restart();
  console.log("restart", before === JSON.stringify([store.server.ledger.releases(store.at), store.server.ledger.devicesOf(first, store.at)]), store.lines.length > 10);
  console.log(JSON.stringify(store.server.ledger.summary(first, store.at)));

  const stranger = new Machine("b", new Store({ publicKey: otherPublicKey, privateKey: signKey }));
  try { stranger.store.publish(NEXT); } catch (error) { console.log("stranger", error instanceof Error ? error.message : "", stranger.store.lines.length); }

  let whole = 0;
  const cuts = await everyCut(started, async (machine: Machine): Promise<void> => {
    await machine.updates.check();
    await machine.updates.fetch();
    await machine.updates.tidy();
    machine.close();
  }, async (machine: Machine, cut: string): Promise<void> => {
    machine.open();
    const opened = machine.content();
    await machine.updates.check();
    await machine.updates.fetch();
    if (machine.updates.now.ready !== null) { machine.close(); machine.open(); }
    machine.confirm();
    await machine.updates.check();
    const { downloaded, confirmed, undone, using } = machine.store.server.ledger.summary("r1", machine.store.at);
    const right = (opened === listed(FIRST) || opened === listed(NEXT)) && machine.content() === listed(NEXT) && downloaded === 1 && confirmed === 1 && undone === 0 && using === 1;
    if (right) whole++; else console.log("wrong at", cut, machine.content(), downloaded, confirmed, undone, using);
  });
  // How many calls there are to cut changes with the library; that every one of them ends well does not.
  console.log("cuts", cuts > 40, "whole", whole === cuts);
  console.log("WHOLE_WAY_DONE");
}
void main();
