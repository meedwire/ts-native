// Who waits to hear of something.
export interface Listeners<T> {
  add(listener: (value: T) => void): () => void;
  tell(value: T): void;
  size(): number;
}

export function listeners<T>(): Listeners<T> {
  let all: ((value: T) => void)[] = [];
  return {
    add: (listener: (value: T) => void): () => void => {
      // Its own function: the same listener given twice is two, and each ends by itself.
      const own = (value: T): void => listener(value);
      all = [...all, own];
      return (): void => { all = all.filter((one) => one !== own); };
    },
    tell: (value: T): void => { for (const listener of all) listener(value); },
    size: (): number => all.length,
  };
}
