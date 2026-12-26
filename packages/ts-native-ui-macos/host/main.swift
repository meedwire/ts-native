// The window of an app on macOS. It passes on what the person and the system do, and asks for a frame when one is due: everything else is
// in the library (`ts-native-ui-app/src/program.ts` says what each call takes; `ts-native-ui-android/android/host`
// is the same for Android). All of it runs on the main thread.
//
//   app                                 opens the window, or puts the app in the menu bar when its Info.plist has `NtuiMenuBar`
//   app --shot out.png [w h scale] [steps]   draws with no window and writes the picture. STEPS, one by one: "wait ms", "click x y",
//                                       "move x y", "wheel x y dy", "type text", "key code"
import AppKit
import IOSurface
import ImageIO
import Metal
import NativeApp
import QuartzCore
import UniformTypeIdentifiers

private let DOWN: Int32 = 0, MOVE: Int32 = 1, UP: Int32 = 2, CANCEL: Int32 = 3
private let ESCAPE: Int32 = 9
private let INSERT: Int32 = 0, COMPOSE: Int32 = 1, COMMIT: Int32 = 2, PASTE: Int32 = 3
// How long without a frame is a pause between two moves, and how long after that the page is at rest.
private let PAUSE_AFTER = 0.04, REST_AFTER = 0.6

private func milli(_ value: Double) -> Int32 { Int32((value * 1000).rounded()) }

// What a picture is read to: the state, how large it is, and its texels.
private struct PictureJob { var state: Int32; var width: Int32; var height: Int32; var pad: Int32; var texels: UnsafeMutableRawPointer? }

