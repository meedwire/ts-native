import { afterAll, expect, setSystemTime, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputModelReset } from "../input/text-editing";
import { useDates } from "./dates";
import { reserveRegion } from "./memory";
import { pagePosition } from "./out-of-flow";
import { QUAD } from "./paint";
import { KEY_BACKSPACE, KEY_DOWN, KEY_ENTER, KEY_ESCAPE, KEY_TAB, KEY_UP, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { N_H, N_SPAN, N_TEXT, N_W, N_X, N_Y, NODE, PX } from "./tables";
import { textContent } from "./text";
import { addressOf } from "./tree";

const MONTHS = "janeiro,fevereiro,março,abril,maio,junho,julho,agosto,setembro,outubro,novembro,dezembro";
const portuguese = (): void => useDates("22/11/2023", "23:00", MONTHS, "D,S,T,Q,Q,S,S");
portuguese();
setSystemTime(new Date(2026, 11, 31, 12));
afterAll(() => setSystemTime());

const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function frame(screen: Screen, after = 16): void { clock += after; if (screen.frame(clock)) screen.paint(quads, 4000); }
function open(app: () => UINode, run: (screen: Screen) => void, css = ""): void {
  const screen = new Screen(jsx(app, {}), parse("#page{height:600px} " + css), 400, 600, 1);
  frame(screen);
  try { run(screen); } finally { screen.tree.unmount(); ntuiInputModelReset(); }
}
const page = (...children: UINode[]): UINode => jsx("div", { id: "page", children });
const span = (n: number): number => mem.readI32(n, N_SPAN) * NODE;
function child(n: number, i: number): number {
  let c = n + NODE;
  while (i > 0) { c += span(c); i -= 1; }
  return c;
}
const count = (n: number): number => { let out = 0; for (let c = n + NODE; c < n + span(n); c += span(c)) out += 1; return out; };
const text = (n: number): string => { let out = ""; for (let c = n; c < n + span(n); c += NODE) { const t = mem.readI32(c, N_TEXT); if (t !== 0) out += textContent[t]!; } return out; };
const input = (screen: Screen, i = 0): number => addressOf(screen.tree.places.filter((p) => p.element?.tagName === "input" && !p.gone)[i]!.node);
// What a field shows, its parts and what joins them.
const shown = (screen: Screen, i = 0): string => { const said = child(child(child(input(screen, i), 1), 0), 1); let out = ""; for (let c = 0; c < count(said); c++) out += text(child(said, c)); return out; };
const popup = (screen: Screen, i = 0): number => child(input(screen, i), 0);
const isOpen = (screen: Screen): boolean => screen.selects!.list !== 0;
// In the calendar: its name, and the day of the cell `i`.
const title = (screen: Screen, i = 0): string => text(child(child(popup(screen, i), 0), 1));
const cell = (screen: Screen, i: number): number => child(child(popup(screen), 0), 10 + i);
function tap(screen: Screen, n: number, scrolled = 0): void {
  const at = screen.tree.places[0]!;
  const x = (pagePosition(screen.root, n, N_X) - at.x + mem.readI32(n, N_W) / 2) / PX, y = (pagePosition(screen.root, n, N_Y) - at.y - scrolled + mem.readI32(n, N_H) / 2) / PX;
  screen.pointer(POINTER_DOWN, 1, x, y, clock, true);
  screen.pointer(POINTER_UP, 1, x, y, clock + 20, true);
  frame(screen, 300);
}
function press(screen: Screen, ...codes: number[]): void { for (const code of codes) { screen.key(code, 0); frame(screen); } }
function write(screen: Screen, what: string): void { screen.insert(what); frame(screen); }
const KEY_LEFT = 3, KEY_RIGHT = 4;
const said: string[] = [];
const hears = { onInput: (event: { value: string }) => said.push("input " + event.value), onChange: (event: { value: string }) => said.push("change " + event.value) };

test("fechado, mostra a data na ordem do idioma; o que não é data fica vazio", () => {
  open(() => page(
    jsx("input", { type: "date", value: "2026-03-07" }),
    jsx("input", { type: "date", value: "2026-02-30" }),
    jsx("input", { type: "date" }),
    jsx("input", { type: "time", defaultValue: "23:05" }),
    jsx("input", { type: "time", value: "24:00" }),
  ), (screen) => {
    expect([0, 1, 2, 3, 4].map((i) => shown(screen, i))).toEqual(["07/03/2026", "dd/mm/aaaa", "dd/mm/aaaa", "23:05", "--:--"]);
    expect(isOpen(screen)).toBe(false);
    expect(count(popup(screen))).toBe(0);
  });
});

test("um clique abre o calendário no mês da data, e um dia escolhido é dito uma vez", () => {
  said.length = 0;
  open(() => page(jsx("input", { type: "date", defaultValue: "2026-03-07", ...hears })), (screen) => {
    tap(screen, input(screen));
    expect(isOpen(screen)).toBe(true);
    expect(title(screen)).toBe("março de 2026");
    // Março de 2026 começa num domingo.
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => text(child(child(popup(screen), 0), 3 + i))).join("")).toBe("DSTQQSS");
    expect(text(cell(screen, 0))).toBe("1");
    tap(screen, cell(screen, 19));
    expect(isOpen(screen)).toBe(false);
    expect(count(popup(screen))).toBe(0);
    expect(shown(screen)).toBe("20/03/2026");
    expect(said).toEqual(["input 2026-03-20", "change 2026-03-20"]);
  });
});

