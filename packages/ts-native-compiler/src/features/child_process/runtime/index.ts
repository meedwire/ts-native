/**
 * native:child_process runtime: spawn/exec/execFile and spawnSync/execSync/
 * execFileSync, woven only when a source imports native:child_process. Follows
 * Node's lib/child_process.js and internal/child_process.js: the child's pipes
 * are AF_UNIX socket pairs read and written through net.Socket (libuv's stdio
 * pipes), 'spawn'/'error' come on the next tick, 'exit' when the loop sees the
 * process end, and 'close' once 'exit' and every readable stdio socket closed.
 * fork() and the IPC channel follow Node's 'json' serialization: one JSON text
 * per line over an AF_UNIX pair whose child end is NODE_CHANNEL_FD.
 *
 * Top-level names carry the __ntsc_cp_ prefix: runtime names are global.
 */
import { EventEmitter } from "native:events";
import { __ntsc_net_Socket, __ntsc_net_adopt_pipe } from "native:net";
import { __ntsc_stream_is_readable } from "native:stream";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import {
  __ntsc_loop_set_child_ref,
  __ntsc_loop_watch_child,
  __ntsc_process_emit_event,
  __ntsc_process_env_clear,
  __ntsc_process_env_pairs,
  __ntsc_process_env_value,
  __ntsc_process_exec_path,
  __ntsc_process_install_ipc,
  __ntsc_process_queue_tick,
  __ntsc_process_set_connected,
} from "native:process";
import { __ntsc_json_parse_api, __ntsc_json_stringify_api } from "native:json";
import { __ntsc_array_push_native, __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api, __ntsc_json_plain_set_property_api } from "native:ts";
import { clearTimeout as __ntsc_cp_clear_timeout, setTimeout as __ntsc_cp_set_timeout } from "native:timers";
import type { NativeTimeout } from "native:timers";
import {
  __NTSC_CP_STDIO_IGNORE,
  __NTSC_CP_STDIO_INHERIT,
  __ntsc_cp_os_close,
  __ntsc_cp_os_errno_code,
  __ntsc_cp_os_kill,
  __ntsc_cp_os_run_sync,
  __ntsc_cp_os_signal_name,
  __ntsc_cp_os_signal_number,
  __ntsc_cp_os_socketpair,
  __ntsc_cp_os_spawn,
  __ntsc_cp_os_wait,
} from "./cp-os.ts";

type __NtscCpListener = (...args: unknown[]) => void;

const __NTSC_CP_MAX_BUFFER = 1048576;

function __ntsc_cp_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

function __ntsc_cp_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_cp_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_cp_set(error, "code", code);
  return error;
}

/** Node's ErrnoException: `syscall CODE`, errno (negative), code, syscall. */
function __ntsc_cp_errno_error(errno: number, syscall: string): Error {
  const code = __ntsc_cp_os_errno_code(-errno);
  const error = new Error(syscall + " " + code);
  __ntsc_cp_set(error, "errno", errno);
  __ntsc_cp_set(error, "code", code);
  __ntsc_cp_set(error, "syscall", syscall);
  return error;
}

// --- arguments -----------------------------------------------------------------------

interface __NtscCpSpawnPlan {
  file: string;
  args: string[];
  argv0: string;
  env: string[];
  cwd: string;
  search: boolean;
}

function __ntsc_cp_string_array(value: unknown, name: string): string[] {
  const out: string[] = [];
  if (value === undefined || value === null) return out;
  if (!Array.isArray(value)) {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" argument must be an instance of Array.");
  }
  const list = value as unknown[];
  let index = 0;
  while (index < list.length) {
    const item = list[index];
    __ntsc_array_push_native(out, typeof item === "string" ? item : "" + item);
    index += 1;
  }
  return out;
}

/** "NAME=value" pairs of options.env, or of process.env when it is not given. */
function __ntsc_cp_env_pairs(env: unknown): string[] {
  if (env === undefined || env === null || typeof env !== "object") {
    const inherited: string[] = __ntsc_process_env_pairs();
    return inherited;
  }
  const keys = __ntsc_json_object_keys_api(env);
  const out: string[] = [];
  let index = 0;
  while (index < keys.length) {
    const value = __ntsc_cp_option(env, keys[index]!);
    if (value !== undefined) __ntsc_array_push_native(out, keys[index]! + "=" + value);
    index += 1;
  }
  return out;
}

/** Node's normalizeSpawnArguments (shell, argv0, env, cwd). */
function __ntsc_cp_plan(file: unknown, argsArg: unknown, options: unknown): __NtscCpSpawnPlan {
  if (typeof file !== "string") {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"file\" argument must be of type string.");
  }
  if (file.byteLength === 0) {
    const error = new TypeError("The argument 'file' cannot be empty. Received ''");
    __ntsc_cp_set(error, "code", "ERR_INVALID_ARG_VALUE");
    throw error;
  }
  let args = __ntsc_cp_string_array(argsArg, "args");
  let command = file;
  const shell = __ntsc_cp_option(options, "shell");
  if (shell === true || (typeof shell === "string" && shell.byteLength > 0)) {
    let line = file;
    let index = 0;
    while (index < args.length) {
      line += " " + args[index]!;
      index += 1;
    }
    command = typeof shell === "string" ? shell : "/bin/sh";
    args = ["-c", line];
  }
  const argv0Option = __ntsc_cp_option(options, "argv0");
  const cwdOption = __ntsc_cp_option(options, "cwd");
  return {
    file: command,
    args,
    argv0: typeof argv0Option === "string" ? argv0Option : command,
    env: __ntsc_cp_env_pairs(__ntsc_cp_option(options, "env")),
    cwd: typeof cwdOption === "string" ? cwdOption : "",
    search: command.byteIndexOf("/") < 0,
  };
}

