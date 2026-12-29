// The server and the devices together, with a disk and a network in memory that fail where they are told to.
import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { SILENT_AFTER } from "./ledger.ts";
import { checked, type Order, sign } from "./orders.ts";
import { UpdateServer } from "./server.ts";
import { everyCut, FIRST, type Keys, listed, Machine, program, sha, Store as World } from "./world.ts";

const pair = (): Keys =>
  generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const OURS = pair(), THEIRS = pair();
class Store extends World { constructor() { super(OURS); } }
const NEXT = program("program 1");

describe("a good update", () => {
  test("brings only the difference, opens the published bytes, and both sides agree", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    expect((await machine.update()).release).toBe(id);
    expect(machine.came).toEqual(["difference"]);
    expect(machine.content()).toBe(listed(NEXT));
    machine.confirm();
    await machine.updates.check();
    expect(machine.saved.events).toEqual([]);
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ offered: 1, downloaded: 1, opened: 1, confirmed: 1, failed: 0, undone: 0, using: 1 });
    expect(store.server.ledger.devicesOf(id, store.at)[0]).toMatchObject({ label: "store a", bytes: 3, whole: false });
    expect(await machine.updates.check()).toBe(false);
  });
  test.each(["wrong difference", "no difference"] as const)("%s: the whole file comes and it works", async (fault) => {
    const store = new Store(), machine = new Machine("a", store);
    store.publish(NEXT);
    machine.fault = fault;
    await machine.update();
    expect([machine.came.at(-1), machine.content()]).toEqual(["file", listed(NEXT)]);
  });
  test("a download that was cut goes on from where it stopped", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish([...FIRST, { path: "new.dll", text: "0123456789" }]);
    machine.fault = "cut file";
    await machine.updates.check();
    await expect(machine.updates.fetch()).rejects.toThrow("reset");
    await machine.updates.check();
    await machine.updates.fetch();
    expect(store.server.ledger.devicesOf(id, store.at)[0]).toMatchObject({ bytes: 6 });
    machine.close();
    machine.open();
    expect(machine.content()).toBe(listed([...FIRST, { path: "new.dll", text: "0123456789" }]));
  });
  test("the server knows of the download, and of one that failed, before the program opens again", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish([...FIRST, { path: "new.dll", text: "0123456789" }]);
    machine.fault = "cut file";
    await machine.updates.check();
    await expect(machine.updates.fetch()).rejects.toThrow("reset");
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ offered: 1, downloaded: 0, failed: 1 });
    await machine.updates.check();
    expect(await machine.updates.fetch()).toBe(true);
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ downloaded: 1, opened: 0, failed: 1 });
    expect(store.server.ledger.devicesOf(id, store.at)[0]).toMatchObject({ now: "ready" });
    expect(machine.saved.events).toEqual([]);
  });
  test("canceled while it came: it is told at the end, and the next opening does not use it", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    await machine.updates.check();
    store.cancel(id);
    expect(await machine.updates.fetch()).toBe(false);
    machine.close();
    machine.open();
    expect(machine.content()).toBe(listed(FIRST));
  });
  test("old versions leave the disk, and the one to go back to stays", async () => {
    const store = new Store(), machine = new Machine("a", store);
    for (const text of ["1", "2", "3"]) { store.publish(program(text)); await machine.update(); machine.confirm(); }
    await machine.updates.tidy();
    expect(machine.folders()).toEqual(["r2-2", "r3-3"]);
  });
});

describe("what goes wrong", () => {
  test("crashes when it opens: it is back at once, the server says who and why, and it is not offered again", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    await machine.update();
    expect(machine.crash(139).release).toBe("installer");
    expect(machine.content()).toBe(listed(FIRST));
    expect(await machine.updates.check()).toBe(false);
    expect(store.server.ledger.devicesOf(id, store.at)[0]).toMatchObject({ device: "a", now: "undone", undoneBy: "crashed-opening", code: 139 });
    const better = store.publish(program("program 2"));
    expect((await machine.update()).release).toBe(better);
  });
  test.each([["wrong file", "checksum"], ["disk full", "disk"]] as const)("%s: the version in use stays, and the server knows the step", async (fault, failedAt) => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish([{ path: "new.dll", text: "x" }]);
    await machine.updates.check();
    machine.fault = fault;
    await expect(machine.updates.fetch()).rejects.toThrow();
    machine.fault = null;
    machine.close();
    expect(machine.open().release).toBe("installer");
    await machine.updates.check();
    if (fault === "wrong file") expect(store.server.ledger.summary(id, store.at).failures).toEqual([{ name: failedAt, devices: 1 }]);
    else expect(store.server.ledger.summary(id, store.at).failed).toBe(1);
  });
  test("without network, or with the answer lost, nothing is lost and nothing counts twice", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    await machine.update();
    machine.confirm();
    for (const fault of ["offline", "answer lost", "answer lost"] as const) { machine.fault = fault; await expect(machine.updates.check()).rejects.toThrow(); }
    expect(machine.saved.events.length).toBeGreaterThan(0);
    machine.fault = null;
    await machine.updates.check();
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ downloaded: 1, confirmed: 1, using: 1 });
    expect(store.lines.filter((line) => line.includes('"confirmed"')).length).toBe(1);
  });
  test("gone after it opened: silent, and the brake stops the release by itself", async () => {
    const store = new Store(), id = store.publish(NEXT, { devices: 2, share: 0.4 }), gone = new Machine("a", store), good = new Machine("b", store);
    for (const machine of [gone, good]) {
      await machine.updates.check();
      await machine.updates.fetch();
      machine.close();
      machine.open();
      // It tells that it opened, and only then goes away.
      await machine.updates.check();
    }
    good.confirm();
    await good.updates.check();
    expect(store.server.brake(store.at)).toEqual([]);
    store.at += SILENT_AFTER;
    expect(store.server.brake(store.at)).toEqual([id]);
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ state: "braked", silent: 1, using: 1 });
    expect(await new Machine("c", store).updates.check()).toBe(false);
  });
});

