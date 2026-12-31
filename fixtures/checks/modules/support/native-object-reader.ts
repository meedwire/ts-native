import fs from "native:fs";

export const sizeOf = (place: string): number => fs.statSync(place).size;
