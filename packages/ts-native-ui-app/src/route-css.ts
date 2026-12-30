// The looks of what the app has of routes, only for one that has it. It goes before what the app writes, that can change it.
// How the screens of `presentation: "modal"` come and go, by the name of their `animation`.
const from = (name: string, one: string, other: string): string =>
  `@keyframes ntui-${name}{from{${one}}to{${other}}}@keyframes ntui-${name}-out{from{${other}}to{${one}}}` +
  `.ntui-moves-${name}{animation:ntui-${name} 300ms cubic-bezier(0.2,0.8,0.2,1)}.ntui-moves-${name}-out{animation:ntui-${name}-out 220ms ease-in both}\n`;
export const ROUTE_MOTION = ".ntui-stack-modal::backdrop{display:none}\n" +
  from("slide_from_bottom", "transform:translateY(100%)", "transform:translateY(0)") +
  from("slide_from_right", "transform:translateX(100%)", "transform:translateX(0)") +
  from("slide_from_left", "transform:translateX(-100%)", "transform:translateX(0)") +
  from("fade", "opacity:0", "opacity:1") +
  "@media (prefers-reduced-motion:reduce){[class*=ntui-moves-]{animation-duration:1ms}}\n";
const card = (name: string): string => `.ntui-forth>.ntui-card-${name}{animation:ntui-${name} 300ms cubic-bezier(0.2,0.8,0.2,1)}` +
  `.ntui-back>.ntui-card-out.ntui-card-${name}{animation:ntui-${name}-out 220ms ease-in both;z-index:2}\n`;
// The first one of those that hold one is what stays where it is. The one that leaves stays under the one that comes, and goes over the one that comes back.
export const CARDS_CSS = ".ntui-card{background:#fff;z-index:1}.ntui-card-out{z-index:0}@keyframes ntui-stays{from{opacity:1}to{opacity:1}}\n" + ["slide_from_bottom", "slide_from_right", "slide_from_left", "fade"].map(card).join("") +
  ".ntui-forth>.ntui-card-out.ntui-card{animation:ntui-stays 300ms}.ntui-holds>.ntui-card:first-child{animation:none;z-index:0}\n@media (prefers-reduced-motion:reduce){.ntui-cards>.ntui-card.ntui-card{animation-duration:1ms}}\n";
export const TABS_CSS = ".ntui-tab-bar{border-top:1px solid #8883;font-size:11px;padding:4px 0}.ntui-tab{position:relative;min-width:0;padding:4px 8px;gap:2px;cursor:pointer}" +
  ".ntui-tab-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}" +
  ".ntui-tab-badge{position:absolute;top:0;left:50%;margin-left:6px;min-width:16px;padding:0 4px;border-radius:8px;background:#ff3b30;color:#fff;font-size:10px;line-height:16px;text-align:center;box-sizing:border-box}\n";
export const DRAWER_CSS = ".ntui-drawer-over::backdrop{background:#0006}.ntui-drawer-list{width:280px;max-width:80vw;background:#fff;box-sizing:border-box;padding:12px 8px;gap:2px}" +
  ".ntui-drawer-item{gap:12px;padding:12px;border-radius:8px;font-size:15px;cursor:pointer}.ntui-drawer-on{background:#007aff1a}\n";