/** Node's getValidStdio for 'pipe' | 'inherit' | 'ignore' | [modes]: "pipe", "inherit", "ignore" or a fd per slot. */
function __ntsc_cp_stdio_modes(stdio: unknown): unknown[] {
  if (stdio === undefined || stdio === null || stdio === "pipe" || stdio === "overlapped") return ["pipe", "pipe", "pipe"];
  if (stdio === "inherit") return [0, 1, 2];
  if (stdio === "ignore") return ["ignore", "ignore", "ignore"];
  if (!Array.isArray(stdio)) {
    const error = new TypeError("The argument 'stdio' is invalid. Received " + stdio);
    __ntsc_cp_set(error, "code", "ERR_INVALID_ARG_VALUE");
    throw error;
  }
  const list = stdio as unknown[];
  const out: unknown[] = [];
  let index = 0;
  while (index < list.length || index < 3) {
    const entry = index < list.length ? list[index] : undefined;
    if (entry === undefined || entry === null) __ntsc_array_push_native(out, index < 3 ? "pipe" : "ignore");
    else if (entry === "inherit") __ntsc_array_push_native(out, index);
    else if (entry === "ipc") {
      if (out.indexOf("ipc") >= 0) {
        const error = new Error("Child process can have only one IPC pipe");
        __ntsc_cp_set(error, "code", "ERR_IPC_ONE_PIPE");
        throw error;
      }
      __ntsc_array_push_native(out, "ipc");
    } else __ntsc_array_push_native(out, entry);
    index += 1;
  }
  return out;
}

// --- IPC channel ---------------------------------------------------------------------------

/** Node's Control: the channel object of child.channel / process.channel (ref/unref, counted refs). */
class __ntsc_cp_Control extends EventEmitter {
  __ntsc_socket: __ntsc_net_Socket;
  __ntsc_ref_explicit: boolean;

  constructor(socket: __ntsc_net_Socket) {
    super();
    this.__ntsc_socket = socket;
    this.__ntsc_ref_explicit = false;
  }

  ref(): void {
    this.__ntsc_ref_explicit = true;
    this.__ntsc_socket.ref();
  }

  unref(): void {
    this.__ntsc_ref_explicit = true;
    this.__ntsc_socket.unref();
  }

  /** Node's refCounted/unrefCounted: ref'd while the count is above zero, unless ref()/unref() was called. */
  __ntsc_counted(count: number): void {
    if (this.__ntsc_ref_explicit) return;
    if (count > 0) this.__ntsc_socket.ref();
    else this.__ntsc_socket.unref();
  }
}

/** Node's setupChannel with the 'json' serialization: one JSON text per line. */
class __ntsc_cp_Ipc {
  socket: __ntsc_net_Socket;
  control: __ntsc_cp_Control;
  connected: boolean;
  __ntsc_buffered: string;
  __ntsc_pending: unknown[];
  __ntsc_emit: (event: string, args: unknown[]) => void;
  __ntsc_listeners: () => number;
  /** Runs at once on disconnect (connected = false, channel = null). */
  __ntsc_on_disconnecting: () => void;
  /** Counts the channel's close for the parent's 'close' (Node's maybeClose). */
  __ntsc_on_closed: () => void;
  /** The close was counted at EOF, as Node's onread does, before 'disconnect'. */
  __ntsc_close_counted: boolean;

  constructor(socket: __ntsc_net_Socket, emit: (event: string, args: unknown[]) => void, listeners: () => number, onDisconnecting: () => void, onClosed: () => void) {
    this.socket = socket;
    this.control = new __ntsc_cp_Control(socket);
    this.connected = true;
    this.__ntsc_buffered = "";
    this.__ntsc_pending = [];
    this.__ntsc_emit = emit;
    this.__ntsc_listeners = listeners;
    this.__ntsc_on_disconnecting = onDisconnecting;
    this.__ntsc_on_closed = onClosed;
    this.__ntsc_close_counted = false;
    socket.on("data", (chunk: unknown): void => {
      this.__ntsc_buffered += typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
      let newline = this.__ntsc_buffered.byteIndexOf("\n");
      while (newline >= 0) {
        const line = this.__ntsc_buffered.byteSlice(0, newline);
        this.__ntsc_buffered = this.__ntsc_buffered.byteSlice(newline + 1);
        if (line.byteLength > 0) this.__ntsc_dispatch(__ntsc_json_parse_api(line));
        newline = this.__ntsc_buffered.byteIndexOf("\n");
      }
    });
    // EOF on the channel: the other side went away (Node's onread with no buffer).
    socket.on("end", (): void => { this.__ntsc_closed(); });
    socket.on("error", (): void => { this.__ntsc_closed(); });
  }

  /** Node's handleMessage: internal ('NODE_' cmd) or user message, on the next tick. */
  __ntsc_dispatch(message: unknown): void {
    const cmd = __ntsc_cp_option(message, "cmd");
    const internal = typeof cmd === "string" && cmd.startsWith("NODE_");
    __ntsc_process_queue_tick((): void => {
      if (!this.connected && this.__ntsc_listeners() === 0) return;
      if (internal) {
        this.__ntsc_emit("internalMessage", [message]);
      } else if (this.__ntsc_listeners() > 0) {
        this.__ntsc_emit("message", [message, undefined]);
      } else {
        __ntsc_array_push_native(this.__ntsc_pending, message);
      }
    }, []);
  }

  /** Delivers the messages that waited for a 'message' listener, on the next tick. */
  flushSoon(): void {
    __ntsc_process_queue_tick((): void => {
      if (this.__ntsc_listeners() === 0 || this.__ntsc_pending.length === 0) return;
      const messages = this.__ntsc_pending;
      this.__ntsc_pending = [];
      let index = 0;
      while (index < messages.length) {
        this.__ntsc_emit("message", [messages[index], undefined]);
        index += 1;
      }
    }, []);
  }

