// Functions of the program where the system asks for a block, for who answers for a protocol, or for the action of a control.
import "native:string";
import { console } from "native:console";
import { NSButton, NSWindow, NSWindowDelegate, NSWindowStyleMaskResizable } from "apple:AppKit";
import {
  NSDate, NSMutableArray, NSNotification, NSNotificationCenter, NSObject, NSOperationQueue, NSRunLoop, NSString, NSThread, NSTimer, NSURL, NSURLResponse, NSURLSession, NSURLSessionDataDelegate, NSURLSessionResponseAllow, NSXMLParser, NSXMLParserDelegate,
} from "apple:Foundation";

function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function wait(seconds: number, until: () => boolean): void { for (let i = 0; i < 100 && !until(); i += 1) NSRunLoop.currentRunLoop?.runUntilDate(NSDate.dateWithTimeIntervalSinceNow(seconds / 100)); }
const textOf = (object: NSObject): string => NSString.cast(object)?.nativeValue ?? "?";

// Blocks.
const list = NSMutableArray.array();
for (const one of ["pear", "fig", "banana"]) list.addObject(one);
list.sortUsingComparator((a, b) => textOf(a).length - textOf(b).length);
const seen: string[] = [];
list.enumerateObjectsUsingBlock((one, at) => { seen.push(`${at}${textOf(one)}`); });
check("an answer, an object and a number", seen.join() === "0fig,1pear,2banana");

let news = "";
const center = NSNotificationCenter.defaultCenter, watcher = center.addObserverForNameObjectQueueUsingBlock("news", null, null, (note) => { news += note.name; });
center.postNotificationNameObject("news", null);
center.postNotificationNameObject("news", null);
center.removeObserver(watcher);
center.postNotificationNameObject("news", null);
check("a block that the system keeps", news === "newsnews");

let ticks = 0;
NSTimer.scheduledTimerWithTimeIntervalRepeatsBlock(0.01, true, (timer) => { ticks += 1; if (ticks === 3) timer.invalidate(); });
wait(2, () => ticks === 3);
wait(0.1, () => false);
check("a block that runs later", ticks === 3);

// A block that the system calls in another thread runs in the one of the program.
let ran = "";
const queue = NSOperationQueue.new();
queue.addOperationWithBlock(() => { ran = NSThread.currentThread?.isMainThread === true ? "main" : "other"; });
wait(5, () => ran !== "");
check("another thread", ran === "main");

// A block that the system gives to the program: here the protocol is asked by the program itself, so both ways are in it.
const session = NSURLSession.sharedSession, nowhere = NSURL.fileURLWithPath("/nowhere");
let allowed = 0;
const chooses = NSURLSessionDataDelegate.implement({ URLSessionDataTaskDidReceiveResponseCompletionHandler: (_session, _task, response, answer) => { answer(response.expectedContentLength === 7 ? NSURLSessionResponseAllow : 0); } });
chooses.URLSessionDataTaskDidReceiveResponseCompletionHandler(session, session.dataTaskWithURL(nowhere), NSURLResponse.initWithURLMIMETypeExpectedContentLengthTextEncodingName(nowhere, null, 7, null), (how) => { allowed = how; });
check("a block given to the program", allowed === NSURLSessionResponseAllow);

// A protocol.
class Reader {
  names: string[] = [];
  text = "";
  read(xml: string): boolean {
    const parser = NSXMLParser.initWithData(new TextEncoder().encode(xml));
    // The parser does not hold who it tells: nobody but it has this one.
    parser.delegate = NSXMLParserDelegate.implement({
      parserDidStartElementNamespaceURIQualifiedNameAttributes: (_parser, name, _uri, _qualified, attributes) => { this.names.push(name + attributes.count); },
      parserFoundCharacters: (_parser, text) => { this.text += text; },
    });
    churn();
    return parser.parse();
  }
}
function churn(): void { let all = ""; for (let i = 0; i < 20000; i += 1) all = `${i}${all.slice(0, 20)}`; check("churn", all.length > 0); }
const reader = new Reader();
check("the methods of a protocol", reader.read("<a x='1'><b>ção</b><b/></a>") && reader.names.join() === "a1,b0,b0" && reader.text === "ção");

const window = NSWindow.initWithContentRectStyleMaskBackingDefer({ origin: { x: 0, y: 0 }, size: { width: 300, height: 200 } }, NSWindowStyleMaskResizable, 2, true);
window.releasedWhenClosed = false;
let closed = 0;
const answers = NSWindowDelegate.implement({
  windowShouldClose: (sender) => { closed += sender.isEqual(window) ? 1 : 100; return false; },
  windowWillResizeToSize: (_window, size) => ({ width: size.width + 1, height: size.height * 2 }),
});
window.delegate = answers;
const size = answers.windowWillResizeToSize(window, { width: 10, height: 20.5 });
check("a structure, both ways", size.width === 11 && size.height === 41);
check("a truth", answers.windowShouldClose(window) === false && closed === 1);

// The action of a control.
let clicks = 0;
const button = NSButton.new();
button.onAction(() => { clicks += 1; });
churn();
button.performClick(null);
button.performClick(null);
check("an action", clicks === 2);

for (let i = 0; i < 20000; i += 1) list.sortUsingComparator((a, b) => textOf(a).length - textOf(b).length);
console.log("APPLE_LISTENER_DONE");