private let pictureFolder = Bundle.main.resourceURL!.appendingPathComponent("app-assets")
// Says at once how large the picture is, so that the page has its place, and leaves the texels to a thread.
private let readPicture: @convention(c) (UnsafePointer<CChar>, UnsafeMutableRawPointer) -> Int32 = { source, out in
    let file = pictureFolder.appendingPathComponent(String(cString: source)), job = out.assumingMemoryBound(to: PictureJob.self)
    guard let image = CGImageSourceCreateWithURL(file as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
          let about = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
          var width = about[kCGImagePropertyPixelWidth] as? Int, var height = about[kCGImagePropertyPixelHeight] as? Int, width > 0, height > 0,
          width * height <= 1 << 26 else { return 0 }
    // The last four orientations of EXIF lie on their side.
    if let turned = about[kCGImagePropertyOrientation] as? Int, turned >= 5 { swap(&width, &height) }
    let bytes = width * height * 4
    guard let texels = mmap(nil, bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0), texels != MAP_FAILED else { return 0 }
    job.pointee = PictureJob(state: 0, width: Int32(width), height: Int32(height), pad: 0, texels: texels)
    DispatchQueue.global(qos: .userInitiated).async {
        let state: Int32 = decode(image, texels, width, height) ? 1 : -1
        // The library looks at the state on the main thread.
        DispatchQueue.main.async { job.pointee.state = state }
    }
    return 1
}
private func decode(_ image: CGImageSource, _ texels: UnsafeMutableRawPointer, _ width: Int, _ height: Int) -> Bool {
    let whole = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: max(width, height)] as CFDictionary
    guard let picture = CGImageSourceCreateThumbnailAtIndex(image, 0, whole), let space = CGColorSpace(name: CGColorSpace.sRGB),
          let page = CGContext(data: texels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
    page.setBlendMode(.copy)
    page.draw(picture, in: CGRect(x: 0, y: 0, width: width, height: height))
    // A context only draws colors multiplied by the alpha: they go back.
    let bytes = texels.assumingMemoryBound(to: UInt8.self)
    for at in stride(from: 0, to: width * height * 4, by: 4) {
        let alpha = Int(bytes[at + 3])
        if alpha == 255 || alpha == 0 { continue }
        for i in at..<at + 3 { bytes[i] = UInt8(min(255, (Int(bytes[i]) * 255 + alpha / 2) / alpha)) }
    }
    return true
}

// The library of the app. `NativeApp` is written from its TypeScript, and a function that changed there does not compile here.
private final class Library {
    let resize = ntui_host_resize, frame = ntui_host_frame, frameGc = ntui_host_frame_gc, tick = ntui_host_tick
    let visible = ntui_host_visible, idleGc = ntui_host_idle_gc
    let pointer = ntui_host_pointer, wheel = ntui_host_wheel, key = ntui_host_key
    let textByte = ntui_host_text_byte, text = ntui_host_text, command = ntui_host_command, typing = ntui_host_typing
    // What a keyboard on the screen covers. A Mac has none: only `--shot` says it.
    let cover = ntui_host_cover
    let copy = ntui_host_copy, copied = ntui_host_copied
    let natives = ntui_host_natives, nativeAt = ntui_host_native_at
    // Only an app that uses timers has it.
    let waitTimers = waitForTimer

    init(layer: CAMetalLayer) {
        for byte in Bundle.main.resourcePath!.utf8 { textByte(Int32(byte)) }
        let shows = ntui_host_start(UInt(bitPattern: Unmanaged.passUnretained(layer).toOpaque()), UInt(bitPattern: unsafeBitCast(readPicture, to: Int.self)))
        if shows == 0 { fatalError("no GPU to draw with") }
    }
    func write(_ string: String, _ what: Int32) {
        for byte in string.utf8 { textByte(Int32(byte)) }
        text(what)
    }
    func selected(cut: Bool) -> String { String(decoding: (0..<copy(cut ? 1 : 0)).map { UInt8(truncatingIfNeeded: copied($0)) }, as: UTF8.self) }
}

private let start = CACurrentMediaTime()

// Where the components of the system go: under the page, which is open where one is. What they have no use for goes to the page.
private final class Natives: NSView {
    weak var page: Page?
    override var isFlipped: Bool { true }
    override func scrollWheel(with event: NSEvent) { page?.scrollWheel(with: event) }
    @objc func askFrame() { page?.ask() }
}
// What a window shows.
private final class Root: NSView {
    let page: Page
    override init(frame: NSRect) {
        page = Page(frame: NSRect(origin: .zero, size: frame.size))
        super.init(frame: frame)
        let natives = Natives(frame: page.frame)
        natives.wantsLayer = true
        natives.page = page
        page.natives = natives
        for view in [natives, page] {
            view.autoresizingMask = [.width, .height]
            addSubview(view)
        }
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
}

// The layer of the page. Its own pictures reach the screen in a frame of their own, also with `presentsWithTransaction`: with components
// of the system under the page each picture is the content of `sheet`, and changes in the transaction that moves them.
private final class PageLayer: CAMetalLayer {
    private final class Picture: NSObject, CAMetalDrawable {
        let surface: IOSurface, texture: MTLTexture, layer: CAMetalLayer
        private let sheet: CALayer
        let drawableID = 0, presentedTime = 0.0
        init(_ page: CAMetalLayer, _ sheet: CALayer) {
            let width = Int(page.drawableSize.width), height = Int(page.drawableSize.height)
            surface = IOSurface(properties: [.width: width, .height: height, .bytesPerElement: 4, .pixelFormat: kCVPixelFormatType_32BGRA])!
            IOSurfaceSetValue(surface, kIOSurfaceColorSpace, CGColorSpace(name: CGColorSpace.sRGB)!.copyPropertyList()!)
            let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: width, height: height, mipmapped: false)
            about.usage = .renderTarget
            texture = page.device!.makeTexture(descriptor: about, iosurface: surface, plane: 0)!
            layer = page
            self.sheet = sheet
        }
        func present() {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            sheet.contents = surface
            CATransaction.commit()
        }
        func present(at time: CFTimeInterval) { present() }
        func present(afterMinimumDuration duration: CFTimeInterval) { present() }
        func addPresentedHandler(_ block: @escaping MTLDrawablePresentedHandler) {}
    }
    var sheet: CALayer? { didSet { if let sheet { addSublayer(sheet) } } }
    private var pictures: [Picture] = [], last: Picture?

    override func nextDrawable() -> CAMetalDrawable? {
        guard let sheet else { return super.nextDrawable() }
        if let first = pictures.first, first.texture.width != Int(drawableSize.width) || first.texture.height != Int(drawableSize.height) { pictures = [] }
        // The last one given may not be on the screen yet, and does not say that it is in use.
        var next = pictures.first { $0 !== last && !$0.surface.isInUse }
        if next == nil && pictures.count < 3 {
            next = Picture(self, sheet)
            pictures.append(next!)
        }
        last = next ?? pictures.first { $0 !== last }
        return last
    }
}

private final class Page: NSView, NSTextInputClient, CALayerDelegate {
    private let metal = PageLayer()
    private lazy var library = Library(layer: metal)
    private var link: CADisplayLink?
    private var due: DispatchWorkItem?
    private var idle: DispatchWorkItem?
    private var composing = ""
    // Out of view (closed to the menu bar, covered, minimized) the page draws nothing, and only the timers of the app run.
    private var shows = false
    // The first frame after that goes to the screen together with the window: what was there before is old.
    private var stale = false
    // Only while the app has components of the system.
    var natives: Natives?
    // Escape, when the page has no use for it.
    var leave: () -> Void = {}

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layerContentsRedrawPolicy = .duringViewResize
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
    }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
    override func makeBackingLayer() -> CALayer {
        metal.delegate = self
        metal.needsDisplayOnBoundsChange = true
        return metal
    }
    override var acceptsFirstResponder: Bool { true }
    // The first click on a window that is not in front is for the page too.
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override var isFlipped: Bool { true }

    override func viewWillMove(toWindow next: NSWindow?) {
        NotificationCenter.default.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: window)
        guard let next else { return }
        NotificationCenter.default.addObserver(self, selector: #selector(seen), name: NSWindow.didChangeOcclusionStateNotification, object: next)
    }
    @objc private func seen() { show(window?.occlusionState.contains(.visible) == true) }
    private func show(_ now: Bool) {
        if now == shows { return }
        shows = now
        stale = now
        library.visible(now ? 1 : 0)
        ask()
    }
    override func viewDidMoveToWindow() {
        link?.invalidate()
        link = nil
        guard window != nil else { return show(false) }
        let first = !shows && !waiting
        link = displayLink(target: self, selector: #selector(tick))
        link!.isPaused = true
        link!.add(to: .main, forMode: .common)
        show(true)
        size()
        if first {
            waitTimers()
            if let natives, library.natives(UInt(bitPattern: Unmanaged.passUnretained(natives).toOpaque())) == 0 {
                natives.removeFromSuperview()
                self.natives = nil
            }
            if natives != nil {
                metal.sheet = CALayer()
                size()
            }
        }
    }
    override func viewDidChangeBackingProperties() { size() }
    override func setFrameSize(_ size: NSSize) {
        super.setFrameSize(size)
        self.size()
    }
    private func size() {
        guard let scale = window?.backingScaleFactor else { return }
        metal.contentsScale = scale
        if let sheet = metal.sheet {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            sheet.contentsScale = scale
            sheet.contentsGravity = .topLeft
            sheet.isGeometryFlipped = false
            sheet.frame = metal.bounds
            CATransaction.commit()
        }
        library.resize(Int32((bounds.width * scale).rounded()), Int32((bounds.height * scale).rounded()), milli(scale))
        ask()
    }
    // The system asks for the page as the window takes another size: the two change together.
    func display(_ layer: CALayer) {
        draw(CACurrentMediaTime())
    }

    func ask() {
        if shows { link?.isPaused = false } else {
            library.tick()
            library.frameGc()
            rest(false, PAUSE_AFTER)
        }
    }
    @objc private func tick(_ link: CADisplayLink) { draw(link.targetTimestamp) }
    private func draw(_ time: Double) {
        due?.cancel()
        idle?.cancel()
        if !shows { return }
        // The components of the system move with the page, in the same picture of the screen.
        metal.presentsWithTransaction = inLiveResize || stale || natives != nil
        stale = false
        let since = max(0, time - start), wait = autoreleasepool { library.frame(Int32(since * 1000), Int32(Int(since * 1e6) % 1000)) }
        library.frameGc()
        link?.isPaused = wait != 0
        if wait == 0 { return }
        if wait > 0 { due = after(Double(wait) / 1000) { $0.ask() } }
        rest(false, PAUSE_AFTER)
    }
    private func after(_ seconds: Double, _ what: @escaping (Page) -> Void) -> DispatchWorkItem {
        let work = DispatchWorkItem { [weak self] in if let self { what(self) } }
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
        return work
    }
    private func rest(_ rested: Bool, _ seconds: Double) {
        idle?.cancel()
        idle = after(seconds) { page in
            if page.library.idleGc(rested ? 1 : 0) != 0 { page.rest(rested, 0) } else if !rested { page.rest(true, REST_AFTER) }
        }
    }
    // A thread that sleeps until a timer of the app is due and then asks for a frame, where the timer runs.
    private var waiting = false
    private func waitTimers() {
        waiting = true
        guard let wait = library.waitTimers else { return }
        let taken = DispatchSemaphore(value: 0)
        let thread = Thread { [weak self] in
            while wait() > 0 {
                DispatchQueue.main.async {
                    self?.ask()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.004) { taken.signal() }
                }
                taken.wait()
            }
        }
        thread.name = "NtuiTimers"
        thread.start()
    }

    // A click where a component of the system is seen is its own.
    override func hitTest(_ point: NSPoint) -> NSView? {
        let hit = super.hitTest(point)
        if hit == nil || natives == nil { return hit }
        let at = convert(point, from: superview)
        return library.nativeAt(milli(at.x), milli(at.y)) != 0 ? nil : hit
    }
    private func send(_ what: Int32, _ event: NSEvent) {
        let at = convert(event.locationInWindow, from: nil)
        library.pointer(what, 0, milli(at.x), milli(at.y), Int32(max(0, event.timestamp - start) * 1000), 1)
        ask()
    }
    override func mouseDown(with event: NSEvent) { send(DOWN, event) }
    override func mouseDragged(with event: NSEvent) { send(MOVE, event) }
    override func mouseUp(with event: NSEvent) { send(UP, event) }
    override func mouseMoved(with event: NSEvent) { send(MOVE, event) }
    override func mouseExited(with event: NSEvent) { send(CANCEL, event) }
    override func scrollWheel(with event: NSEvent) {
        let at = convert(event.locationInWindow, from: nil), unit = event.hasPreciseScrollingDeltas ? 1.0 : 10.0
        library.wheel(milli(at.x), milli(at.y), milli(-event.scrollingDeltaX * unit), milli(-event.scrollingDeltaY * unit))
        ask()
    }

    override func keyDown(with event: NSEvent) {
        let shift: Int32 = event.modifierFlags.contains(.shift) ? 1 : 0
        if event.modifierFlags.contains(.command) {
            command(event.charactersIgnoringModifiers?.lowercased() ?? "", again: shift != 0)
            return
        }
        let modifiers = shift | (event.modifierFlags.contains(.control) ? 2 : 0) | (event.modifierFlags.contains(.option) ? 4 : 0)
        if composing.isEmpty, let first = event.charactersIgnoringModifiers?.unicodeScalars.first, let code = Page.code(Int(first.value)) {
            if library.key(code, modifiers) == 0 && code == ESCAPE { leave() }
            ask()
            return
        }
        // The system puts accents and what an input method composes together and gives it back as text.
        interpretKeyEvents([event])
    }
    private func command(_ letter: String, again: Bool) {
        let board = NSPasteboard.general
        switch letter {
        case "a": library.command(1)
        case "z": library.command(again ? 3 : 2)
        case "c", "x":
            let text = library.selected(cut: letter == "x")
            if !text.isEmpty {
                board.clearContents()
                board.setString(text, forType: .string)
            }
        case "v": library.write(board.string(forType: .string) ?? "", PASTE)
        case "w": window?.performClose(nil)
        case "q": NSApp.terminate(nil)
        default: return
        }
        ask()
    }
    private static func code(_ key: Int) -> Int32? {
        switch key {
        case NSDeleteCharacter: return 1
        case NSDeleteFunctionKey: return 2
        case NSLeftArrowFunctionKey: return 3
        case NSRightArrowFunctionKey: return 4
        case NSHomeFunctionKey, NSUpArrowFunctionKey: return 5
        case NSEndFunctionKey, NSDownArrowFunctionKey: return 6
        case 0x0d, 0x03: return 7
        // With shift the tab is another character.
        case 0x09, 0x19: return 8
        case 0x1b: return ESCAPE
        default: return nil
        }
    }
    override func doCommand(by selector: Selector) {}

    private func plain(_ string: Any) -> String { (string as? NSAttributedString)?.string ?? string as? String ?? "" }
    func insertText(_ string: Any, replacementRange: NSRange) {
        composing = ""
        library.write(plain(string), INSERT)
        ask()
    }
    func setMarkedText(_ string: Any, selectedRange: NSRange, replacementRange: NSRange) {
        composing = plain(string)
        library.write(composing, COMPOSE)
        ask()
    }
    func unmarkText() {
        composing = ""
        library.write("", COMMIT)
        ask()
    }
    func hasMarkedText() -> Bool { !composing.isEmpty }
    func markedRange() -> NSRange { composing.isEmpty ? NSRange(location: NSNotFound, length: 0) : NSRange(location: 0, length: composing.utf16.count) }
    func selectedRange() -> NSRange { NSRange(location: composing.utf16.count, length: 0) }
    func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?) -> NSAttributedString? { nil }
    func validAttributesForMarkedText() -> [NSAttributedString.Key] { [] }
    func characterIndex(for point: NSPoint) -> Int { 0 }
    // Where the window of the input method goes.
    func firstRect(forCharacterRange range: NSRange, actualRange: NSRangePointer?) -> NSRect { window?.convertToScreen(convert(bounds, to: nil)) ?? .zero }
}

