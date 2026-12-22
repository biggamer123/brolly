// Smooth scrolling (Lenis) for the first page, driven by GSAP's clock so the scroll scenes stay in step.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

gsap.registerPlugin(ScrollTrigger);

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let lenis: Lenis | null = null;

/** Turns smooth scrolling on, unless the visitor prefers less motion. Returns how to turn it off. */
export function smoothScrolling() {
  if (reducedMotion()) return () => {};
  const active = new Lenis({ lerp: 0.12 });
  const tick = (seconds: number) => active.raf(seconds * 1000);
  active.on("scroll", ScrollTrigger.update);
  gsap.ticker.add(tick);
  lenis = active;
  return () => {
    gsap.ticker.remove(tick);
    active.destroy();
    lenis = null;
  };
}

/** Scroll to an element or a position: at once, or gliding. */
export function scrollTo(target: HTMLElement | number, glide = false) {
  if (lenis) lenis.scrollTo(target, { immediate: !glide, force: true });
  else if (typeof target === "number") window.scrollTo({ top: target });
  else target.scrollIntoView();
}