test("as setas andam por dia e por semana, atravessando o mês e o ano; Enter escolhe e Esc fecha", () => {
  said.length = 0;
  open(() => page(jsx("input", { type: "date", ...hears })), (screen) => {
    tap(screen, input(screen));
    // Sem data, o dia de hoje.
    expect(title(screen)).toBe("dezembro de 2026");
    press(screen, KEY_RIGHT);
    expect(title(screen)).toBe("janeiro de 2027");
    press(screen, KEY_DOWN, KEY_DOWN, KEY_LEFT, KEY_UP);
    press(screen, KEY_ESCAPE);
    expect([isOpen(screen), shown(screen), said.length]).toEqual([false, "dd/mm/aaaa", 0]);
    press(screen, KEY_ENTER);
    expect(isOpen(screen)).toBe(true);
    press(screen, KEY_RIGHT, KEY_DOWN, KEY_ENTER);
    expect([isOpen(screen), shown(screen)]).toEqual([false, "08/01/2027"]);
    expect(said).toEqual(["input 2027-01-08", "change 2027-01-08"]);
  });
});

test("fora de min e max um dia está desligado, e as setas param neles", () => {
  open(() => page(jsx("input", { type: "date", value: "2026-03-10", min: "2026-03-09", max: "2026-03-11" })), (screen) => {
    tap(screen, input(screen));
    tap(screen, cell(screen, 0));
    expect([isOpen(screen), shown(screen)]).toEqual([true, "10/03/2026"]);
    press(screen, KEY_DOWN, KEY_ENTER);
    expect(shown(screen)).toBe("10/03/2026");
  });
});

test("o toque numa parte dá a ela o foco, e o clique é do campo", () => {
  const heard: unknown[] = [];
  open(() => page(jsx("input", { type: "date", style: { width: 220 }, onClick: (e: { target: { tagName: string } }) => { heard.push(e.target.tagName); } })), (screen) => {
    // A segunda parte, o mês: o que se escreve entra nela.
    const part = (): number => child(child(child(child(input(screen), 1), 0), 1), 2);
    tap(screen, part());
    write(screen, "07");
    expect([shown(screen), isOpen(screen), heard.every((tag) => tag === "input"), heard.length]).toEqual(["dd/07/aaaa", true, true, 1]);
  });
});

