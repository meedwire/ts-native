// What the app threw and nothing caught. The page goes on, like in a browser: the log says it, and so does who asked here.

/** Where it was thrown: in a handler, after an `await` that nobody waited for, in a timer, or while the page was drawn. After the last one the program ends: keep now what has to be kept. */
export type UIErrorPlace = "event" | "promise" | "timer" | "frame";
/** `at` is the file and line of the promise that failed, "" when nothing says it. */
export type UIErrorListener = (error: unknown, during: UIErrorPlace, at: string) => void;

let listeners: UIErrorListener[] = [], telling = false;

/** Hears every error of the app that nothing caught. What it returns stops it. An error of the listener itself is not told to it. */
export function onError(listener: UIErrorListener): () => void {
  listeners = [...listeners, listener];
  return (): void => { listeners = listeners.filter((one) => one !== listener); };
}

/** For the engine. What a listener throws comes out of here, and the engine writes it in the log. */
export function tellError(error: unknown, during: UIErrorPlace, at: string): void {
  if (telling) return;
  telling = true;
  try { for (const listener of listeners) listener(error, during, at); } finally { telling = false; }
}
