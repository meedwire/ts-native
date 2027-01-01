// The letters of an element whose `text-transform` comes or goes with a state (`:active`, `:hover`) or an animation: they are made again from what the
// app wrote. Only an app that says `text-transform` takes it (`useLetterCases`, `program.ts`).
import "native:string";
import { Map } from "native:map";
import { mem } from "native:mem";
import { cased, setLetterCases, type LetterCases } from "./compose";
import { reletter } from "./restyle";
import { CASE_NONE, type ComputedStyle } from "./styles";
import { N_TEXT } from "./tables";
import { textContent, writtenText } from "./text";

// What the app wrote, by the record of the text. What a record says here is read only while its text is shown in another case, and whoever shows it so
// writes it: one given back, that another text takes, needs no cleaning.
const written = new Map<number, string>();

class Cases implements LetterCases {
  note(t: number, text: string): void { written.set(t, text); }
  move(from: number, to: number): void {
    const text = written.get(from);
    if (text !== undefined) written.set(to, text);
  }
  recased(n: number, from: ComputedStyle, to: ComputedStyle): boolean {
    const t = mem.readI32(n, N_TEXT);
    if (from.letterCase === to.letterCase || t === 0) return false;
    const shown = writtenText(textContent[t] ?? ""), text = from.letterCase === CASE_NONE ? shown : written.get(t) ?? shown;
    const other = reletter(n, cased(text, to.letterCase), to.face, to.white), own = mem.readI32(n, N_TEXT);
    // The letters may have gone to a record of their own, and the one before is of others.
    if (to.letterCase !== CASE_NONE) written.set(own, text);
    else if (own === t) written.delete(t);
    return other;
  }
}
export function useLetterCases(): void { setLetterCases(new Cases()); }
