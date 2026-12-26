import { Link, signal, type UINode } from "@meedwire/ts-native-ui";

const homeTapCount = signal<number>(0);
function tapHomeVisualCanary(): void {
  homeTapCount.update((value) => value + 1);
}

export default function HomePage(): UINode {
  return (
    <section id="runner" className="scene-panel">
      <h2 className="scene-title">Test Runner (ts-native)</h2>
      <div id="scene-menu">
        <button
          id="click-visual-canary"
          className="menu-button slate"
          value={"Visual taps: " + homeTapCount.get()}
          onPress={tapHomeVisualCanary}
        />
        <Link href="/input-text-fields" className="menu-button green">
          Input Text Fields
        </Link>
        <Link href="/form-controls" className="menu-button blue">
          Form Controls
        </Link>
        <Link
          href="/flex-layout-integer-contract"
          className="menu-button blue"
          preload={true}
        >
          Flex Integer 300x300
        </Link>
        <Link
          href="/dimensions-integer-contract"
          className="menu-button green"
          preload={true}
        >
          Dimensions Integer 300x300
        </Link>
        <Link
          href="/borders-integer-contract"
          className="menu-button orange"
          preload={true}
        >
          Borders Integer 300x300
        </Link>
        <Link
          href="/colors-opacity-integer-contract"
          className="menu-button purple"
          preload={true}
        >
          Colors Opacity Integer 300x300
        </Link>
        <Link
          href="/text-integer-contract"
          className="menu-button cyan"
          preload={true}
        >
          Text Integer 300x300
        </Link>
        <Link
          href="/button-text-contract"
          className="menu-button slate"
          preload={true}
        >
          Button Text Contract
        </Link>
        <Link href="/flex-layout" className="menu-button blue" preload={true}>
          Flex Layout Tests
        </Link>
        <Link href="/dimensions" className="menu-button green" preload={true}>
          Dimensions Tests
        </Link>
        <Link href="/borders-radius" className="menu-button orange">
          Borders & Radius
        </Link>
        <Link href="/colors-opacity" className="menu-button purple">
          Colors & Opacity
        </Link>
        <Link href="/text-properties" className="menu-button cyan">
          Text Properties
        </Link>
        <Link href="/positioning" className="menu-button red">
          Positioning
        </Link>
        <Link href="/overflow-scroll" className="menu-button brown">
          Overflow & Scroll
        </Link>
        <Link href="/zindex-stacking" className="menu-button slate">
          Z-Index & Stacking
        </Link>
        <Link href="/box-shadow" className="menu-button pink">
          Box Shadow
        </Link>
        <Link href="/gradients" className="menu-button indigo">
          Gradients
        </Link>
        <Link href="/transforms" className="menu-button navy">
          Transforms
        </Link>
        <Link href="/animations" className="menu-button teal">
          Animations
        </Link>
        <Link href="/advanced-layout" className="menu-button lime">
          Advanced Layout
        </Link>
        <Link href="/combined-effects" className="menu-button yellow">
          Combined Effects
        </Link>
        <Link href="/original-demo" className="menu-button slate">
          Original Demo
        </Link>
        <Link href="/flex-row-tests" className="menu-button blue">
          Flex Row Tests
        </Link>
        <Link href="/opacity-group" className="menu-button purple">
          Opacity Group
        </Link>
        <Link href="/rounded-clip" className="menu-button orange">
          Rounded Clip
        </Link>
        <Link href="/stacking-paint-order" className="menu-button slate">
          Stacking Paint Order
        </Link>
        <Link href="/inline-flow" className="menu-button blue">
          Inline Flow
        </Link>
        <Link href="/smoke-visual-alignment" className="menu-button teal">
          Smoke Visual Alignment
        </Link>
        <Link href="/scroll-lab" className="menu-button brown">
          Scroll Lab
        </Link>
        <Link href="/touch-lab" className="menu-button red">
          Touch Lab
        </Link>
        <Link href="/drawer-lab" className="menu-button indigo">
          Drawer Lab
        </Link>
        <Link href="/list-lab" className="menu-button green">
          List Lab
        </Link>
        <Link href="/form-lab" className="menu-button blue">
          Form Lab
        </Link>
        <Link href="/state-lab" className="menu-button purple">
          State Lab
        </Link>
        <Link href="/filter-lab" className="menu-button pink">
          Filter Lab
        </Link>
        <Link href="/threads-lab" className="menu-button teal">
          Threads Lab
        </Link>
        <Link href="/async-lab" className="menu-button orange">
          Async Lab
        </Link>
        <Link href="/otp-lab" className="menu-button navy">
          OTP Lab
        </Link>
        <Link href="/native-lab" className="menu-button lime">
          Native Lab
        </Link>
      </div>
    </section>
  );
}

export { HomePage };