  /** Node's target._send: the message as one JSON line; the callback on the next tick. */
  send(message: unknown, rest: unknown[]): boolean {
    const callback = __ntsc_cp_callback_of(rest);
    if (!this.connected) {
      const error = new Error("Channel closed");
      __ntsc_cp_set(error, "code", "ERR_IPC_CHANNEL_CLOSED");
      if (callback !== null) __ntsc_process_queue_tick(callback, [error]);
      else __ntsc_process_queue_tick((): void => { this.__ntsc_emit("error", [error]); }, []);
      return false;
    }
    const text = __ntsc_json_stringify_api(message);
    this.socket.write((typeof text === "string" ? text : "null") + "\n");
    if (callback !== null) __ntsc_process_queue_tick(callback, [null]);
    return this.socket.writableLength < 131072;
  }

  /** Node's disconnect/_disconnect: closes the channel, 'disconnect' on the next tick. */
  disconnect(): void {
    if (!this.connected) return;
    this.connected = false;
    this.__ntsc_on_disconnecting();
    __ntsc_process_queue_tick((): void => {
      this.socket.destroy();
      this.__ntsc_emit("disconnect", []);
      if (!this.__ntsc_close_counted) this.__ntsc_on_closed();
    }, []);
  }

  /** Node's onread at EOF: disconnect ('disconnect' on the next tick), and the channel's close counts at once. */
  __ntsc_closed(): void {
    if (!this.connected) return;
    this.disconnect();
    this.__ntsc_close_counted = true;
    this.__ntsc_on_closed();
  }
}

// --- ChildProcess -----------------------------------------------------------------------

class __ntsc_cp_ChildProcess extends EventEmitter {
  pid: number | undefined;
  stdin: __ntsc_net_Socket | null;
  stdout: __ntsc_net_Socket | null;
  stderr: __ntsc_net_Socket | null;
  stdio: (__ntsc_net_Socket | null)[];
  exitCode: number | null;
  signalCode: string | null;
  killed: boolean;
  connected: boolean;
  spawnfile: string | null;
  spawnargs: string[];
  _closesNeeded: number;
  _closesGot: number;
  __ntsc_running: boolean;
  /** The status waitpid returned, held one loop turn so the channel's EOF is read before 'exit' (see __ntsc_reap). */
  __ntsc_status: number[] | null;
  /** The IPC channel (fork, or stdio 'ipc'): Node's Control. */
  channel: __ntsc_cp_Control | null;
  __ntsc_ipc: __ntsc_cp_Ipc | null;

  constructor() {
    super();
    this.pid = undefined;
    this.stdin = null;
    this.stdout = null;
    this.stderr = null;
    this.stdio = [];
    this.exitCode = null;
    this.signalCode = null;
    this.killed = false;
    this.connected = false;
    this.spawnfile = null;
    this.spawnargs = [];
    this._closesNeeded = 1;
    this._closesGot = 0;
    this.__ntsc_running = false;
    this.__ntsc_status = null;
    this.channel = null;
    this.__ntsc_ipc = null;
    // Node: messages that came before a 'message' listener are delivered when one is added.
    this.on("newListener", (event: unknown): void => {
      if (event === "message" && this.__ntsc_ipc !== null) this.__ntsc_ipc.flushSoon();
    });
  }

  /** Node's child.send(message, handle?, options?, callback?). */
  send(message: unknown, ...rest: unknown[]): boolean {
    if (this.__ntsc_ipc === null) {
      const error = new Error("Channel closed");
      __ntsc_cp_set(error, "code", "ERR_IPC_CHANNEL_CLOSED");
      const callback = __ntsc_cp_callback_of(rest);
      if (callback !== null) __ntsc_process_queue_tick(callback, [error]);
      else __ntsc_process_queue_tick((): void => { this.emit("error", error); }, []);
      return false;
    }
    return this.__ntsc_ipc.send(message, rest);
  }

  disconnect(): void {
    if (this.__ntsc_ipc === null || !this.connected) {
      const error = new Error("IPC channel is already disconnected");
      __ntsc_cp_set(error, "code", "ERR_IPC_DISCONNECTED");
      this.emit("error", error);
      return;
    }
    this.__ntsc_ipc.disconnect();
  }

