import { Subscribable } from "./subscribable.ts";

/**
 * Says whether the program is in front of the user and whether there is a network. This package knows of neither: who does tells it, with `setFocused` and
 * `setOnline` or, only while somebody listens, with `setEventListener`. Until then the program has the focus and is online.
 */
export class FocusManager extends Subscribable<(focused: boolean) => void> {
  #focused: boolean | undefined = undefined;
  #setup: ((setFocused: (focused?: boolean) => void) => (() => void) | undefined) | undefined = undefined;
  #cleanup: (() => void) | undefined = undefined;

  protected override onSubscribe(): void {
    if (this.#cleanup === undefined) this.#start();
  }
  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) this.#stop();
  }
  setEventListener(setup: (setFocused: (focused?: boolean) => void) => (() => void) | undefined): void {
    this.#setup = setup;
    this.#stop();
    this.#start();
  }
  /** `undefined` gives the answer back to the default, which is yes. */
  setFocused(focused?: boolean): void {
    if (this.#focused === focused) return;
    this.#focused = focused;
    this.onFocus();
  }
  onFocus(): void {
    const focused = this.isFocused();
    this.listeners.forEach((listener) => listener(focused));
  }
  isFocused(): boolean {
    return this.#focused ?? true;
  }
  #start(): void {
    this.#cleanup = this.#setup?.((focused) => {
      if (focused === undefined) this.onFocus();
      else this.setFocused(focused);
    });
  }
  #stop(): void {
    this.#cleanup?.();
    this.#cleanup = undefined;
  }
}
export const focusManager = new FocusManager();

export class OnlineManager extends Subscribable<(online: boolean) => void> {
  #online = true;
  #setup: ((setOnline: (online: boolean) => void) => (() => void) | undefined) | undefined = undefined;
  #cleanup: (() => void) | undefined = undefined;

  protected override onSubscribe(): void {
    if (this.#cleanup === undefined) this.#start();
  }
  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) this.#stop();
  }
  setEventListener(setup: (setOnline: (online: boolean) => void) => (() => void) | undefined): void {
    this.#setup = setup;
    this.#stop();
    this.#start();
  }
  setOnline(online: boolean): void {
    if (this.#online === online) return;
    this.#online = online;
    this.listeners.forEach((listener) => listener(online));
  }
  isOnline(): boolean {
    return this.#online;
  }
  #start(): void {
    this.#cleanup = this.#setup?.((online) => this.setOnline(online));
  }
  #stop(): void {
    this.#cleanup?.();
    this.#cleanup = undefined;
  }
}
export const onlineManager = new OnlineManager();
