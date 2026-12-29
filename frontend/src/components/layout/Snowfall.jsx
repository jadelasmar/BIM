import { useEffect, useRef } from "react";
import { useSnow } from "../../hooks/useSnow";
import { isSnowSeason } from "../../utils/snow";

// Light snow over every page. It never takes clicks, stays out of print, and is
// not drawn for people who asked their system for less motion.
export function Snowfall() {
  const enabled = useSnow();
  const canvasRef = useRef(null);
  const show = enabled && isSnowSeason();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!show || !canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const context = canvas.getContext("2d");
    let width = 0;
    let height = 0;
    let flakes = [];
    let frame = 0;
    let previous = performance.now();

    const flake = (y) => ({
      x: Math.random() * width,
      y,
      radius: 0.8 + Math.random() * 2.2,
      drift: Math.random() * Math.PI * 2
    });

    function resize() {
      const ratio = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(90, Math.round(width / 16));
      flakes = Array.from({ length: count }, () => flake(Math.random() * height));
    }

    function draw(now) {
      const seconds = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      context.clearRect(0, 0, width, height);
      // White would vanish on the light theme.
      context.fillStyle = document.documentElement.dataset.theme === "light" ? "rgb(120 150 190 / 0.55)" : "rgb(255 255 255 / 0.55)";
      for (const item of flakes) {
        item.drift += seconds;
        item.y += (14 + item.radius * 12) * seconds;
        item.x += Math.sin(item.drift) * 10 * seconds;
        if (item.y > height + 4) Object.assign(item, flake(-4));
        context.beginPath();
        context.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
        context.fill();
      }
      frame = window.requestAnimationFrame(draw);
    }

    resize();
    frame = window.requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, [show]);

  return show ? <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] h-full w-full print:hidden" /> : null;
}