describe("cancel, pause and go back", () => {
  test("canceled before the download, when it was ready, and in use", async () => {
    const store = new Store(), before = new Machine("a", store), waiting = new Machine("b", store), using = new Machine("c", store), id = store.publish(NEXT);
    await using.update(); using.confirm();
    await waiting.updates.check(); await waiting.updates.fetch();
    store.cancel(id);
    for (const machine of [before, waiting, using]) expect(await machine.updates.check()).toBe(false);
    expect([waiting.updates.now.ready, using.updates.now.recalled]).toEqual([null, true]);
    for (const machine of [before, waiting, using]) { machine.close(); expect(machine.open().release).toBe("installer"); await machine.updates.check(); }
    expect(using.content()).toBe(listed(FIRST));
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ state: "canceled", undone: 1, canceled: 1, using: 0, undoings: [{ name: "canceled", devices: 1 }] });
  });
  test("a pause holds the new ones and leaves who has it; resumed, it goes on", async () => {
    const store = new Store(), using = new Machine("a", store), other = new Machine("b", store), id = store.publish(NEXT);
    await using.update(); using.confirm();
    store.server.pause(id, store.at);
    expect([await using.updates.check(), using.updates.now.recalled, await other.updates.check()]).toEqual([false, false, false]);
    store.server.resume(id, store.at);
    expect(await other.updates.check()).toBe(true);
  });
  test("the server starts again from its file and knows the same", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    await machine.update(); machine.confirm(); await machine.updates.check();
    store.server.pause(id, store.at); store.server.resume(id, store.at); store.server.percent(id, 50, store.at);
    const known = [store.server.ledger.devicesOf(id, store.at), store.server.ledger.releases(store.at)];
    store.restart();
    expect([store.server.ledger.devicesOf(id, store.at), store.server.ledger.releases(store.at)]).toEqual(known);
    store.cancel(id);
    store.restart();
    await machine.updates.check();
    expect(machine.updates.now.recalled).toBe(true);
  });
  test("a line that cannot be read stops the server, for it may be a cancellation", () => {
    const store = new Store();
    store.cancel(store.publish(NEXT));
    const [first = "", second = ""] = store.lines;
    for (const wrong of [second.slice(0, 40), second.replace("r1", "r2"), "{}", first]) {
      store.lines = [first, wrong, ...(wrong === first ? [] : [second])];
      expect(() => store.restart()).toThrow("line 2");
    }
  });
  test("what could not be kept did not happen: the device keeps it and sends again", async () => {
    const store = new Store(), machine = new Machine("a", store), id = store.publish(NEXT);
    await machine.update();
    const { lines } = store;
    store.server = new UpdateServer(OURS.publicKey, () => { throw new Error("ENOSPC"); }, lines);
    await expect(machine.updates.check()).rejects.toThrow("ENOSPC");
    store.restart();
    await machine.updates.check();
    expect(store.server.ledger.summary(id, store.at)).toMatchObject({ downloaded: 1, opened: 1 });
  });
});

