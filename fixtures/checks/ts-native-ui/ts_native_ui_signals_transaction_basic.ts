import { console } from "native:console";
import { computed, effect, getContentRevision, runReactiveTransaction, signal } from "@meedwire/ts-native-ui";

const left = signal(1);
const right = signal(10);
let computedRuns = 0;
const total = computed(() => {
  computedRuns += 1;
  return left.get() + right.get();
});

let effectRuns = 0;
let effectValue = 0;
const readEffectRuns = (): number => effectRuns;
const readComputedRuns = (): number => computedRuns;
const readEffectValue = (): number => effectValue;
const dispose = effect(() => {
  effectRuns += 1;
  effectValue = total.get();
});

if (computedRuns !== 1) {
  throw new Error("computed did not run exactly once before transaction");
}
if (effectRuns !== 1 || effectValue !== 11) {
  throw new Error("effect did not observe initial computed value");
}

let leftNotifications = 0;
let leftNotificationValue = 0;
left.subscribe((value) => {
  leftNotifications += 1;
  leftNotificationValue = value;
});

const contentBefore = getContentRevision();

runReactiveTransaction(() => {
  left.set(2);
  if (left.get() !== 2) {
    throw new Error("transaction did not preserve immediate read-after-set");
  }

  right.update((value) => value + 3);
  left.set(4);

  if (left.get() !== 4 || right.get() !== 13) {
    throw new Error("transaction did not preserve final signal values");
  }
  if (total.get() !== 11) {
    throw new Error("computed updated before outer transaction closed");
  }
  if (effectRuns !== 1) {
    throw new Error("effect ran before outer transaction closed");
  }
  if (leftNotifications !== 0) {
    throw new Error("signal subscriber observed intermediate transaction state");
  }
  if (getContentRevision() !== contentBefore) {
    throw new Error("content revision changed before transaction closed");
  }
});

if (total.get() !== 17) {
  throw new Error("computed did not update after transaction closed");
}
if (readComputedRuns() !== 2) {
  throw new Error("computed was not coalesced across transaction writes");
}
if (readEffectRuns() !== 2 || readEffectValue() !== 17) {
  throw new Error("effect did not observe final transaction value once");
}
if (leftNotifications !== 1 || leftNotificationValue !== 4) {
  throw new Error("signal subscriber did not receive final transaction value once");
}
if (getContentRevision() !== contentBefore + 1) {
  throw new Error("content revision was not coalesced after transaction");
}
dispose();

// What is computed from something computed runs after it, once, whatever the order they were made in.
const base = signal(1);
const far = signal(false);
const near = computed(() => base.get() * 2);
let joinedRuns = 0;
const joined = computed(() => {
  joinedRuns += 1;
  return far.get() ? last.get() + near.get() : near.get();
});
const last = computed(() => base.get() * 10);
far.set(true);
if (joined.get() !== 12) throw new Error("computed did not read one that was made after it: " + joined.get());
joinedRuns = 0;
base.set(2);
if (joined.get() !== 24) throw new Error("computed stayed behind what it reads: " + joined.get());
if (readJoinedRuns() !== 1) throw new Error("computed ran " + readJoinedRuns() + " times for one change");
function readJoinedRuns(): number { return joinedRuns; }

// An error in one effect does not stop the others, is thrown once everything ran, and leaves the next change working.
const breaks = signal(0);
const seen = signal(-1);
effect(() => { if (breaks.get() === 1) throw new Error("boom"); });
effect(() => { seen.set(breaks.get()); });
let message = "";
try { runReactiveTransaction(() => breaks.set(1)); } catch (error) { message = error instanceof Error ? error.message : ""; }
if (message !== "boom") throw new Error("the error of an effect was lost: " + message);
if (seen.get() !== 1) throw new Error("an effect did not run after the one that failed");
breaks.set(2);
if (seen.get() !== 2) throw new Error("nothing runs after an error");

// One that changes what it reads ends: the error says so instead of running for ever.
const endless = signal(0);
message = "";
try { effect(() => { endless.set(endless.get() + 1); }); endless.set(-1); } catch (error) { message = error instanceof Error ? error.message : ""; }
if (message.indexOf("keeps changing") < 0) throw new Error("an endless effect was not told of: " + message);

console.log("TS_NATIVE_UI_SIGNALS_TRANSACTION_BASIC_DONE");
