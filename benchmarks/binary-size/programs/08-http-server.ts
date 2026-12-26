import { console } from "native:console";
import http from "native:http";
const server = http.createServer((_request, response) => { response.end("olá"); });
server.listen(0, () => { console.log("ouvindo"); server.close(); });