  /** Node's ChildProcess.prototype.spawn over a spawn plan. */
  __ntsc_spawn(plan: __NtscCpSpawnPlan, stdioOption: unknown): void {
    const modes = __ntsc_cp_stdio_modes(stdioOption);
    const ipcIndex = modes.indexOf("ipc");
    if (ipcIndex >= 0) {
      // Node: the child finds its end of the channel by NODE_CHANNEL_FD.
      __ntsc_array_push_native(plan.env, "NODE_CHANNEL_FD=" + ipcIndex);
      __ntsc_array_push_native(plan.env, "NODE_CHANNEL_SERIALIZATION_MODE=json");
    }
    this.spawnfile = plan.file;
    const spawnargs: string[] = [plan.argv0];
    let index = 0;
    while (index < plan.args.length) {
      __ntsc_array_push_native(spawnargs, plan.args[index]!);
      index += 1;
    }
    this.spawnargs = spawnargs;
    const childFds: number[] = [];
    const parentFds: number[] = [];
    index = 0;
    while (index < modes.length) {
      const mode = modes[index];
      if (mode === "pipe" || mode === "ipc") {
        const pair = __ntsc_cp_os_socketpair();
        if (pair.length === 1) {
          this.__ntsc_close_fds(parentFds, childFds);
          throw __ntsc_cp_errno_error(pair[0]!, "spawn");
        }
        __ntsc_array_push_native(parentFds, pair[0]!);
        __ntsc_array_push_native(childFds, pair[1]!);
      } else {
        __ntsc_array_push_native(parentFds, -1);
        __ntsc_array_push_native(childFds, mode === "ignore" ? __NTSC_CP_STDIO_IGNORE : typeof mode === "number" ? (mode === index ? __NTSC_CP_STDIO_INHERIT : mode) : __NTSC_CP_STDIO_IGNORE);
      }
      index += 1;
    }
    const pid = __ntsc_cp_os_spawn(plan.file, spawnargs, plan.env, plan.cwd, childFds, plan.search);
    // The child has its ends; the parent keeps only its own.
    index = 0;
    while (index < childFds.length) {
      if (parentFds[index]! >= 0) __ntsc_cp_os_close(childFds[index]!);
      index += 1;
    }
    if (pid < 0) {
      const errno = pid;
      index = 0;
      while (index < parentFds.length) {
        if (parentFds[index]! >= 0) __ntsc_cp_os_close(parentFds[index]!);
        index += 1;
      }
      // Node: the failure arrives as an exit with the error, on the next tick.
      this.stdio = [];
      index = 0;
      while (index < modes.length) {
        __ntsc_array_push_native(this.stdio, null);
        index += 1;
      }
      __ntsc_process_queue_tick((): void => { this.__ntsc_on_exit(errno, -1); }, []);
      return;
    }
    this.pid = pid;
    this.__ntsc_running = true;
    const sockets: (__ntsc_net_Socket | null)[] = [];
    index = 0;
    while (index < parentFds.length) {
      const fd = parentFds[index]!;
      if (fd < 0) {
        __ntsc_array_push_native(sockets, null);
      } else if (index === ipcIndex) {
        // The channel is not a stdio stream (child.stdio[i] is null), but its close is awaited.
        const channelSocket: __ntsc_net_Socket = __ntsc_net_adopt_pipe(fd, true);
        this._closesNeeded += 1;
        this.__ntsc_setup_channel(channelSocket);
        __ntsc_array_push_native(sockets, null);
      } else {
        // A raw import from another runtime arrives untyped: the declared type keeps the Socket methods.
        const socket: __ntsc_net_Socket = __ntsc_net_adopt_pipe(fd, index > 0);
        if (index > 0) {
          this._closesNeeded += 1;
          socket.on("close", (): void => { __ntsc_cp_maybe_close(this); });
        }
        __ntsc_array_push_native(sockets, socket);
      }
      index += 1;
    }
    this.stdio = sockets;
    this.stdin = sockets.length > 0 ? sockets[0]! : null;
    this.stdout = sockets.length > 1 ? sockets[1]! : null;
    this.stderr = sockets.length > 2 ? sockets[2]! : null;
    __ntsc_loop_watch_child(pid, (): boolean => this.__ntsc_reap());
    __ntsc_process_queue_tick((): void => { this.emit("spawn"); }, []);
  }

  __ntsc_setup_channel(socket: __ntsc_net_Socket): void {
    const ipc = new __ntsc_cp_Ipc(
      socket,
      (event: string, args: unknown[]): void => {
        if (args.length === 1) this.emit(event, args[0]);
        else if (args.length === 2) this.emit(event, args[0], args[1]);
        else this.emit(event);
      },
      (): number => this.listenerCount("message"),
      (): void => {
        this.connected = false;
        this.channel = null;
      },
      (): void => { __ntsc_cp_maybe_close(this); },
    );
    this.__ntsc_ipc = ipc;
    this.channel = ipc.control;
    this.connected = true;
  }

  __ntsc_close_fds(parentFds: number[], childFds: number[]): void {
    let index = 0;
    while (index < parentFds.length) {
      if (parentFds[index]! >= 0) {
        __ntsc_cp_os_close(parentFds[index]!);
        __ntsc_cp_os_close(childFds[index]!);
      }
      index += 1;
    }
  }

  /**
   * The loop saw the process end (or polls it): collect the status.
   * Order invariant: 'disconnect' (the channel's EOF) comes before 'exit', and
   * 'close' after both. A child closes its channel before it exits, so the EOF
   * is already in the kernel when waitpid reaps it, but the loop may not have
   * read it yet (a poll that raced the exit). Reaping with the channel still
   * open therefore holds the status for one more turn, whose I/O reads the EOF
   * first; only a channel someone else keeps open (a grandchild) is not awaited.
   */
  __ntsc_reap(): boolean {
    if (!this.__ntsc_running || this.pid === undefined) return true;
    let status = this.__ntsc_status;
    if (status === null) {
      status = __ntsc_cp_os_wait(this.pid, false);
      if (status.length === 0) return false;
      if (this.__ntsc_ipc !== null && this.__ntsc_ipc.connected) {
        this.__ntsc_status = status;
        return false;
      }
    }
    this.__ntsc_running = false;
    this.__ntsc_on_exit(status[0]!, status[1]!);
    return true;
  }

  /** Node's _handle.onexit: `code` < 0 is a spawn error (a negative errno). */
  __ntsc_on_exit(code: number, signal: number): void {
    const signalName = signal > 0 ? __ntsc_cp_os_signal_name(signal) : "";
    if (signalName.byteLength > 0) this.signalCode = signalName;
    else this.exitCode = code;
    if (this.stdin !== null) this.stdin.destroy();
    if (code < 0 && signal < 0) {
      const syscall = this.spawnfile !== null ? "spawn " + this.spawnfile : "spawn";
      const error = __ntsc_cp_errno_error(code, syscall);
      if (this.spawnfile !== null) __ntsc_cp_set(error, "path", this.spawnfile);
      __ntsc_cp_set(error, "spawnargs", this.spawnargs.slice(1));
      this.emit("error", error);
    } else {
      this.emit("exit", this.exitCode, this.signalCode);
    }
    // Node's flushStdio: untouched readable streams are resumed so they reach EOF.
    __ntsc_process_queue_tick((): void => {
      let index = 0;
      while (index < this.stdio.length) {
        const stream = this.stdio[index];
        // Node: `if (!stream.readable) continue; stream.resume()`. The getter of
        // another runtime's class reads as a field here: __ntsc_stream_is_readable asks it.
        if (stream !== null && stream !== undefined && index > 0 && __ntsc_stream_is_readable(stream)) stream.resume();
        index += 1;
      }
    }, []);
    __ntsc_cp_maybe_close(this);
  }

