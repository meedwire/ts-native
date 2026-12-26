import type { DefaultParsedValues } from "../types";
import { tagDefaultValues } from "./tag-defaults";

// Só o que a folha de UA declara para a tag, sem os valores iniciais. `undefined` = a tag não tem padrão próprio.
export function getTagUaValues(tagName: string): DefaultParsedValues | undefined {
  for (const group of tagDefaultValues) if (group.tagName === tagName) return group.values;
  return undefined;
}
