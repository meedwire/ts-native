import "native:string";

// A janela de um app nao tem barras que aparecem e somem: a pequena, a grande e a de agora sao a mesma.
export function viewportUnit(unit: string): string {
  if (unit === "vi") return "vw";
  if (unit === "vb") return "vh";
  const first = unit.charAt(0), rest = unit.slice(1);
  if (first !== "d" && first !== "s" && first !== "l") return unit;
  if (rest === "vi") return "vw";
  if (rest === "vb") return "vh";
  return rest === "vw" || rest === "vh" || rest === "vmin" || rest === "vmax" ? rest : unit;
}
