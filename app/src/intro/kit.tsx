// Small animation helpers for the first page. Everything shows at once if the visitor prefers less motion.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { reducedMotion } from "../lib/scroll.ts";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Fades its children in the first time they scroll into view. */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(reducedMotion);
  useEffect(() => {
    if (shown || !ref.current) return;
    const watcher = new IntersectionObserver(([entry]) => entry.isIntersecting && setShown(true), { rootMargin: "0px 0px 10% 0px" });
    watcher.observe(ref.current);
    return () => watcher.disconnect();
  }, [shown]);
  return (
    <div ref={ref} className={`reveal ${shown ? "is-shown" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** A heading whose words light up as it scrolls into the middle of the screen. */
export function ScrollWords({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.fromTo("span", { opacity: 0.18, y: 14 }, { opacity: 1, y: 0, ease: "none", stagger: 0.25, scrollTrigger: { trigger: ref.current, start: "top 94%", end: "top 55%", scrub: true } });
    },
    { scope: ref },
  );
  return (
    <h2 ref={ref} className={`font-display mx-auto max-w-4xl text-center text-4xl leading-[1.1] font-semibold text-balance md:text-6xl ${className}`}>
      {text.split(" ").map((word, i) => (
        <Fragment key={i}>
          <span className="inline-block whitespace-nowrap">{word}</span>{" "}
        </Fragment>
      ))}
    </h2>
  );
}

/** A number that glides to its new value. */
export function useTween(target: number, seconds = 0.4) {
  const [value, setValue] = useState(target);
  const at = useRef({ value: target });
  useEffect(() => {
    const tween = gsap.to(at.current, { value: target, duration: reducedMotion() ? 0 : seconds, ease: "power3.out", onUpdate: () => setValue(at.current.value) });
    return () => void tween.kill();
  }, [target, seconds]);
  return value;
}
