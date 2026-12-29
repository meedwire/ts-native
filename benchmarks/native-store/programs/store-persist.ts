import { console } from "native:console";
import { createStore } from "@meedwire/native-store";
import { createJSONStorage, persist } from "@meedwire/native-store/middleware";
interface S { n: number; add(by: number): void }
let kept: string | null = null;
const disk = { getItem: (_: string): string | null => kept, setItem: (_: string, text: string): void => { kept = text; }, removeItem: (_: string): void => { kept = null; } };
const store = createStore<S>()(persist((set) => ({ n: 0, add: (by) => set((now) => ({ n: now.n + by })) }), { name: "k", storage: createJSONStorage(() => disk) }));
store.subscribe((now) => console.log(String(now.n)));
store.getState().add(2);
console.log(kept ?? "");
