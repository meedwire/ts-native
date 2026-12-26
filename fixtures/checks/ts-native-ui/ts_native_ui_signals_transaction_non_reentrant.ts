import { console } from "native:console";
import {
  effect,
  getContentRevision,
  runReactiveTransaction,
  signal,
} from "@meedwire/ts-native-ui";

const source = signal(0);
const mirror = signal(0);

let sourceEffectRuns = 0;
let mirrorEffectRuns = 0;
const readSourceEffectRuns = (): number => sourceEffectRuns;
const readMirrorEffectRuns = (): number => mirrorEffectRuns;
let sourceObserved = 0;
let mirrorObserved = 0;
let sourceEffectActive = false;
let mirrorRanDuringSourceEffect = false;

const disposeSource = effect(() => {
  sourceEffectRuns += 1;
  const next = source.get();
  sourceObserved = next;
  if (next !== 0) {
    sourceEffectActive = true;
    runReactiveTransaction(() => {
      mirror.set(next);
    });
    sourceEffectActive = false;
  }
});

const disposeMirror = effect(() => {
  mirrorEffectRuns += 1;
  if (sourceEffectActive) {
    mirrorRanDuringSourceEffect = true;
  }
  mirrorObserved = mirror.get();
});

if (sourceEffectRuns !== 1 || mirrorEffectRuns !== 1) {
  throw new Error("effects did not initialize once");
}

const contentBefore = getContentRevision();

runReactiveTransaction(() => {
  source.set(1);
  if (source.get() !== 1) {
    throw new Error("outer transaction did not preserve immediate source read");
  }

  runReactiveTransaction(() => {
    source.set(2);
    if (source.get() !== 2) {
      throw new Error("inner transaction did not preserve immediate source read");
    }
    if (sourceEffectRuns !== 1 || mirrorEffectRuns !== 1) {
      throw new Error("inner transaction flushed before outer transaction closed");
    }
    if (getContentRevision() !== contentBefore) {
      throw new Error("inner transaction advanced content revision");
    }
  });

  if (sourceEffectRuns !== 1 || mirrorEffectRuns !== 1) {
    throw new Error("nested transaction returned after flushing reactive listeners");
  }

  source.update((value) => value + 1);
  if (source.get() !== 3) {
    throw new Error("outer transaction update did not preserve immediate source read");
  }
});

if (sourceObserved !== 3 || mirrorObserved !== 3) {
  throw new Error("transaction listeners did not observe final values");
}
if (readSourceEffectRuns() !== 2 || readMirrorEffectRuns() !== 2) {
  throw new Error("transaction listeners were not coalesced");
}
if (mirrorRanDuringSourceEffect) {
  throw new Error("nested transaction flushed reentrantly inside source effect");
}
if (getContentRevision() !== contentBefore + 1) {
  throw new Error("content revision was not coalesced across nested transactions");
}

disposeSource();
disposeMirror();

console.log("TS_NATIVE_UI_SIGNALS_TRANSACTION_NON_REENTRANT_DONE");
