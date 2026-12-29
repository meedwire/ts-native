import { console } from "native:console";
import { createStore } from "@meedwire/native-store";
interface S { n: number; add(by: number): void }
const store = createStore<S>()((set) => ({ n: 0, add: (by) => set((now) => ({ n: now.n + by })) }));
store.subscribe((now) => console.log(String(now.n)));
store.getState().add(2);