test("escrita parte por parte: o valor só existe inteiro, e um dia que o mês não tem não é valor", () => {
  said.length = 0;
  open(() => page(jsx("input", { type: "date", ...hears })), (screen) => {
    press(screen, KEY_TAB);
    write(screen, "3");
    write(screen, "1");
    expect([shown(screen), said.length]).toEqual(["31/mm/aaaa", 0]);
    write(screen, "2");
    expect(shown(screen)).toBe("31/02/aaaa");
    write(screen, "2026");
    expect([shown(screen), said.length]).toEqual(["31/02/2026", 0]);
    press(screen, KEY_LEFT, KEY_DOWN);
    expect(shown(screen)).toBe("31/01/2026");
    expect(said).toEqual(["input 2026-01-31", "change 2026-01-31"]);
    press(screen, KEY_BACKSPACE);
    expect(shown(screen)).toBe("31/mm/2026");
    expect(said.slice(2)).toEqual(["input ", "change "]);
    press(screen, KEY_UP);
    expect(shown(screen)).toBe("31/01/2026");
  });
});

test("um campo desligado não toma o foco, e um só de leitura não muda nem abre", () => {
  said.length = 0;
  open(() => page(
    jsx("input", { type: "date", disabled: true, value: "2026-03-07", ...hears }),
    jsx("input", { type: "date", readOnly: true, value: "2026-03-07", ...hears }),
  ), (screen) => {
    tap(screen, input(screen, 0));
    expect([isOpen(screen), screen.focus]).toEqual([false, undefined]);
    tap(screen, input(screen, 1));
    expect(screen.focus?.element?.tagName).toBe("input");
    press(screen, KEY_UP, KEY_ENTER);
    write(screen, "1");
    expect([isOpen(screen), shown(screen, 1), said.length]).toEqual([false, "07/03/2026", 0]);
  });
});

test("o valor que o app guarda manda, também depois que a tela é escrita de novo", () => {
  const value = signal("2026-03-07"), other = signal(0);
  open(function App() {
    return page(jsx("p", { children: "vez " + other.get() }), jsx("input", { type: "date", value: value.get(), onChange: () => {} }), jsx("input", { type: "date" }));
  }, (screen) => {
    tap(screen, child(child(input(screen, 0), 1), 0));
    press(screen, KEY_ESCAPE);
    press(screen, KEY_UP);
    // O app não mudou o seu valor: o campo volta a ele.
    expect(shown(screen)).toBe("07/03/2026");
    value.set("2026-05-09");
    frame(screen);
    expect(shown(screen)).toBe("09/05/2026");
    tap(screen, input(screen, 1));
    // O meio do campo é o ano, e o toque deu o foco a ele: volta ao dia.
    press(screen, KEY_ESCAPE, KEY_LEFT, KEY_LEFT);
    write(screen, "05");
    expect(shown(screen, 1)).toBe("05/mm/aaaa");
    other.set(1);
    frame(screen);
    expect(shown(screen, 1)).toBe("05/mm/aaaa");
    tap(screen, input(screen, 1));
    other.set(2);
    frame(screen);
    expect([isOpen(screen), title(screen, 1), shown(screen, 1)]).toEqual([true, "dezembro de 2026", "05/mm/aaaa"]);
  });
});

test("a hora se escreve pelo teclado ou se escolhe nas colunas, dentro de min e max", () => {
  said.length = 0;
  open(() => page(jsx("input", { type: "time", min: "08:30", max: "18:00", ...hears })), (screen) => {
    tap(screen, input(screen));
    const clockOf = () => child(popup(screen), 0), item = (column: number, i: number) => child(child(clockOf(), column), i);
    expect([count(clockOf()), count(child(clockOf(), 0)), count(child(clockOf(), 1))]).toEqual([2, 24, 60]);
    // Uma coluna anda: o toque vai onde o item aparece.
    const column = (i: number) => screen.tree.places.find((p) => !p.gone && addressOf(p.node) === child(clockOf(), i))!;
    const touch = (c: number, i: number) => tap(screen, item(c, i), column(c).y);
    // Abre na primeira hora que pode, e o minuto que falta é o primeiro dela que pode.
    expect(column(0).y).toBeGreaterThan(0);
    touch(0, 8);
    expect(shown(screen)).toBe("08:30");
    touch(0, 14);
    expect(shown(screen)).toBe("14:30");
    // 19 está fora.
    touch(0, 19);
    expect([isOpen(screen), shown(screen)]).toEqual([true, "14:30"]);
    press(screen, KEY_RIGHT, KEY_DOWN, KEY_ENTER);
    expect([isOpen(screen), shown(screen)]).toEqual([false, "14:31"]);
    expect(said.slice(-2)).toEqual(["input 14:31", "change 14:31"]);
    write(screen, "1745");
    expect(shown(screen)).toBe("17:45");
  });
});