// An app that lives in the menu bar: an icon, and the page in a panel under it that closes when the person clicks away.
private final class MenuBar: NSObject, NSApplicationDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength), panel = NSPopover()
    private let root: Root
    private var page: Page { root.page }
    init(_ about: [String: Any]) {
        root = Root(frame: NSRect(x: 0, y: 0, width: about["Width"] as? Double ?? 360, height: about["Height"] as? Double ?? 480))
        super.init()
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? "", controller = NSViewController()
        controller.view = root
        panel.contentViewController = controller
        panel.contentSize = page.frame.size
        panel.behavior = .transient
        panel.animates = false
        page.leave = { [weak self] in self?.panel.performClose(nil) }
        if let icon = NSImage(systemSymbolName: about["Symbol"] as? String ?? "", accessibilityDescription: name) { item.button?.image = icon } else {
            item.length = NSStatusItem.variableLength
            item.button?.title = name
        }
        item.button?.toolTip = name
        item.button?.target = self
        item.button?.action = #selector(toggle)
    }
    @objc private func toggle() { if panel.isShown { panel.performClose(nil) } else { open() } }
    private func open() {
        guard let button = item.button, !panel.isShown else { return }
        NSApp.activate()
        panel.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
        page.window?.makeKey()
        page.window?.makeFirstResponder(page)
    }
    // The person opens the app again while it is there.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        open()
        return false
    }
}