  kill(sig?: unknown): boolean {
    let signal = 15;
    if (sig === 0) signal = 0;
    else if (typeof sig === "number") signal = sig;
    else if (typeof sig === "string") {
      signal = __ntsc_cp_os_signal_number(sig);
      if (signal < 0) {
        const error = new TypeError("Unknown signal: " + sig);
        __ntsc_cp_set(error, "code", "ERR_UNKNOWN_SIGNAL");
        throw error;
      }
    }
    if (!this.__ntsc_running || this.pid === undefined) return false;
    const result = __ntsc_cp_os_kill(this.pid, signal);
    if (result === 0) {
      this.killed = true;
      return true;
    }
    const code = __ntsc_cp_os_errno_code(-result);
    // ESRCH: already dead. EINVAL: the platform has no such signal.
    if (code === "EINVAL") throw __ntsc_cp_errno_error(result, "kill");
    if (code !== "ESRCH") this.emit("error", __ntsc_cp_errno_error(result, "kill"));
    return false;
  }

  ref(): void {
    if (this.__ntsc_running && this.pid !== undefined) __ntsc_loop_set_child_ref(this.pid, true);
  }

  unref(): void {
    if (this.__ntsc_running && this.pid !== undefined) __ntsc_loop_set_child_ref(this.pid, false);
  }
}

function __ntsc_cp_maybe_close(child: __ntsc_cp_ChildProcess): void {
  child._closesGot += 1;
  if (child._closesGot === child._closesNeeded) child.emit("close", child.exitCode, child.signalCode);
}

/** spawn(file, args?, options?) */
function __ntsc_cp_spawn(file: unknown, argsOrOptions?: unknown, optionsArg?: unknown): __ntsc_cp_ChildProcess {
  const args = Array.isArray(argsOrOptions) ? argsOrOptions : undefined;
  const options = Array.isArray(argsOrOptions) ? optionsArg : argsOrOptions;
  const plan = __ntsc_cp_plan(file, args, options);
  const child = new __ntsc_cp_ChildProcess();
  child.__ntsc_spawn(plan, __ntsc_cp_option(options, "stdio"));
  return child;
}

// --- exec / execFile ---------------------------------------------------------------------

/** Node's execFile: buffers stdout/stderr and calls back with (error, stdout, stderr). */
function __ntsc_cp_exec_file_with(file: string, args: string[], options: unknown, callback: __NtscCpListener | null, shell: boolean): __ntsc_cp_ChildProcess {
  const encodingOption = __ntsc_cp_option(options, "encoding");
  const encoding = encodingOption === "buffer" || encodingOption === null ? null : typeof encodingOption === "string" ? encodingOption : "utf8";
  const timeoutOption = __ntsc_cp_option(options, "timeout");
  const timeout = typeof timeoutOption === "number" ? timeoutOption : 0;
  const maxBufferOption = __ntsc_cp_option(options, "maxBuffer");
  const maxBuffer = typeof maxBufferOption === "number" ? maxBufferOption : __NTSC_CP_MAX_BUFFER;
  const killSignalOption = __ntsc_cp_option(options, "killSignal");
  const killSignal = killSignalOption === undefined ? "SIGTERM" : killSignalOption;
  const spawnOptions = {
    cwd: __ntsc_cp_option(options, "cwd"),
    env: __ntsc_cp_option(options, "env"),
    shell: shell ? (typeof __ntsc_cp_option(options, "shell") === "string" ? __ntsc_cp_option(options, "shell") : true) : __ntsc_cp_option(options, "shell"),
  };
  const child = __ntsc_cp_spawn(file, args, spawnOptions);
  let stdoutBytes = "";
  let stderrBytes = "";
  let killedByUs = false;
  let exited = false;
  let failure: unknown = null;
  let timer: NativeTimeout | null = null;
  let cmd = file;
  const text = (bytes: string): unknown => {
    const buffer: __ntsc_buffer_Buffer = __ntsc_buffer_from_byte_string(bytes);
    return encoding === null ? buffer : buffer.toString(encoding);
  };
  const exithandler = (code?: unknown, signal?: unknown): void => {
    if (exited) return;
    exited = true;
    if (timer !== null) {
      __ntsc_cp_clear_timeout(timer);
      timer = null;
    }
    if (callback === null) return;
    const stdout = text(stdoutBytes);
    const stderr = text(stderrBytes);
    if (failure === null && code === 0 && signal === null) {
      callback(null, stdout, stderr);
      return;
    }
    if (!shell && args.length > 0) {
      let index = 0;
      while (index < args.length) {
        cmd += " " + args[index]!;
        index += 1;
      }
    }
    if (failure === null) {
      const error = new Error("Command failed: " + cmd + "\n" + (typeof stderr === "string" ? stderr : __ntsc_buffer_byte_string(stderr as Uint8Array)));
      __ntsc_cp_set(error, "code", typeof code === "number" && code < 0 ? __ntsc_cp_os_errno_code(-code) : code);
      __ntsc_cp_set(error, "killed", child.killed || killedByUs);
      __ntsc_cp_set(error, "signal", signal);
      failure = error;
    }
    __ntsc_cp_set(failure, "cmd", cmd);
    callback(failure, stdout, stderr);
  };
  const errorhandler = (error: unknown): void => {
    failure = error;
    if (child.stdout !== null) child.stdout.destroy();
    if (child.stderr !== null) child.stderr.destroy();
    exithandler();
  };
  const overflow = (name: string): void => {
    const error = new RangeError(name + " maxBuffer length exceeded");
    __ntsc_cp_set(error, "code", "ERR_CHILD_PROCESS_STDIO_MAXBUFFER");
    failure = error;
    killedByUs = true;
    try {
      child.kill(killSignal);
    } catch (killError) {
      failure = killError;
    }
  };
  if (timeout > 0) {
    timer = __ntsc_cp_set_timeout((): void => {
      timer = null;
      if (child.stdout !== null) child.stdout.destroy();
      if (child.stderr !== null) child.stderr.destroy();
      killedByUs = true;
      try {
        child.kill(killSignal);
      } catch (killError) {
        failure = killError;
        exithandler();
      }
    }, timeout);
  }
  if (child.stdout !== null) {
    child.stdout.on("data", (chunk: unknown): void => {
      const bytes: string = typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
      if (stdoutBytes.byteLength + bytes.byteLength > maxBuffer) {
        stdoutBytes += bytes.byteSlice(0, maxBuffer - stdoutBytes.byteLength);
        overflow("stdout");
      } else stdoutBytes += bytes;
    });
  }
  if (child.stderr !== null) {
    child.stderr.on("data", (chunk: unknown): void => {
      const bytes: string = typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
      if (stderrBytes.byteLength + bytes.byteLength > maxBuffer) {
        stderrBytes += bytes.byteSlice(0, maxBuffer - stderrBytes.byteLength);
        overflow("stderr");
      } else stderrBytes += bytes;
    });
  }
  child.addListener("close", exithandler);
  child.addListener("error", errorhandler);
  return child;
}

