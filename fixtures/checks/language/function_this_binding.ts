import { console } from "native:console";

// `this` outside classes, with JavaScript's binding rules: a method call binds
// the receiver, a plain call binds undefined, `fn.call(t, ...)` binds `t`, and an
// arrow keeps the `this` of the function around it. Checked line by line against Node.

interface Counter {
  n: number;
  twice(): number;
  later(): () => number;
}

const counter: Counter = {
  n: 21,
  twice(): number {
    return this.n * 2;
  },
  later(): () => number {
    return (): number => this.n + 1;
  },
};
console.log("method " + counter.twice());
console.log("arrow keeps this " + counter.later()());

function isUnbound(this: unknown): boolean {
  return this === undefined;
}
console.log("plain call this undefined " + isUnbound());

interface Server {
  port: number;
}
function describe(this: Server, prefix: string, suffix: string): string {
  return prefix + this.port + suffix;
}
const server: Server = { port: 8080 };
console.log("call " + describe.call(server, "[", "]"));

function invoke(target: Server, callback: (this: Server) => number): number {
  return callback.call(target);
}
console.log("callback this " + invoke({ port: 42 }, function (this: Server): number {
  return this.port + 1;
}));

const detached = counter.twice;
const other: Counter = { n: 5, twice: detached, later: counter.later };
console.log("borrowed method " + other.twice());

function outer(this: Server): number {
  const inner = (): number => this.port * 10;
  return inner();
}
console.log("nested arrow " + outer.call({ port: 7 }));

const holder = {
  value: 3,
  get(): number {
    const self = this;
    return self.value;
  },
};
console.log("alias this " + holder.get());

class Box {
  size = 4;
  measure(): number {
    const run = function (this: { size: number }): number {
      return this.size;
    };
    return run.call({ size: this.size + 1 });
  }
}
console.log("function inside class method " + new Box().measure());
console.log("THIS_BINDING_DONE");
