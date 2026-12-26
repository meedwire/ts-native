// Port of test/parallel/test-http-client-read-in-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { console } from "native:console";
import process from "native:process";
import "native:string";
import type { Socket } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import http from "native:http";

class Agent extends http.Agent {
  createConnection() {
    const socket = new net.Socket();

    socket.on('error', function() {
      socket.push('HTTP/1.1 200\r\n\r\n');
    });

    let onNewListener: { (name: string): void; (...args: never[]): void; };
    socket.on('newListener', onNewListener = (name: string) => {
      if (name !== 'error')
        return;
      socket.removeListener('newListener', onNewListener);

      // Let other listeners to be set up too
      process.nextTick(() => {
        this.breakSocket(socket);
      });
    });

    return socket;
  }

  breakSocket(socket: Socket) {
    socket.emit('error', new Error('Intentional error'));
  }
}

const agent = new Agent();

http.request({
  agent
}).once('error', function(this: import("native:http").ClientRequest) {
  console.log('ignore');
  this.on('data', common.mustNotCall());
});