function __ntsc_cp_callback_of(values: unknown[]): __NtscCpListener | null {
  const last = values.length > 0 ? values[values.length - 1] : undefined;
  return typeof last === "function" ? last as __NtscCpListener : null;
}

/** exec(command, options?, callback?): the command through /bin/sh -c. */
function __ntsc_cp_exec(command: unknown, ...rest: unknown[]): __ntsc_cp_ChildProcess {
  const callback = __ntsc_cp_callback_of(rest);
  const options = rest.length > 0 && typeof rest[0] !== "function" ? rest[0] : undefined;
  if (typeof command !== "string") {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"command\" argument must be of type string.");
  }
  return __ntsc_cp_exec_file_with(command, [], options, callback, true);
}

/** execFile(file, args?, options?, callback?) */
function __ntsc_cp_execFile(file: unknown, ...rest: unknown[]): __ntsc_cp_ChildProcess {
  const callback = __ntsc_cp_callback_of(rest);
  let args: string[] = [];
  let options: unknown = undefined;
  let index = 0;
  if (index < rest.length && Array.isArray(rest[index])) {
    args = __ntsc_cp_string_array(rest[index], "args");
    index += 1;
  }
  if (index < rest.length && typeof rest[index] !== "function") options = rest[index];
  if (typeof file !== "string") {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"file\" argument must be of type string.");
  }
  return __ntsc_cp_exec_file_with(file, args, options, callback, false);
}

// --- synchronous --------------------------------------------------------------------------

interface __NtscCpSyncResult {
  pid: number;
  output: unknown[] | null;
  stdout: unknown;
  stderr: unknown;
  status: number | null;
  signal: string | null;
  error?: Error;
}

/** Node's spawnSync: { pid, output, stdout, stderr, status, signal, error? }. */
function __ntsc_cp_spawnSync(file: unknown, argsOrOptions?: unknown, optionsArg?: unknown): __NtscCpSyncResult {
  const args = Array.isArray(argsOrOptions) ? argsOrOptions : undefined;
  const options = Array.isArray(argsOrOptions) ? optionsArg : argsOrOptions;
  const plan = __ntsc_cp_plan(file, args, options);
  const modes = __ntsc_cp_stdio_modes(__ntsc_cp_option(options, "stdio"));
  const childModes: number[] = [];
  let index = 0;
  while (index < 3) {
    const mode = modes[index];
    __ntsc_array_push_native(childModes, mode === "pipe" ? 0 : mode === "ignore" ? __NTSC_CP_STDIO_IGNORE : typeof mode === "number" && mode !== index ? mode : __NTSC_CP_STDIO_INHERIT);
    index += 1;
  }
  const inputOption = __ntsc_cp_option(options, "input");
  const input = inputOption === undefined || inputOption === null ? "" : __ntsc_cp_data_bytes(inputOption);
  const timeoutOption = __ntsc_cp_option(options, "timeout");
  const killSignalOption = __ntsc_cp_option(options, "killSignal");
  const killSignal = typeof killSignalOption === "number" ? killSignalOption : __ntsc_cp_os_signal_number(typeof killSignalOption === "string" ? killSignalOption : "SIGTERM");
  const spawnargs: string[] = [plan.argv0];
  index = 0;
  while (index < plan.args.length) {
    __ntsc_array_push_native(spawnargs, plan.args[index]!);
    index += 1;
  }
  // [pid, status, signal, timedOut, stdout, stderr]; pid < 0 is a spawn errno.
  const run = __ntsc_cp_os_run_sync(plan.file, spawnargs, plan.env, plan.cwd, childModes, plan.search, input, typeof timeoutOption === "number" ? timeoutOption : 0, killSignal);
  const pid = run.pid;
  const encodingOption = __ntsc_cp_option(options, "encoding");
  const encoding = typeof encodingOption === "string" && encodingOption !== "buffer" ? encodingOption : null;
  const wrap = (bytes: string, piped: boolean): unknown => {
    if (!piped) return null;
    const buffer: __ntsc_buffer_Buffer = __ntsc_buffer_from_byte_string(bytes);
    return encoding === null ? buffer : buffer.toString(encoding);
  };
  if (pid < 0) {
    const error = __ntsc_cp_errno_error(pid, "spawnSync " + plan.file);
    __ntsc_cp_set(error, "path", plan.file);
    __ntsc_cp_set(error, "spawnargs", spawnargs.slice(1));
    return { pid: 0, output: null, stdout: null, stderr: null, status: null, signal: null, error };
  }
  const stdout = wrap(run.stdout, childModes[1] === 0);
  const stderr = wrap(run.stderr, childModes[2] === 0);
  const signalName = run.signal > 0 ? __ntsc_cp_os_signal_name(run.signal) : "";
  const result: __NtscCpSyncResult = {
    pid,
    output: [null, stdout, stderr],
    stdout,
    stderr,
    status: signalName.byteLength > 0 ? null : run.status,
    signal: signalName.byteLength > 0 ? signalName : null,
  };
  if (run.timedOut) {
    const error = __ntsc_cp_errno_error(-60, "spawnSync " + plan.file);
    __ntsc_cp_set(error, "code", "ETIMEDOUT");
    error.message = "spawnSync " + plan.file + " ETIMEDOUT";
    __ntsc_cp_set(error, "path", plan.file);
    __ntsc_cp_set(error, "spawnargs", spawnargs.slice(1));
    result.error = error;
  }
  return result;
}

