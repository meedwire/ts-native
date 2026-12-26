// fork() with the 'json' IPC channel: the program forks itself; messages both
// ways (one sent before the child listens), connected, a disconnect from the
// child, 'disconnect'/'exit'/'close', and send after disconnect
// (ERR_IPC_CHANNEL_CLOSED). Compared with Node.
import { fork } from "native:child_process";
import process from "native:process";
import { console } from "native:console";
import { format } from "native:util";
import "native:string";

if (process.argv[2] === "child") {
  console.log("child: connected " + process.connected + " env cleared " + (process.env.NODE_CHANNEL_FD === undefined));
  process.on("message", (message: unknown) => {
    const text = format("%j", message);
    if (text.indexOf("bye") >= 0) {
      process.send!({ reply: "leaving" });
      process.disconnect!();
      return;
    }
    process.send!({ echo: message });
  });
} else {
  const child = fork(process.argv[1]!, ["child"]);
  const events: string[] = [];
  child.send({ hello: "first" });
  child.send([1, 2, 3]);
  let replies = 0;
  child.on("message", (message: unknown) => {
    events.push("message " + format("%j", message));
    replies += 1;
    if (replies === 2) child.send({ bye: true });
  });
  child.on("disconnect", () => {
    events.push("disconnect connected=" + child.connected);
    child.send("late", (error: Error | null) => {
      const record = error as (Error & { code?: string }) | null;
      events.push("late send " + (record === null ? "ok" : record.code + " " + record.message));
    });
  });
  child.on("exit", (code: number | null, signal: string | null) => { events.push("exit " + code + " " + signal); });
  child.on("close", (code: number | null) => {
    events.push("close " + code);
    console.log("parent: " + events.join(" | "));
  });
  console.log("parent: connected " + child.connected + " stdio " + child.stdio.length + " channel " + (child.channel !== null));
}
