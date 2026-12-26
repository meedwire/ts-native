// Janela Win32 pelo user32 (FFI por nome, ligado na compilacao): criar, bombear mensagens, medir a area cliente.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import { win32Scratch } from "./memory.ts";

const windowUser = foreign.lib("user32");
const windowCreate = windowUser.fn<(exStyle: u32, className: ptr, title: ptr, style: u32, x: i32, y: i32, w: i32, h: i32, parent: ptr, menu: ptr, instance: ptr, param: ptr) => ptr>("CreateWindowExW");
const windowDestroy = windowUser.fn<(hwnd: ptr) => i32>("DestroyWindow");
const windowPeek = windowUser.fn<(msg: ptr, hwnd: ptr, min: u32, max: u32, remove: u32) => i32>("PeekMessageW");
const windowTranslate = windowUser.fn<(msg: ptr) => i32>("TranslateMessage");
const windowDispatch = windowUser.fn<(msg: ptr) => ptr>("DispatchMessageW");
const windowClientRect = windowUser.fn<(hwnd: ptr, rect: ptr) => i32>("GetClientRect");
const windowDpiContext = windowUser.fn<(context: ptr) => i32>("SetProcessDpiAwarenessContext");
const windowDpiForWindow = windowUser.fn<(hwnd: ptr) => u32>("GetDpiForWindow");

const WINDOW_MESSAGE_BYTES = 48;
const WINDOW_PM_REMOVE = 1;
/** WS_OVERLAPPEDWINDOW | WS_VISIBLE */
export const WIN32_STYLE_VISIBLE_OVERLAPPED = 0x10cf0000;
/** DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4). */
const WINDOW_PER_MONITOR_V2 = -4;

/** UTF-16 terminado em zero em memoria da arena (`0` se a arena esgotou). */
export function win32WideString(text: string): usize {
  const address = win32Scratch((text.length + 1) * 2);
  if (address === 0) return 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    mem.writeU8(address, i * 2, code & 0xff);
    mem.writeU8(address, i * 2 + 1, code >> 8);
  }
  return address;
}

/** Faz o processo enxergar pixels fisicos por monitor (chame antes de criar janelas). */
export function win32EnablePerMonitorDpi(): boolean {
  return windowDpiContext(WINDOW_PER_MONITOR_V2) !== 0;
}

/** HWND novo (0 quando o sistema recusa). `className` e uma classe ja registrada ("Static" para so mostrar pixels). */
export function win32CreateWindow(className: string, title: string, x: number, y: number, width: number, height: number): usize {
  const classText = win32WideString(className);
  const titleText = win32WideString(title);
  if (classText === 0 || titleText === 0) return 0;
  return mem.addr(windowCreate(0, classText, titleText, WIN32_STYLE_VISIBLE_OVERLAPPED, x, y, width, height, 0, 0, 0, 0));
}

/** Despacha as mensagens pendentes sem bloquear; devolve quantas tratou. */
export function win32PumpMessages(): number {
  const msg = win32Scratch(WINDOW_MESSAGE_BYTES);
  if (msg === 0) return 0;
  let count = 0;
  while (windowPeek(msg, 0, 0, 0, WINDOW_PM_REMOVE) !== 0) {
    windowTranslate(msg);
    windowDispatch(msg);
    count++;
  }
  return count;
}

/** Largura da area cliente em pixels fisicos (0 em falha). */
export function win32ClientWidth(hwnd: usize): number {
  const rect = win32Scratch(16);
  if (rect === 0 || windowClientRect(hwnd, rect) === 0) return 0;
  return mem.readI32(rect, 8);
}

/** Altura da area cliente em pixels fisicos (0 em falha). */
export function win32ClientHeight(hwnd: usize): number {
  const rect = win32Scratch(16);
  if (rect === 0 || windowClientRect(hwnd, rect) === 0) return 0;
  return mem.readI32(rect, 12);
}

/** DPI do monitor da janela (96 = escala 1,0). */
export function win32WindowDpi(hwnd: usize): number {
  return windowDpiForWindow(hwnd);
}