function __ntsc_cp_data_bytes(data: unknown): string {
  if (typeof data === "string") return data;
  if (data instanceof Uint8Array) return __ntsc_buffer_byte_string(data);
  return "" + data;
}

/** Node's checkExecSyncError: the error to throw for a failed synchronous run, or null. */
function __ntsc_cp_exec_sync_error(result: __NtscCpSyncResult, cmd: string): Error | null {
  let error: Error | null = null;
  if (result.error !== undefined) {
    error = result.error;
  } else if (result.status !== 0) {
    let message = "Command failed: " + cmd;
    const stderr = result.stderr;
    const stderrText: string = typeof stderr === "string" ? stderr : stderr instanceof Uint8Array ? __ntsc_buffer_byte_string(stderr) : "";
    if (stderrText.byteLength > 0) message += "\n" + stderrText;
    error = new Error(message);
  }
  if (error !== null) {
    __ntsc_cp_set(error, "status", result.status);
    __ntsc_cp_set(error, "signal", result.signal);
    __ntsc_cp_set(error, "output", result.output);
    __ntsc_cp_set(error, "pid", result.pid);
    __ntsc_cp_set(error, "stdout", result.stdout);
    __ntsc_cp_set(error, "stderr", result.stderr);
  }
  return error;
}

/** execSync(command, options?): stdout, or throws. stderr is inherited unless options.stdio says otherwise. */
function __ntsc_cp_execSync(command: unknown, options?: unknown): unknown {
  if (typeof command !== "string") {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"command\" argument must be of type string.");
  }
  const stdio = __ntsc_cp_option(options, "stdio");
  const result = __ntsc_cp_spawnSync(command, [], {
    shell: typeof __ntsc_cp_option(options, "shell") === "string" ? __ntsc_cp_option(options, "shell") : true,
    cwd: __ntsc_cp_option(options, "cwd"),
    env: __ntsc_cp_option(options, "env"),
    input: __ntsc_cp_option(options, "input"),
    timeout: __ntsc_cp_option(options, "timeout"),
    killSignal: __ntsc_cp_option(options, "killSignal"),
    encoding: __ntsc_cp_option(options, "encoding"),
    stdio: stdio === undefined ? ["pipe", "pipe", "inherit"] : stdio,
  });
  const error = __ntsc_cp_exec_sync_error(result, command);
  if (error !== null) throw error;
  return result.stdout;
}

/** execFileSync(file, args?, options?): stdout, or throws. */
function __ntsc_cp_execFileSync(file: unknown, argsOrOptions?: unknown, optionsArg?: unknown): unknown {
  const args = Array.isArray(argsOrOptions) ? __ntsc_cp_string_array(argsOrOptions, "args") : [];
  const options = Array.isArray(argsOrOptions) ? optionsArg : argsOrOptions;
  const stdio = __ntsc_cp_option(options, "stdio");
  const result = __ntsc_cp_spawnSync(file, args, {
    cwd: __ntsc_cp_option(options, "cwd"),
    env: __ntsc_cp_option(options, "env"),
    input: __ntsc_cp_option(options, "input"),
    timeout: __ntsc_cp_option(options, "timeout"),
    killSignal: __ntsc_cp_option(options, "killSignal"),
    encoding: __ntsc_cp_option(options, "encoding"),
    shell: __ntsc_cp_option(options, "shell"),
    stdio: stdio === undefined ? ["pipe", "pipe", "inherit"] : stdio,
  });
  let cmd = typeof file === "string" ? file : "";
  let index = 0;
  while (index < args.length) {
    cmd += " " + args[index]!;
    index += 1;
  }
  const error = __ntsc_cp_exec_sync_error(result, cmd);
  if (error !== null) throw error;
  return result.stdout;
}

/** Node's fork: execPath with [modulePath, ...args] and an IPC channel (stdio 'ipc'). */
function __ntsc_cp_fork(modulePath: unknown, argsOrOptions?: unknown, optionsArg?: unknown): __ntsc_cp_ChildProcess {
  if (typeof modulePath !== "string") {
    throw __ntsc_cp_type_error("ERR_INVALID_ARG_TYPE", "The \"modulePath\" argument must be of type string or an instance of URL.");
  }
  const options = Array.isArray(argsOrOptions) ? optionsArg : argsOrOptions;
  const args = [modulePath];
  const extra = Array.isArray(argsOrOptions) ? __ntsc_cp_string_array(argsOrOptions, "args") : [];
  let index = 0;
  while (index < extra.length) {
    __ntsc_array_push_native(args, extra[index]!);
    index += 1;
  }
  const execPathOption = __ntsc_cp_option(options, "execPath");
  const execPath: string = typeof execPathOption === "string" ? execPathOption : __ntsc_process_exec_path();
  const stdioOption = __ntsc_cp_option(options, "stdio");
  let stdio: unknown = stdioOption;
  if (typeof stdioOption === "string") stdio = [stdioOption, stdioOption, stdioOption, "ipc"];
  else if (!Array.isArray(stdioOption)) {
    const mode = __ntsc_cp_option(options, "silent") === true ? "pipe" : "inherit";
    stdio = [mode, mode, mode, "ipc"];
  } else if ((stdioOption as unknown[]).indexOf("ipc") < 0) {
    const error = new Error("Forked processes must have an IPC channel, missing value 'ipc' in options.stdio");
    __ntsc_cp_set(error, "code", "ERR_CHILD_PROCESS_IPC_REQUIRED");
    throw error;
  }
  return __ntsc_cp_spawn(execPath, args, {
    cwd: __ntsc_cp_option(options, "cwd"),
    env: __ntsc_cp_option(options, "env"),
    argv0: __ntsc_cp_option(options, "argv0"),
    stdio,
  });
}

