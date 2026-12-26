import { console } from "native:console";
import { setTimeout } from "native:timers";
import { getContentRevision, signal } from "@meedwire/ts-native-ui";

const value = signal<number>(0);
const revisionBefore = getContentRevision();

setTimeout(() => {
  value.set(1);
}, 0);

setTimeout(() => {
  if (value.get() !== 1) throw new Error("TS_NATIVE_UI_TIMER_SIGNAL_VALUE_MISMATCH");
  if (getContentRevision() <= revisionBefore) {
    throw new Error("TS_NATIVE_UI_TIMER_SIGNAL_REVISION_MISMATCH");
  }
  console.log("TS_NATIVE_UI_TIMER_SIGNAL_TRANSACTION_DONE", value.get());
}, 1);