private final class Delegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    func applicationDidFinishLaunching(_ notification: Notification) {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 832), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = Bundle.main.object(forInfoDictionaryKey: "CFBundleName") as? String ?? ""
        let root = Root(frame: window.contentLayoutRect)
        window.contentView = root
        window.makeFirstResponder(root.page)
        window.center()
        window.makeKeyAndOrderFront(nil)
        self.window = window
        NSApp.activate()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

// A layer of no window that keeps the last picture it gave.
private final class Shot: CAMetalLayer {
    var last: CAMetalDrawable?
    override func nextDrawable() -> CAMetalDrawable? {
        framebufferOnly = false
        last = super.nextDrawable()
        return last
    }
    func write(_ path: String) {
        guard let texture = last?.texture, let queue = texture.device.makeCommandQueue(), let commands = queue.makeCommandBuffer(), let copy = commands.makeBlitCommandEncoder() else { fatalError("nothing was drawn") }
        let row = texture.width * 4, bytes = texture.device.makeBuffer(length: row * texture.height, options: .storageModeShared)!
        copy.copy(from: texture, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(), sourceSize: MTLSize(width: texture.width, height: texture.height, depth: 1),
                  to: bytes, destinationOffset: 0, destinationBytesPerRow: row, destinationBytesPerImage: bytes.length)
        copy.endEncoding()
        commands.commit()
        commands.waitUntilCompleted()
        let page = CGContext(data: bytes.contents(), width: texture.width, height: texture.height, bitsPerComponent: 8, bytesPerRow: row, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                             bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
        let file = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(file, page.makeImage()!, nil)
        if !CGImageDestinationFinalize(file) { fatalError("could not write \(path)") }
    }
}
private func shoot(_ arguments: [String]) {
    let layer = Shot(), numbers = arguments.dropFirst().prefix { Double($0) != nil }.compactMap(Double.init), sized = numbers.count == 3
    let width = sized ? numbers[0] : 1280, height = sized ? numbers[1] : 832, scale = sized ? numbers[2] : 2
    let library = Library(layer: layer)
    library.resize(Int32(width * scale), Int32(height * scale), milli(scale))
    // The time of the page is that of the script: the same steps give the same picture.
    var now = 0.0, drawn = 0, slowest = 0.0, at = 0.0, total = 0.0
    func run(_ ms: Double) {
        let end = now + ms
        repeat {
            let began = CACurrentMediaTime()
            _ = autoreleasepool { library.frame(Int32(now), Int32((now - now.rounded(.down)) * 1000)) }
            let took = (CACurrentMediaTime() - began) * 1000
            library.frameGc()
            if drawn > 2 && took > slowest { slowest = took; at = now }
            total += took
            drawn += 1
            now += 1000.0 / 60
            // As long as a frame takes: the timers of the app go by the clock, and pictures come from threads, by the main queue.
            RunLoop.main.run(until: Date(timeIntervalSinceNow: max(0.001, 1.0 / 60 - took / 1000)))
        } while now < end
    }
    run(300)
    for step in arguments.dropFirst(sized ? 4 : 1) {
        let words = step.split(separator: " ", maxSplits: step.hasPrefix("type") ? 1 : 8).map(String.init), at = words.dropFirst().compactMap(Double.init)
        switch words[0] {
        case "wait": run(at[0])
        case "move": library.pointer(MOVE, 0, milli(at[0]), milli(at[1]), Int32(now), 1)
        case "wheel": library.wheel(milli(at[0]), milli(at[1]), 0, milli(at[2]))
        case "type": library.write(words[1], INSERT)
        case "key": _ = library.key(Int32(at[0]), 0)
        case "cover": library.cover(milli(at[0]))
        // What the system does while the person is away: out of view or back, and the rest that comes after a while.
        case "show": library.visible(Int32(at[0]))
        case "tick": for _ in 0..<Int(at[0]) { library.tick(); library.frameGc() }
        case "rest": for rested in [Int32(0), Int32(1)] { while library.idleGc(rested) != 0 {} }
        case "size": library.resize(Int32(at[0] * scale), Int32(at[1] * scale), milli(scale))
        case "click":
            library.pointer(DOWN, 0, milli(at[0]), milli(at[1]), Int32(now), 1)
            run(50)
            library.pointer(UP, 0, milli(at[0]), milli(at[1]), Int32(now), 1)
        default: fatalError("no step \(words[0])")
        }
        run(50)
    }
    layer.write(arguments[0])
    let held = Double(layer.device?.currentAllocatedSize ?? 0) / 1_048_576
    print(String(format: "SHOT %d frames, mean %.2f ms, slowest after the first ones %.2f ms at %.0f ms, %.0f MB held on the GPU", drawn, total / Double(drawn), slowest, at, held))
}

if let at = CommandLine.arguments.firstIndex(of: "--shot") {
    shoot(Array(CommandLine.arguments[(at + 1)...]))
} else {
    let app = NSApplication.shared, bar = Bundle.main.object(forInfoDictionaryKey: "NtuiMenuBar") as? [String: Any]
    let delegate: NSApplicationDelegate = bar.map(MenuBar.init) ?? Delegate()
    app.delegate = delegate
    app.setActivationPolicy(bar == nil ? .regular : .accessory)
    app.run()
}
