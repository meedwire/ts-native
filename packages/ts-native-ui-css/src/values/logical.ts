import "native:string";

// CSS Logical Properties 1, para texto da esquerda para a direita e de cima para baixo: cada nome logico e outra forma de escrever um
// fisico, entao a cascata so conhece os fisicos.
const edges: [string, string][] = [["block-start", "top"], ["block-end", "bottom"], ["inline-start", "left"], ["inline-end", "right"]];
const corners: [string, string][] = [["start-start", "top-left"], ["start-end", "top-right"], ["end-start", "bottom-left"], ["end-end", "bottom-right"]];

// O nome fisico, ou o proprio nome.
export function physicalName(name: string): string {
  if (name.indexOf("inline") < 0 && name.indexOf("block") < 0 && !name.endsWith("-radius")) return name;
  if (name.endsWith("inline-size") && (name.length === 11 || name.length === 15)) return name.slice(0, name.length - 11) + "width";
  if (name.endsWith("block-size") && (name.length === 10 || name.length === 14)) return name.slice(0, name.length - 10) + "height";
  if (name.endsWith("-radius")) {
    for (const [logical, physical] of corners) if (name === "border-" + logical + "-radius") return "border-" + physical + "-radius";
    return name;
  }
  for (const [logical, physical] of edges) {
    const at = name.indexOf("-" + logical);
    if (at < 0) continue;
    const family = name.slice(0, at), rest = name.slice(at + 1 + logical.length);
    if (family === "inset") return rest === "" ? physical : name;
    if (isBoxFamily(family)) return rest === "" ? family + "-" + physical : name;
    if (family === "border") return "border-" + physical + rest;
  }
  return name;
}
function isBoxFamily(name: string): boolean { return name === "margin" || name === "padding" || name === "scroll-margin" || name === "scroll-padding"; }

// Um atalho de dois lados (`margin-inline: 4px 8px`) em duas declaracoes. undefined = nao e um deles.
export function logicalSides(name: string): [string, string] | undefined {
  const across = name.indexOf("-inline"), at = across >= 0 ? across : name.indexOf("-block");
  if (at < 0) return undefined;
  const family = name.slice(0, at), rest = name.slice(at + (across >= 0 ? 7 : 6)), first = across >= 0 ? "left" : "top", second = across >= 0 ? "right" : "bottom";
  if (family === "inset") return rest === "" ? [first, second] : undefined;
  if (isBoxFamily(family)) return rest === "" ? [family + "-" + first, family + "-" + second] : undefined;
  if (family !== "border" || (rest !== "" && rest !== "-width" && rest !== "-style" && rest !== "-color")) return undefined;
  return ["border-" + first + rest, "border-" + second + rest];
}
