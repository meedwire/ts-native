import { Set } from "native:set";

export abstract class Subscribable<TListener> {
  protected listeners = new Set<TListener>();

  subscribe(listener: TListener): () => void {
    this.listeners.add(listener);
    this.onSubscribe();
    return () => {
      this.listeners.delete(listener);
      this.onUnsubscribe();
    };
  }
  hasListeners(): boolean {
    return this.listeners.size > 0;
  }
  /** Whoever is being told now is still told. */
  protected forgetListeners(): void {
    if (this.hasListeners()) this.listeners = new Set<TListener>();
  }
  protected onSubscribe(): void {}
  protected onUnsubscribe(): void {}
}