describe("the power goes at every call", () => {
  const started = async (): Promise<Machine> => {
    const store = new Store();
    store.publish(NEXT);
    return new Machine("a", store);
  };
  /** Once more, now with power. */
  const again = async (machine: Machine): Promise<void> => {
    await machine.updates.check();
    await machine.updates.fetch();
    if (machine.updates.now.ready !== null) { machine.close(); machine.open(); }
    machine.confirm();
    await machine.updates.check();
  };

  test("of an update: it opens whole, ends in the new version, and each step counts once", async () => {
    const cuts = await everyCut(started, async (machine) => {
      await machine.updates.check(); await machine.updates.fetch(); await machine.updates.tidy(); machine.close();
    }, async (machine, cut) => {
      machine.open();
      expect([cut, [listed(FIRST), listed(NEXT)].includes(machine.content())]).toEqual([cut, true]);
      await again(machine);
      await machine.updates.tidy();
      expect([cut, machine.content(), machine.folders(), machine.saved.events]).toEqual([cut, listed(NEXT), ["r1-1"], []]);
      const { downloaded, opened, confirmed, undone, using } = machine.store.server.ledger.summary("r1", machine.store.at);
      expect([cut, downloaded, opened, confirmed, undone, using]).toEqual([cut, 1, 1, 1, 0, 1]);
    });
    expect(cuts).toBeGreaterThan(40);
  });
  test("of the confirmation: it stays in the new version", async () => {
    await everyCut(async () => { const machine = await started(); await machine.update(); return machine; },
      async (machine) => { machine.confirm(); await machine.updates.check(); machine.close(); },
      async (machine, cut) => {
        expect([cut, machine.open().release]).toEqual([cut, "r1"]);
        await again(machine);
        expect([cut, machine.store.server.ledger.summary("r1", machine.store.at)]).toMatchObject([cut, { confirmed: 1, undone: 0, using: 1 }]);
      });
  });
  test("of a cancellation: it goes back, once, and never takes that version again", async () => {
    await everyCut(async () => {
      const machine = await started();
      await machine.update(); machine.confirm(); await machine.updates.check();
      machine.store.cancel("r1");
      return machine;
    }, async (machine) => { await machine.updates.check(); machine.close(); }, async (machine, cut) => {
      machine.open();
      await machine.updates.check();
      machine.close();
      expect([cut, machine.open().release, machine.content()]).toEqual([cut, "installer", listed(FIRST)]);
      expect(await machine.updates.check()).toBe(false);
      expect([cut, machine.store.server.ledger.summary("r1", machine.store.at)]).toMatchObject([cut, { undone: 1, using: 0 }]);
    });
  });
});

describe("who is not the publisher", () => {
  test("cannot make a device take a version: not with another key, not with another text, not with an old one", async () => {
    const store = new Store(), machine = new Machine("a", store);
    const old = store.publish(NEXT);
    await machine.updates.check();
    const oldOrder = store.server.hello({ asking: { device: "z", label: "", channel: "production", platform: "windows", compatibility: "w1", running: "installer", sequence: 0 }, events: [] }, 1).offer;
    machine.tamper = (signed) => ({ ...signed, text: signed.text.replace("2.0.1", "6.6.6") });
    expect(await machine.updates.check()).toBe(false);
    machine.tamper = (signed) => sign(JSON.parse(signed.text), THEIRS.privateKey);
    expect(await machine.updates.check()).toBe(false);
    machine.tamper = null;
    store.publish(program("program 2"));
    await machine.update(); machine.confirm();
    store.publish(program("program 3"));
    expect(oldOrder?.text).toContain(old);
    machine.tamper = (signed) => oldOrder ?? signed;
    expect(await machine.updates.check()).toBe(false);
  });
  test("what only a later library says does not stop an old device from updating", async () => {
    const store = new Store(), machine = new Machine("a", store), { server } = store;
    const release = { id: "r9", version: "9", channel: "production", platform: "windows", sequence: 9, compatibility: "w1", reversible: true, extra: { notes: "new" } };
    store.files.set(sha("9"), "9");
    server.publish(sign({ kind: "publish", release, files: [{ path: "app.exe", sha256: sha("9"), size: 1 }] }, OURS.privateKey), 100, { devices: 9, share: 1 }, 1);
    expect((await machine.update()).release).toBe("r9");
  });
  test("cannot publish nor cancel in the server", () => {
    const store = new Store(), id = store.publish(NEXT), lines = store.lines.length;
    const cancel: Order = { kind: "cancel", release: id, channel: "production", platform: "windows" };
    expect(() => store.server.cancel(sign(cancel, THEIRS.privateKey), 1)).toThrow("not a cancellation signed");
    expect(() => store.server.publish(sign(cancel, OURS.privateKey), 100, { devices: 1, share: 1 }, 1)).toThrow("not a version signed");
    expect(() => store.server.percent(id, 101, 1)).toThrow("percentage");
    // Not even a line of what was refused: whoever has no key cannot fill the disk.
    expect(store.lines.length).toBe(lines);
    store.restart();
    expect(store.server.ledger.summary(id, 1).state).toBe("live");
  });
  test("a path that leaves the folder is refused even when it is signed", () => {
    const release = { id: "x", version: "", channel: "", platform: "", sequence: 1, compatibility: "", reversible: true };
    const with_ = (path: string): Order | null => checked(sign({ kind: "publish", release, files: [{ path, sha256: sha(""), size: 0 }] }, OURS.privateKey), OURS.publicKey);
    expect(with_("a/b.dll")).not.toBeNull();
    for (const path of ["../a", "a/../../b", "/etc/a", "C:/a", "a\\b", "", "a//b"]) expect(with_(path)).toBeNull();
  });
});