test("as colunas da hora andam com o dedo e com a roda, ficam onde pararam e o toque escolhe o que está à vista", () => {
  const time = signal("14:05"), other = signal(0), filler = (id: string) => jsx("div", { id, style: { height: 900 } });
  open(() => page(jsx("input", { type: "time", value: time.get(), onChange: (event: { value: string }) => { time.set(event.value); } }), jsx("p", { children: "" + other.get() }), filler("rest")), (screen) => {
    tap(screen, input(screen));
    const column = (i: number) => { const n = child(child(popup(screen), 0), i); return screen.tree.places.find((p) => !p.gone && addressOf(p.node) === n)!; };
    const at = (i: number): [number, number] => { const n = addressOf(column(i).node); return [(pagePosition(screen.root, n, N_X) + mem.readI32(n, N_W) / 2) / PX, (pagePosition(screen.root, n, N_Y) + mem.readI32(n, N_H) / 2) / PX]; };
    const pull = (i: number, by: number): void => {
      const [x, y] = at(i);
      screen.pointer(POINTER_DOWN, 1, x, y, clock, false);
      for (let step = 1; step <= 10; step++) { frame(screen); screen.pointer(POINTER_MOVE, 1, x, y + by * step / 10, clock, false); }
      frame(screen, 300);
      screen.pointer(POINTER_UP, 1, x, y + by, clock, false);
      for (let i = 0; i < 10; i++) frame(screen);
    };
    const hour = column(0).y, minute = column(1).y;
    pull(0, 108);
    // Less the 8 px that say it is a scroll; and nothing chosen, nothing shut.
    expect([(hour - column(0).y) / PX, column(1).y, time.get(), isOpen(screen)]).toEqual([100, minute, "14:05", true]);
    const [x, y] = at(1);
    screen.wheel(x, y, 0, 60);
    for (let i = 0; i < 5; i++) frame(screen);
    expect((column(1).y - minute) / PX).toBe(60);
    // At its end a column keeps the finger: the page behind stays.
    pull(0, 900);
    pull(0, 200);
    expect([column(0).y, screen.tree.places[0]!.y]).toEqual([0, 0]);
    // Two hours down from the top: the one that is seen there.
    const first = child(addressOf(column(0).node), 0), high = mem.readI32(first, N_H) / PX, top = at(0)[1] - mem.readI32(addressOf(column(0).node), N_H) / 2 / PX;
    screen.pointer(POINTER_DOWN, 1, at(0)[0], top + high * 2.5, clock, false);
    screen.pointer(POINTER_UP, 1, at(0)[0], top + high * 2.5, clock + 20, false);
    frame(screen, 300);
    expect(time.get()).toBe("02:05");
    // The app wrote the page again with it: the columns are at what was chosen, and one that a finger moved stays when something else changes.
    expect([column(0).y / PX, column(1).y]).toEqual([high * 2, minute]);
    pull(1, -58);
    other.set(1);
    frame(screen);
    expect([column(0).y / PX, (column(1).y - minute) / PX]).toEqual([high * 2, 50]);
  });
});

test("com um relógio de 12 horas há a metade do dia, e o valor continua de 24", () => {
  useDates("11/22/2023", "11:00 PM", "January,February,March,April,May,June,July,August,September,October,November,December", "S,M,T,W,T,F,S");
  said.length = 0;
  open(() => page(jsx("input", { type: "time", value: "00:15" }), jsx("input", { type: "time", ...hears }), jsx("input", { type: "date" })), (screen) => {
    expect([shown(screen, 0), shown(screen, 2)]).toEqual(["12:15 AM", "mm/dd/yyyy"]);
    press(screen, KEY_TAB, KEY_TAB);
    write(screen, "9");
    write(screen, "30");
    write(screen, "p");
    expect(shown(screen, 1)).toBe("09:30 PM");
    expect(said.slice(-1)).toEqual(["change 21:30"]);
  });
  portuguese();
});
