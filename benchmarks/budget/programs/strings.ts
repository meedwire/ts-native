import { console } from "native:console";
import "native:string";
let total = 0;
for (let i = 0; i < 60000; i++) {
  const line = `pedido ${i};mesa ${i % 40};ação ok;${i * 3}`;
  const parts = line.split(";");
  total += parts.length + line.indexOf("ação") + line.toUpperCase().length + line.replace("mesa", "balcão").length;
  for (let at = 0; at < line.length; at++) total = (total + line.charCodeAt(at)) % 1000003;
}
console.log(`${total}`);
