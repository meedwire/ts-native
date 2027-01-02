// Sem try e sem outro tipo embutido no programa.
import { console } from "native:console";
import { Date } from "native:date";

function dia(data: { getDate(): number }) {
  return data.getDate();
}

function ano<T extends Pick<Date, "getFullYear" | "getTime">>(data: T): number {
  return data.getFullYear() + data.getTime() * 0;
}

class Agenda {
  constructor(readonly quando: { getMonth(): number }) {}
  mes(): number { return this.quando.getMonth() + 1; }
}

const data = new Date(2026, 4, 17);
console.log("dia: " + String(dia(data)));
console.log("ano: " + String(ano(data)));
console.log("mes: " + String(new Agenda(data).mes()));
console.log("objeto: " + String(dia({ getDate: () => 3 })));
