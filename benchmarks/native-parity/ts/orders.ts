// Keep in step with ../shared/Orders.kt. orders.test.ts compares both tables.
export interface Order {
  id: number;
  status: string;
  tone: string;
  created: string;
  client: string;
  total: string;
  phone: string;
  payment: string;
  source: string;
  items: string;
  product: string;
}

const STATUS = ["Criado", "Aguardando", "Pago", "Em preparo", "Concluído", "Cancelado"];
const TONE = ["created", "awaiting", "paid", "preparing", "completed", "canceled"];
const SOURCE = ["Balcão", "Aplicativo", "Site", "Telefone"];
const MODE = ["Entrega", "Retirada", "Mesa"];
const FIRST = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fabio", "Gabriela", "Hugo", "Isabela", "Jorge", "Larissa", "Marcos"];
const LAST = ["Almeida", "Barbosa", "Cardoso", "Dias", "Esteves", "Ferreira", "Gomes", "Henriques", "Lima", "Moura"];
const PAYMENT = ["Pix", "Cartão", "Dinheiro"];
const PRODUCT = [
  "Sanduiche artesanal com queijo", "Pizza grande de calabresa", "Combo familia com refrigerante", "Salada da casa",
  "Batata frita com cheddar e bacon", "Suco natural de laranja", "Prato executivo de frango grelhado", "Torta de limao",
];

function pick(values: string[], index: number): string {
  const value = values[index];
  if (value === undefined) throw new Error("Missing table entry");
  return value;
}

function pad(value: number): string {
  return value < 10 ? "0" + value : "" + value;
}

export function order(i: number): Order {
  const s = i % 6;
  const cents = 1500 + (i * 1237) % 28000;
  const count = 1 + i % 5;
  return {
    id: i,
    status: pick(STATUS, s),
    tone: pick(TONE, s),
    created: "21/12/2026 " + pad(i % 24) + ":" + pad((i * 7) % 60),
    client: pick(FIRST, (i * 7) % 12) + " " + pick(LAST, (i * 3) % 10),
    total: "R$ " + Math.floor(cents / 100) + "," + pad(cents % 100),
    phone: "(11) 9" + (1000 + (i * 37) % 9000) + "-" + (1000 + (i * 91) % 9000),
    payment: pick(PAYMENT, i % 3),
    source: pick(SOURCE, i % 4) + " - " + pick(MODE, Math.floor(i / 4) % 3),
    items: count === 1 ? "1 item" : count + " itens",
    product: pick(PRODUCT, (i * 3) % 8),
  };
}

export const orders: Order[] = [];
for (let i = 1; i <= 1000; i++) orders.push(order(i));
