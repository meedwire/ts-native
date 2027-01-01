// A picture of the window of the app, for a report of a problem. Not in the index: only an app that imports this has what makes it
// (`ts-native-ui-gpu/window-capture`).

export interface CaptureOptions {
  /** px. A wider window is made smaller, until it has this width. 1600 when it is not given. */
  maxWidth?: number;
  /** As in `canvas.toDataURL`: from 0 to 1. 0.7 when it is not given. */
  quality?: number;
}
export interface WindowCapture {
  /** `data:image/jpeg;base64,…`: goes in `<img src>` and in the body of a request. */
  url: string;
  width: number;
  height: number;
}

let taker: ((options: CaptureOptions) => Promise<WindowCapture>) | undefined = undefined;
export function registerCapture(take: (options: CaptureOptions) => Promise<WindowCapture>): void { taker = take; }

/**
 * The page as it was last shown, taken at the call: what the app changes after it is not in the picture. The JPEG is made in another thread.
 * What the system draws over the page (`nativeView`, the keyboard, another app) is not in it. Without a window it rejects.
 */
export async function captureWindow(options: CaptureOptions = {}): Promise<WindowCapture> {
  if (taker === undefined) throw new Error("captureWindow: there is no window");
  return await taker(options);
}
