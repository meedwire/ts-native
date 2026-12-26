// The Activity of the app is the one that `activity` of `android:app` is, for whoever calls Android.
import { provideActivity } from "android:host";
import type { NativeHost } from "./native-host.ts";

export function shareActivity(activity: NativeHost): void { provideActivity(activity); }
