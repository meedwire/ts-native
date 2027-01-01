import { Handler, Looper } from "android:android.os";
import { present } from "./present.ts";

let handler: Handler | undefined;
export function turnIn(ms: number, run: () => void): void {
  handler ??= new Handler(present(Looper.getMainLooper(), "main looper"));
  handler.postDelayed(run, ms);
}
