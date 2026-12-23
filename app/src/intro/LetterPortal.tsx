// The way into the app: "brolly" cut out of a blue sheet, with the app showing through the
// letters. Scrolling flies through the second "l" until the sheet is gone and only the app is left.
//
// `children` is a still copy of the app's screen. The real app sits right under the end of this
// scene (see App.tsx), so when the copy disappears nothing moves.
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, type ReactNode } from "react";

const WORD = "brolly";
const BEFORE = "brol";
const FONT = '700 100px "Space Grotesk Variable", sans-serif';

export function LetterPortal({ children, onOpen }: { children: ReactNode; onOpen: () => void }) {
  const track = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLCanvasElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const [canvas, pen] = [sheet.current!, sheet.current!.getContext("2d")!];
    const colour = getComputedStyle(document.documentElement).getPropertyValue("--color-yes");
    const state = { progress: 0 };

    const draw = () => {
      const { progress } = state;
      const done = progress > 0.999;
      stage.current!.style.visibility = done ? "hidden" : "visible";
      if (done) return;
      const [width, height] = [stage.current!.clientWidth, stage.current!.clientHeight];
      const sharp = Math.min(2, devicePixelRatio);
      if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) {
        [canvas.width, canvas.height] = [Math.round(width * sharp), Math.round(height * sharp)];
      }

      // Measured at 100px. `fit` makes the word as big as the screen allows, with room for the text
      // above and below. It starts a little high, because the "y" hangs below the line.
      pen.font = FONT;
      const long = pen.measureText(WORD).width;
      const fit = Math.min((width * 0.9) / long, (height * 0.46) / 100);
      // The middle of the second "l", in the word's own units.
      const [x, y] = [pen.measureText(BEFORE).width + pen.measureText("l").width / 2, -36];
      const zoom = Math.min(1, Math.max(0, (progress - 0.06) / 0.86));
      // Enough for the letter's stroke, about 13 units wide and 72 tall, to cover the screen.
      const most = Math.max(width / (9 * fit), height / (50 * fit));
      const scale = fit * most ** (zoom ** 1.25);
      const centred = 1 - (1 - Math.min(1, zoom * 2.2)) ** 3;
      const [startX, startY] = [width / 2 + (x - long / 2) * fit, height / 2 + (y + 27) * fit];

      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      pen.globalCompositeOperation = "source-over";
      pen.clearRect(0, 0, width, height);
      pen.globalAlpha = 1 - Math.min(1, Math.max(0, (progress - 0.9) / 0.08));
      pen.fillStyle = colour;
      pen.fillRect(0, 0, width, height);
      pen.globalAlpha = 1;
      pen.globalCompositeOperation = "destination-out";
      pen.translate(startX + (width / 2 - startX) * centred, startY + (height / 2 - startY) * centred);
      pen.scale(scale, scale);
      pen.fillText(WORD, -x, -y);

      inside.current!.style.transform = `scale(${1 + 0.35 * (1 - zoom) ** 2})`;
      words.current!.style.opacity = String(Math.max(0, 1 - progress * 9));
      words.current!.style.visibility = progress > 0.11 ? "hidden" : "visible";
    };

    gsap.to(state, {
      progress: 1,
      ease: "none",
      onUpdate: draw,
      scrollTrigger: { trigger: track.current, start: "top top", end: () => `bottom ${stage.current!.offsetHeight}px`, scrub: 0.3, invalidateOnRefresh: true, onRefresh: draw },
    });
    draw();
    void document.fonts.load(FONT).then(draw);
  });

  return (
    <section ref={track} aria-label="Open the app" className="pointer-events-none relative z-20 h-[300svh]">
      <div ref={stage} className="sticky top-0 h-svh overflow-hidden bg-background">
        <div ref={inside} aria-hidden="true" inert className="h-full origin-center overflow-hidden">
          {children}
        </div>
        <canvas ref={sheet} aria-hidden="true" className="absolute inset-0 h-full w-full" />
        <div ref={words} className="absolute inset-0 flex flex-col items-center justify-between px-6 py-[9svh] text-center text-ink">
          <p className="font-display max-w-3xl text-3xl leading-tight font-semibold text-balance md:text-5xl [@media(max-height:560px)]:invisible">It starts with $100 of test money and one question.</p>
          <div className="flex flex-col items-center gap-3">
            <button type="button" onClick={onOpen} className="font-display pointer-events-auto rounded-full bg-ink px-7 py-3.5 text-lg font-semibold text-foreground hover:bg-surface-2">
              Open the app
            </button>
            <p className="font-medium">or keep scrolling to go in</p>
          </div>
        </div>
      </div>
    </section>
  );
}
