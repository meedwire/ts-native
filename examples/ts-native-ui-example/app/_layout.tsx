import { push, usePathname, type UINode } from "@meedwire/ts-native-ui";

type LayoutProps = {
  children: UINode;
};

function goHome(): void {
  push("/");
}

function getSceneTitleFromPathname(pathname: string): string {
  if (pathname === "/") return "Test Runner";
  if (pathname === "/smoke-visual-alignment") return "Smoke Visual Alignment";
  if (pathname === "/flex-layout-integer-contract")
    return "Flex Integer 300x300";
  if (pathname === "/dimensions-integer-contract")
    return "Dimensions Integer 300x300";
  if (pathname === "/borders-integer-contract")
    return "Borders Integer 300x300";
  if (pathname === "/colors-opacity-integer-contract")
    return "Colors Opacity Integer 300x300";
  if (pathname === "/text-integer-contract") return "Text Integer 300x300";
  if (pathname === "/button-text-contract") return "Button Text Contract";
  if (pathname === "/flex-layout") return "Flex Layout Tests";
  if (pathname === "/dimensions") return "Dimensions Tests";
  if (pathname === "/borders-radius") return "Borders & Radius";
  if (pathname === "/colors-opacity") return "Colors & Opacity";
  if (pathname === "/text-properties") return "Text Properties";
  if (pathname === "/positioning") return "Positioning";
  if (pathname === "/overflow-scroll") return "Overflow & Scroll";
  if (pathname === "/scroll-lab" || pathname === "/scroll-lab-volume" ||
      pathname === "/scroll-lab-deep" || pathname === "/scroll-lab-mixed" ||
      pathname === "/scroll-lab-rich") return "Scroll Lab";
  if (pathname === "/zindex-stacking") return "Z-Index & Stacking";
  if (pathname === "/box-shadow") return "Box Shadow";
  if (pathname === "/gradients") return "Gradients";
  if (pathname === "/transforms") return "Transforms";
  if (pathname === "/animations") return "Animations";
  if (pathname === "/advanced-layout") return "Advanced Layout";
  if (pathname === "/combined-effects") return "Combined Effects";
  if (pathname === "/input-text-fields") return "Input Text Fields";
  if (pathname === "/form-controls") return "Form Controls";
  if (pathname === "/original-demo") return "Original Demo";
  if (pathname === "/flex-row-tests") return "Flex Row Tests";
  if (pathname === "/touch-lab") return "Touch Lab";
  if (pathname === "/drawer-lab") return "Drawer Lab";
  if (pathname === "/list-lab") return "List Lab";
  if (pathname === "/form-lab") return "Form Lab";
  if (pathname === "/state-lab") return "State Lab";
  if (pathname === "/filter-lab") return "Filter Lab";
  if (pathname === "/threads-lab") return "Threads Lab";
  if (pathname === "/async-lab") return "Async Lab";
  if (pathname === "/otp-lab") return "OTP Lab";
  if (pathname === "/native-lab") return "Native Lab";
  return "Unknown scene";
}

function HeroActions(): UINode {
  return (
    <div id="hero-actions">
      <div id="hero-back-button" className="back-button" onClick={goHome}>
        Back
      </div>
      <div id="hero-home-button" className="back-button blue" onClick={goHome}>
        Home
      </div>
    </div>
  );
}

export default function RootLayout(props: LayoutProps): UINode {
  const pathname = usePathname();

  return (
    <div id="app">
      <section id="hero" className="scene-panel">
        <h1 id="title">TS-NATIVE-UI</h1>
        <div id="subtitle">
          UI renderer JSX support and ts compiled full platform
          Android/iOS/macOS/Windows/Linux
        </div>
        {/* Contrato de geometria compartilhado com as fixtures de header: esta
            linha tem height fixo no CSS delas, e remove-la encolhia #hero de
            158 para 142px, movendo #hero-actions de y=118 para y=102. */}
        <div id="interaction-status">
          Selected: {getSceneTitleFromPathname(pathname)} / taps: 0
        </div>
        {pathname === "/" ? null : <HeroActions />}
      </section>

      {props.children}

      <div id="footer-note">
        Flex layout / Dimensions / Borders / Colors / Opacity / Text metrics /
        Combined effects
      </div>
    </div>
  );
}
