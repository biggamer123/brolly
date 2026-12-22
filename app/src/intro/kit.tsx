// Small animation helpers for the intro. Everything shows at once if the visitor prefers less motion.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  const [progress, setProgress] = useState(() => (reducedMotion() ? 1 : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!ref.current) return;
      const { top } = ref.current.getBoundingClientRect();
      setProgress(Math.max(0, Math.min(1, (innerHeight * 0.95 - top) / (innerHeight * 0.4))));
    };
    const queue = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => {
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      cancelAnimationFrame(frame);
    };
  }, []);
  const words = text.split(" ");
  return (
    <h2 ref={ref} className={`font-display mx-auto max-w-4xl text-center text-4xl leading-[1.1] font-semibold text-balance md:text-6xl ${className}`}>
      {words.map((word, i) => (
        <Fragment key={i}>
          <span className="whitespace-nowrap transition-opacity duration-200" style={{ opacity: Math.max(0.2, Math.min(1, progress * words.length * 1.2 - i)) }}>
            {word}
          </span>{" "}
        </Fragment>
      ))}
    </h2>
  );
}

/** A number that glides to its new value. */
export function useTween(target: number, ms = 400) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reducedMotion()) {
      from.current = target;
      setValue(target);
      return;
    }
    const [start, began] = [from.current, performance.now()];
    let frame = requestAnimationFrame(function step(t) {
      const k = Math.min(1, Math.max(0, (t - began) / ms));
      from.current = start + (target - start) * (1 - (1 - k) ** 3);
      setValue(from.current);
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return value;
}
