import { console } from "native:console";
import { computed, effect, getContentRevision, isSignal, signal } from "@meedwire/ts-native-ui";

const count = signal(1);
const doubled = computed(() => count.get() * 2);
let observed = 0;
const initialRevision = getContentRevision();

const dispose = effect(() => {
  observed = doubled.get();
  console.log("TS_NATIVE_UI_SIGNAL_EFFECT", observed);
});

count.set(2);
count.update((value) => value + 1);

if (!isSignal(count)) {
  throw new Error("isSignal did not identify signal");
}
if (getContentRevision() <= initialRevision) {
  throw new Error("signal revision did not advance");
}
const revisionBeforeNoop = getContentRevision();
count.set(3);
if (getContentRevision() !== revisionBeforeNoop) {
  throw new Error("signal revision changed for no-op set");
}

if (doubled.get() !== 6) {
  throw new Error("computed did not update");
}
if (observed !== 6) {
  throw new Error("effect did not observe latest value");
}

dispose();
count.set(4);

if (observed !== 6) {
  throw new Error("disposed effect reran unexpectedly");
}

const useLeft = signal(true);
const left = signal(1);
const right = signal(10);
let selectedRuns = 0;
const selected = computed(() => {
  selectedRuns += 1;
  return useLeft.get() ? left.get() : right.get();
});
let selectedObserved = 0;
const readSelectedObserved = (): number => selectedObserved;
const disposeSelected = effect(() => {
  selectedObserved = selected.get();
});

left.set(2);
if (readSelectedObserved() !== 2) {
  throw new Error("computed did not observe initial branch update");
}
useLeft.set(false);
if (readSelectedObserved() !== 10) {
  throw new Error("computed did not switch dependencies");
}
const runsBeforeLeftAfterSwitch = selectedRuns;
left.set(3);
if (selectedRuns !== runsBeforeLeftAfterSwitch) {
  throw new Error("computed kept old dependency subscription");
}
right.set(11);
if (readSelectedObserved() !== 11) {
  throw new Error("computed did not observe new dependency");
}
disposeSelected();

const usePrimary = signal(true);
const primary = signal(7);
const secondary = signal(70);
let dynamicObserved = 0;
const readDynamicObserved = (): number => dynamicObserved;
let dynamicRuns = 0;
const disposeDynamic = effect(() => {
  dynamicRuns += 1;
  dynamicObserved = usePrimary.get() ? primary.get() : secondary.get();
});

primary.set(8);
if (readDynamicObserved() !== 8) {
  throw new Error("effect did not observe initial branch update");
}
usePrimary.set(false);
if (readDynamicObserved() !== 70) {
  throw new Error("effect did not switch dependencies");
}
const dynamicRunsBeforePrimaryAfterSwitch = dynamicRuns;
primary.set(9);
if (dynamicRuns !== dynamicRunsBeforePrimaryAfterSwitch) {
  throw new Error("effect kept old dependency subscription");
}
secondary.set(71);
if (readDynamicObserved() !== 71) {
  throw new Error("effect did not observe new dependency");
}
disposeDynamic();
secondary.set(72);
if (readDynamicObserved() !== 71) {
  throw new Error("disposed dynamic effect reran unexpectedly");
}

console.log("TS_NATIVE_UI_SIGNALS_BASIC_DONE");