/**
 * Node's _forkChild: a program started with NODE_CHANNEL_FD gets
 * process.send/disconnect/connected/channel. Called by native:process's ready
 * hook, while the runtimes are still being set up: only the process object is
 * touched here, and the channel's socket opens at its first use (a send, a
 * 'message'/'disconnect' listener, ref/unref), from the program's own code.
 */
function __ntsc_cp_fork_child(): void {
  const fdText: string | undefined = __ntsc_process_env_value("NODE_CHANNEL_FD");
  if (fdText === undefined || fdText.byteLength === 0) return;
  let fd = 0;
  let index = 0;
  while (index < fdText.byteLength) {
    const digit = fdText.byteAt(index) - 48;
    if (digit < 0 || digit > 9) return;
    fd = fd * 10 + digit;
    index += 1;
  }
  __ntsc_process_env_clear("NODE_CHANNEL_FD");
  __ntsc_process_env_clear("NODE_CHANNEL_SERIALIZATION_MODE");
  const child = new __ntsc_cp_ForkChild(fd);
  __ntsc_process_install_ipc(
    (...args: unknown[]): boolean => child.open().send(args.length > 0 ? args[0] : undefined, args.slice(1)),
    (): void => { child.disconnect(); },
    child.channel,
    (count: number): void => { child.listeners(count); },
  );
}

/** A forked child's side of the channel, opened lazily. */
class __ntsc_cp_ForkChild {
  fd: number;
  ipc: __ntsc_cp_Ipc | null;
  listening: number;
  channel: __ntsc_cp_ChildChannel;

  constructor(fd: number) {
    this.fd = fd;
    this.ipc = null;
    this.listening = 0;
    this.channel = new __ntsc_cp_ChildChannel(this);
  }

  open(): __ntsc_cp_Ipc {
    const existing = this.ipc;
    if (existing !== null) return existing;
    const socket: __ntsc_net_Socket = __ntsc_net_adopt_pipe(this.fd, true);
    // Unref'd until 'message' or 'disconnect' listeners exist (Node's _forkChild).
    socket.unref();
    const ipc = new __ntsc_cp_Ipc(
      socket,
      (event: string, args: unknown[]): void => { __ntsc_process_emit_event(event, args); },
      (): number => this.listening,
      (): void => { __ntsc_process_set_connected(false); },
      (): void => {},
    );
    this.ipc = ipc;
    ipc.control.__ntsc_counted(this.listening);
    if (this.channel.__ntsc_ref_state !== 0) {
      if (this.channel.__ntsc_ref_state > 0) ipc.control.ref();
      else ipc.control.unref();
    }
    return ipc;
  }

  listeners(count: number): void {
    const grew = count > this.listening;
    this.listening = count;
    if (count === 0 && this.ipc === null) return;
    const ipc = this.open();
    ipc.control.__ntsc_counted(count);
    if (grew) ipc.flushSoon();
  }

  disconnect(): void {
    const ipc = this.open();
    if (!ipc.connected) {
      const error = new Error("IPC channel is already disconnected");
      __ntsc_cp_set(error, "code", "ERR_IPC_DISCONNECTED");
      __ntsc_process_emit_event("error", [error]);
      return;
    }
    ipc.disconnect();
  }
}

/** process.channel in a forked child: ref/unref reach the channel once it is open. */
class __ntsc_cp_ChildChannel {
  __ntsc_owner: __ntsc_cp_ForkChild;
  /** 1 after ref(), -1 after unref(), 0 when neither was called. */
  __ntsc_ref_state: number;

  constructor(owner: __ntsc_cp_ForkChild) {
    this.__ntsc_owner = owner;
    this.__ntsc_ref_state = 0;
  }

  ref(): void {
    this.__ntsc_ref_state = 1;
    const ipc = this.__ntsc_owner.ipc;
    if (ipc !== null) ipc.control.ref();
  }

  unref(): void {
    this.__ntsc_ref_state = -1;
    const ipc = this.__ntsc_owner.ipc;
    if (ipc !== null) ipc.control.unref();
  }
}

const __ntsc_cp = {
  ChildProcess: __ntsc_cp_ChildProcess,
  fork: __ntsc_cp_fork,
  spawn: __ntsc_cp_spawn,
  exec: __ntsc_cp_exec,
  execFile: __ntsc_cp_execFile,
  spawnSync: __ntsc_cp_spawnSync,
  execSync: __ntsc_cp_execSync,
  execFileSync: __ntsc_cp_execFileSync,
};

export {
  __ntsc_cp_ChildProcess as ChildProcess,
  __ntsc_cp_fork as fork,
  __ntsc_cp_spawn as spawn,
  __ntsc_cp_exec as exec,
  __ntsc_cp_execFile as execFile,
  __ntsc_cp_spawnSync as spawnSync,
  __ntsc_cp_execSync as execSync,
  __ntsc_cp_execFileSync as execFileSync,
};
export default __ntsc_cp;
