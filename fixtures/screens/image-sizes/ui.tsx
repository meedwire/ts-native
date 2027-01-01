import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";

// The size a picture takes when its style leaves some of it out, in a line, in a column, in a grid and out of the flow.
const PICTURE = "assets/wide-90x45.png";

export default function App(): UINode {
  return (
    <div id="root">
      <div className="place"><div className="row"><img src={PICTURE} alt="" /><div className="side" /></div></div>
      <div className="place"><div className="row tall"><img src={PICTURE} alt="" /><div className="side" /></div></div>
      <div className="place"><div className="row"><img className="grow" src={PICTURE} alt="" /><div className="side" /></div></div>
      <div className="place"><div className="row tall"><img className="grow" src={PICTURE} alt="" /><div className="side" /></div></div>
      <div className="place"><div className="row"><img src={PICTURE} alt="" style={{ maxWidth: 50 }} /><div className="side" /></div></div>
      <div className="place"><div className="row" style={{ alignItems: "center" }}><img src={PICTURE} alt="" style={{ maxHeight: 30 }} /><div className="side" /></div></div>
      <div className="place"><div className="row" style={{ flexDirection: "column", alignItems: "flex-start" }}><img src={PICTURE} alt="" style={{ maxHeight: 30 }} /><div className="side" /></div></div>
      <div className="place"><div className="row grid"><img src={PICTURE} alt="" style={{ maxHeight: 30 }} /></div></div>
      <div className="place" style={{ position: "relative" }}><img className="held" src={PICTURE} alt="" /></div>
      <div className="place"><div className="row" style={{ width: 60 }}><img src={PICTURE} alt="" style={{ maxWidth: "100%" }} /><div className="side" /></div></div>
      <div className="place"><svg viewBox="0 0 40 20"><rect width="40" height="20" fill="#206040" /></svg></div>
      <div className="place"><div className="row"><svg viewBox="0 0 40 20"><rect width="40" height="20" fill="#206040" /></svg><div className="side" /></div></div>
      <div className="place"><div className="row tall"><svg viewBox="0 0 40 20"><rect width="40" height="20" fill="#206040" /></svg><div className="side" /></div></div>
      <div className="place" style={{ position: "relative" }}><svg className="held" viewBox="0 0 40 20"><rect width="40" height="20" fill="#206040" /></svg></div>
    </div>
  );
}
