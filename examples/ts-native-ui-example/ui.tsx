import { usePathname, type UINode } from "@meedwire/ts-native-ui";
import RootLayout from "./app/_layout";
import AdvancedLayoutPage from "./app/advanced-layout";
import AnimationsPage from "./app/animations";
import BordersIntegerContractPage from "./app/borders-integer-contract";
import BordersRadiusPage from "./app/borders-radius";
import BoxShadowPage from "./app/box-shadow";
import ButtonTextContractPage from "./app/button-text-contract";
import ColorsOpacityIntegerContractPage from "./app/colors-opacity-integer-contract";
import ColorsOpacityPage from "./app/colors-opacity";
import CombinedEffectsPage from "./app/combined-effects";
import DimensionsIntegerContractPage from "./app/dimensions-integer-contract";
import DimensionsPage from "./app/dimensions";
import FlexRowTestsPage from "./app/flex-row-tests";
import { HomePage } from "./app/index";
import GradientsPage from "./app/gradients";
import InlineFlowPage from "./app/inline-flow";
import InputTextFieldsPage from "./app/input-text-fields";
import FormControlsPage from "./app/form-controls";
import OpacityGroupPage from "./app/opacity-group";
import OriginalDemoPage from "./app/original-demo";
import OverflowScrollPage from "./app/overflow-scroll";
import ScrollLabPage from "./app/scroll-lab";
import PositioningPage from "./app/positioning";
import RoundedClipPage from "./app/rounded-clip";
import SmokeVisualAlignmentPage from "./app/smoke-visual-alignment";
import StackingPaintOrderPage from "./app/stacking-paint-order";
import TextIntegerContractPage from "./app/text-integer-contract";
import TextPropertiesPage from "./app/text-properties";
import TransformsPage from "./app/transforms";
import { FlexLayoutPage } from "./app/flex-layout";
import { FlexLayoutIntegerContractPage } from "./app/flex-layout-integer-contract";
import TouchLabPage from "./app/touch-lab";
import DrawerLabPage from "./app/drawer-lab";
import ListLabPage from "./app/list-lab";
import FormLabPage from "./app/form-lab";
import StateLabPage from "./app/state-lab";
import FilterLabPage from "./app/filter-lab";
import ThreadsLabPage from "./app/threads-lab";
import AsyncLabPage from "./app/async-lab";
import OtpLabPage from "./app/otp-lab";
import NativeLabPage from "./app/native-lab";
import ZIndexStackingPage from "./app/zindex-stacking";
import "@meedwire/ts-native-ui-react-native/style.css";
import "./app.css";
import "./labs.css";
import "./components/project-row.css";

function renderRoute(pathname: string): UINode {
  if (pathname === "/smoke-visual-alignment") return SmokeVisualAlignmentPage();
  if (pathname === "/flex-layout") return FlexLayoutPage();
  if (pathname === "/flex-layout-integer-contract") return FlexLayoutIntegerContractPage();
  if (pathname === "/dimensions-integer-contract") return DimensionsIntegerContractPage();
  if (pathname === "/borders-integer-contract") return BordersIntegerContractPage();
  if (pathname === "/colors-opacity-integer-contract") return ColorsOpacityIntegerContractPage();
  if (pathname === "/text-integer-contract") return TextIntegerContractPage();
  if (pathname === "/button-text-contract") return ButtonTextContractPage();
  if (pathname === "/dimensions") return DimensionsPage();
  if (pathname === "/borders-radius") return BordersRadiusPage();
  if (pathname === "/colors-opacity") return ColorsOpacityPage();
  if (pathname === "/text-properties") return TextPropertiesPage();
  if (pathname === "/positioning") return PositioningPage();
  if (pathname === "/overflow-scroll") return OverflowScrollPage();
  if (pathname === "/scroll-lab" || pathname === "/scroll-lab-volume" ||
      pathname === "/scroll-lab-deep" || pathname === "/scroll-lab-mixed" ||
      pathname === "/scroll-lab-rich") return ScrollLabPage();
  if (pathname === "/zindex-stacking") return ZIndexStackingPage();
  if (pathname === "/box-shadow") return BoxShadowPage();
  if (pathname === "/gradients") return GradientsPage();
  if (pathname === "/transforms") return TransformsPage();
  if (pathname === "/animations") return AnimationsPage();
  if (pathname === "/advanced-layout") return AdvancedLayoutPage();
  if (pathname === "/combined-effects") return CombinedEffectsPage();
  if (pathname === "/input-text-fields") return InputTextFieldsPage();
  if (pathname === "/form-controls") return FormControlsPage();
  if (pathname === "/opacity-group") return OpacityGroupPage();
  if (pathname === "/rounded-clip") return RoundedClipPage();
  if (pathname === "/stacking-paint-order") return StackingPaintOrderPage();
  if (pathname === "/inline-flow") return InlineFlowPage();
  if (pathname === "/original-demo") return OriginalDemoPage();
  if (pathname === "/flex-row-tests") return FlexRowTestsPage();
  if (pathname === "/touch-lab") return TouchLabPage();
  if (pathname === "/drawer-lab") return DrawerLabPage();
  if (pathname === "/list-lab") return ListLabPage();
  if (pathname === "/form-lab") return FormLabPage();
  if (pathname === "/state-lab") return StateLabPage();
  if (pathname === "/filter-lab") return FilterLabPage();
  if (pathname === "/threads-lab") return ThreadsLabPage();
  if (pathname === "/async-lab") return AsyncLabPage();
  if (pathname === "/otp-lab") return OtpLabPage();
  if (pathname === "/native-lab") return NativeLabPage();
  return HomePage();
}

export default function App(): UINode {
  const pathname = usePathname();
  return (
    <RootLayout>
      {renderRoute(pathname)}
    </RootLayout>
  );
}
