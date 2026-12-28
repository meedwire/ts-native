// A class of the system with methods of the program in place of its own, a protocol that asks for properties, and a function where the system asks for an object and the name of its method.
import "native:string";
import { console } from "native:console";
import { NSView, NSWindow, NSWindowStyleMaskResizable } from "apple:AppKit";
import { NSDate, NSFilePresenter, NSMutableArray, NSOperationQueue, NSRunLoop, NSTimer, NSURL, autoreleasepool } from "apple:Foundation";

function check(what: string, ok: boolean): void { if (!ok) throw new Error(what); }
function wait(seconds: number, until: () => boolean): void { for (let i = 0; i < 100 && !until(); i += 1) NSRunLoop.currentRunLoop?.runUntilDate(NSDate.dateWithTimeIntervalSinceNow(seconds / 100)); }
function churn(): void { let all = ""; for (let i = 0; i < 20000; i += 1) all = `${i}${all.slice(0, 20)}`; check("churn", all.length > 0); }

// The system calls the methods, and `base` is the one that it has.
const seen: string[] = [];
let flipped = true;
const view = NSView.implement({
  isFlipped: () => flipped,
  setFrameSize: (size, base) => { base(); seen.push(`${size.width}x${size.height}`); },
  intrinsicContentSize: (base) => { const own = base(); return { width: own.width - 6, height: 40.5 }; },
  viewDidMoveToWindow: (base) => { base(); seen.push("window"); },
  hitTest: (point, base) => point.x > 50 ? null : base(),
});
const window = NSWindow.initWithContentRectStyleMaskBackingDefer({ origin: { x: 0, y: 0 }, size: { width: 300, height: 200 } }, NSWindowStyleMaskResizable, 2, true);
window.releasedWhenClosed = false;
window.contentView = view;
churn();
check(`the system calls the methods: ${seen.join()}`, seen.includes("window") && seen.includes("300x200"));
check("the one of the system ran too", view.frame.size.width === 300 && view.frame.size.height === 200);
check("a property", view.flipped);
flipped = false;
check("a property that changes", !view.flipped);
const natural = view.intrinsicContentSize;
check("a structure of the system and one of the program", natural.width === -7 && natural.height === 40.5);
check("an object of the system", view.hitTest({ x: 10, y: 10 })?.isEqual(view) === true);
check("nothing", view.hitTest({ x: 60, y: 10 }) === null);
check("it is of the class", NSView.cast(view) !== null);

// The name of a method is a text, both ways.
const asked: string[] = [], answers = NSView.implement({ doCommandBySelector: (name) => { asked.push(name); } });
answers.doCommandBySelector("moveLeft:");
answers.doCommandBySelector("scrollToPoint:withMargin:");
check(`the name of a method: ${asked.join()}`, asked.join() === "moveLeft:,scrollToPoint:withMargin:" && answers.respondsToSelector("setFrame:") && !answers.respondsToSelector("nothingLikeThis"));

// A protocol with properties, by itself and in a class of the system.
const place = NSURL.fileURLWithPath("/tmp/one"), queue = NSOperationQueue.new();
let moved = "";
const alone = NSFilePresenter.implement({ presentedItemURL: () => place, presentedItemOperationQueue: () => queue, presentedItemDidMoveToURL: (to) => { moved = to.path ?? ""; } });
check("a property that a protocol needs", alone.presentedItemURL?.path === "/tmp/one" && alone.presentedItemOperationQueue.isEqual(queue));
const both = NSView.implement({ isFlipped: () => true }, NSFilePresenter.conform({ presentedItemURL: () => null, presentedItemOperationQueue: () => queue, presentedItemDidMoveToURL: (to) => { moved = to.path ?? ""; } }));
const presenter = NSFilePresenter.cast(both);
check("a class with a protocol", both.flipped && presenter !== null && presenter.presentedItemURL === null);
presenter?.presentedItemDidMoveToURL(place);
check("a method of the protocol", moved === "/tmp/one");

// An object and the name of its method are a function.
let ticks = 0;
const timer = NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.01, () => { ticks += 1; }, null, true);
churn();
wait(2, () => ticks >= 3);
timer.invalidate();
check("a target", ticks >= 3);

// Many of them come and go.
const list = NSMutableArray.array();
for (let i = 0; i < 3000; i += 1) autoreleasepool(() => {
  const one = NSView.implement({ isFlipped: () => i % 2 === 0, intrinsicContentSize: () => ({ width: i, height: 1 }) });
  if (i % 100 === 0) list.addObject(one);
  check("each has its own", one.flipped === (i % 2 === 0) && one.intrinsicContentSize.width === i);
  one.nativeRelease();
});
churn();
const kept = NSView.cast(list.objectAtIndex(7));
check("what the system holds goes on", list.count === 30 && kept !== null && kept.intrinsicContentSize.width === 700);
console.log("APPLE_SUBCLASS_DONE");
