// The window of the app, by code: what the buttons of its bar do. Not in the index: an object made when the program starts is in every program.
import { barOfApp } from "./app-bar.ts";

/** On a phone, and in an app with no `AppBar`, these do nothing. */
export const appWindow = {
  /** Whether it fills the screen. What reads it changes with it. */
  get maximized(): boolean { return barOfApp().fills.get(); },
  minimize: (): void => barOfApp().host?.minimize(),
  toggleMaximize: (): void => barOfApp().host?.toggleMaximize(),
  close: (): void => barOfApp().host?.close(),
};
