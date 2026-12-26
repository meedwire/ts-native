// Flags: --experimental-eventsource
// EventSource against a server this program opens on its own machine: the fields of the stream in every line end,
// cut anywhere, the id that the next connection tells, and the answers that end it.
import { console } from "native:console";
import "native:string";
import http from "native:http";
import { setTimeout } from "native:timers";

let visits = 0;
const server = http.createServer((request, response) => {
  const url = request.url ?? "";
  if (url === "/events") {
    visits += 1;
    console.log("visit", visits, request.headers["accept"], `${request.headers["last-event-id"]}`);
    if (visits > 2) {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    const parts = visits === 1
      ? ["\uFEFFretry: 30\n\n", ": a comment\ndata: ol", "á\ndata\ndata:  two\r", "\n\r\nevent: named\rid: 7\rdata: x\r\r", "data: a", "\n\nid: 8\nnothing: 1\n\n", "data: lost"]
      : ["data: again\n\n"];
    const next = (index: number): void => {
      if (index === parts.length) {
        response.end();
        return;
      }
      response.write(parts[index]!);
      setTimeout(() => { next(index + 1); }, 10);
    };
    next(0);
  } else if (url === "/text") {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("data: x\n\n");
  } else {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write("data: 1\n\n");
  }
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  const base = `http://127.0.0.1:${address !== null && typeof address === "object" ? address.port : 0}`;
  try {
    new EventSource("nada");
  } catch (error) {
    console.log(error instanceof DOMException ? error.name : "another error");
  }
  const source = new EventSource(`${base}/events`);
  console.log(source.readyState, source.url === `${base}/events`, source.withCredentials, EventSource.CLOSED);
  const show = (event: MessageEvent<string>): void => {
    console.log(event.type, lines(event.data), `[${event.lastEventId}]`, event.origin === base);
  };
  source.onopen = (event) => { console.log(event.type, source.readyState); };
  source.onmessage = show;
  source.addEventListener("named", show);
  source.onerror = (event) => {
    console.log(event.type, source.readyState);
    if (source.readyState === EventSource.CLOSED) other();
  };
  const other = (): void => {
    const wrong = new EventSource(`${base}/text`);
    wrong.onerror = () => {
      console.log("wrong type", wrong.readyState);
      const short = new EventSource(`${base}/short`);
      short.onmessage = (event) => {
        console.log("short", event.data);
        short.close();
        console.log("closed", short.readyState);
        setTimeout(() => {
          server.close();
          server.closeAllConnections();
        }, 50);
      };
    };
  };
});

function lines(text: string): string {
  return text.split("\n").join("|");
}
