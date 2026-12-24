// What you see first: a wet window, and an umbrella that opens into the page.
import { useEffect, useRef, useState } from "react";
import { playOpening, type Opening as Playing } from "./umbrella.ts";

interface Props {
  /** The umbrella hides everything now, so the page behind it can change. */
  onCover: () => void;
  onDone: () => void;
}

export function Opening({ onCover, onDone }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useRef<Playing | null>(null);
  const [covered, setCovered] = useState(false);

  useEffect(() => {
    const cover = () => {
      setCovered(true);
      onCover();
    };
    try {
      playing.current = playOpening(canvas.current!, cover, onDone);
    } catch (error) {
      console.warn("The opening can't be drawn here, so it's skipped.", error);
    }
    if (!playing.current) {
      cover();
      onDone();
      return;
    }
    // Scrolling, touching or typing means "get on with it".
    const skip = (e: Event) => {
      if (e.cancelable && e.type !== "keydown") e.preventDefault();
      playing.current?.skip();
    };
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const name of events) addEventListener(name, skip, { passive: false });
    return () => {
      for (const name of events) removeEventListener(name, skip);
      playing.current?.stop();
    };
  }, [onCover, onDone]);

  return (
    <div className={`fixed inset-0 z-50 ${covered ? "pointer-events-none" : "bg-background"}`}>
      <canvas ref={canvas} aria-hidden="true" className="h-full w-full" />
      {!covered && (
        <button type="button" onClick={() => playing.current?.skip()} className="absolute right-5 bottom-5 rounded-full bg-background/60 px-4 py-2 text-sm text-foreground/80 hover:text-foreground">
          Skip
        </button>
      )}
    </div>
  );
}
