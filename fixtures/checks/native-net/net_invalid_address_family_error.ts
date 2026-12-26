import { console } from "native:console";
import net from "native:net";

// A custom lookup answering an invalid family: the 'error' is ERR_INVALID_ADDRESS_FAMILY with host and port properties.
const socket = net.connect({
  host: "localhost",
  port: 0,
  lookup: (_host, options, callback) => {
    if (options.all) callback(null, [{ address: "127.0.0.1", family: 100 }]);
    else callback(null, "127.0.0.1", 100);
  },
});
socket.on("error", (error: Error & { code?: string; host?: string; port?: number }) => {
  console.log(error.name + " " + error.code + " " + error.host + " " + error.port + " " + error.message);
});
