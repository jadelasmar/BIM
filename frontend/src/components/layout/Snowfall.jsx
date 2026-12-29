import { useEffect, useRef } from "react";
import { useSnow } from "../../hooks/useSnow";
import { isSnowSeason } from "../../utils/snow";
import { burst, drawBall, fly, gather, grow, keepInside, makeBall, release, touches } from "../../utils/snowball";

const COLUMN = 4; // width of one slice of the settled snow
const DEEPEST = 36; // the pile never covers more of the page than this
const CATCH = 16; // how near the pointer must pass a flake to start a ball

// Light snow over every page that settles along the bottom. Hovering through the
// snow, falling or settled, collects a snowball that grows while the pointer
// stays with it; drag it and let go to throw it around the window. The canvas
// never takes clicks, stays out of print, and nothing is drawn for people who
// asked their system for less motion.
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
    let pile = new Float32Array(0); // settled depth of each column
    let ball = null;
    let pieces = []; // bits knocked off the ball
    let last = { x: 0, y: 0, time: 0 };
    let press = null; // where the held ball was pressed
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
      const settled = pile;
      pile = new Float32Array(Math.ceil(width / COLUMN) + 1);
      pile.set(settled.subarray(0, pile.length));
    }

    // A flake that lands becomes a small mound, so the surface stays soft.
    function settle(item) {
      const centre = Math.round(item.x / COLUMN);
      for (let step = -5; step <= 5; step += 1) {
        const column = centre + step;
        if (column >= 0 && column < pile.length) {
          pile[column] = Math.min(DEEPEST, pile[column] + item.radius * 3 * (1 - Math.abs(step) / 6));
        }
      }
    }

    function drop() {
      if (ball) ball.carried = false;
    }

    // A moving pointer picks up snow: it starts a ball, then keeps it and grows
    // it for as long as it does not run away from it.
    function hover(x, y) {
      if (!ball) {
        const settled = (pile[Math.round(x / COLUMN)] || 0) >= 2 && y > height - DEEPEST * 2;
        if (!settled && !flakes.some((item) => Math.hypot(item.x - x, item.y - y) < CATCH)) return;
        ball = makeBall(x, y);
      }
      if (ball.bounces > 0) return; // a thrown ball cannot be caught by hovering
      const moved = Math.hypot(x - ball.x, y - ball.y);
      if (moved > ball.radius + 40) {
        drop();
        return;
      }
      ball.angle += (x - ball.x) / ball.radius;
      grow(ball, moved * 3, width, height);
      Object.assign(ball, { x, y, vx: 0, vy: 0, carried: true });
      keepInside(ball, width, height);
      if (ball.y + ball.radius > height - DEEPEST) grow(ball, gather(pile, COLUMN, x, ball.radius), width, height);
    }

    function onMove(event) {
      const { clientX: x, clientY: y } = event;
      const now = performance.now();
      if (ball?.held) {
        const seconds = Math.max((now - last.time) / 1000, 0.008);
        // Smoothed, so the throw follows the swing and not one jerky sample.
        ball.vx = ball.vx * 0.4 + ((x - last.x) / seconds) * 0.6;
        ball.vy = ball.vy * 0.4 + ((y - last.y) / seconds) * 0.6;
        Object.assign(ball, { x, y });
        keepInside(ball, width, height);
      } else {
        hover(x, y);
      }
      last = { x, y, time: now };
      document.body.style.cursor = ball && touches(ball, x, y) ? (ball.held ? "grabbing" : "grab") : "";
    }

    function swallow(event) {
      event.preventDefault();
      event.stopPropagation();
    }

    // A plain click still reaches what is behind the ball; only a drag is kept.
    function onDown(event) {
      const { clientX: x, clientY: y } = event;
      if (event.button !== 0 || !ball || !touches(ball, x, y)) return;
      event.preventDefault(); // no text selection while dragging
      Object.assign(ball, { held: true, carried: false, bounces: 0, vx: 0, vy: 0 });
      press = { x, y };
      last = { x, y, time: performance.now() };
    }

    function onUp(event) {
      if (!ball?.held) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) {
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      }
      // A ball held still before letting go just drops.
      if (performance.now() - last.time > 120) Object.assign(ball, { vx: 0, vy: 0 });
      release(ball);
    }

    function drawSnowball(seconds, light) {
      if (ball) {
        const hit = fly(ball, seconds, width, height);
        if (hit) pieces = pieces.concat(burst(ball, 4 + ball.radius / 4));
        if (hit === "gone") {
          ball = null;
          document.body.style.cursor = "";
        } else {
          drawBall(context, ball, light);
        }
      }
      context.fillStyle = light ? "rgb(150 175 210)" : "rgb(235 242 255)";
      pieces = pieces.filter((piece) => piece.life > 0 && piece.y < height + 10);
      for (const piece of pieces) {
        piece.vy += 900 * seconds;
        piece.x += piece.vx * seconds;
        piece.y += piece.vy * seconds;
        piece.life -= seconds;
        context.beginPath();
        context.arc(piece.x, piece.y, piece.radius * Math.max(piece.life, 0), 0, Math.PI * 2);
        context.fill();
      }
    }

    function drawPile(light) {
      context.fillStyle = light ? "rgb(150 175 210 / 0.8)" : "rgb(235 242 255 / 0.8)";
      context.beginPath();
      context.moveTo(0, height);
      pile.forEach((depth, column) => context.lineTo(column * COLUMN, height - depth));
      context.lineTo(width, height);
      context.fill();
    }

    function draw(now) {
      const seconds = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      context.clearRect(0, 0, width, height);
      // White would vanish on the light theme.
      const light = document.documentElement.dataset.theme === "light";
      context.fillStyle = light ? "rgb(120 150 190 / 0.55)" : "rgb(255 255 255 / 0.55)";
      for (const item of flakes) {
        item.drift += seconds;
        item.y += (14 + item.radius * 12) * seconds;
        item.x += Math.sin(item.drift) * 10 * seconds;
        const caught = (ball?.carried || ball?.held) && Math.hypot(item.x - ball.x, item.y - ball.y) <= ball.radius + item.radius;
        if (caught) {
          grow(ball, item.radius * item.radius * 40, width, height);
          Object.assign(item, flake(-4));
        } else if (item.y >= height - (pile[Math.round(item.x / COLUMN)] || 0)) {
          settle(item);
          Object.assign(item, flake(-4));
        }
        context.beginPath();
        context.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
        context.fill();
      }
      drawPile(light);
      drawSnowball(seconds, light);
      frame = window.requestAnimationFrame(draw);
    }

    resize();
    frame = window.requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    // The canvas takes no events, so the pointer is followed on the window.
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.documentElement.addEventListener("pointerleave", drop);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.documentElement.removeEventListener("pointerleave", drop);
      window.removeEventListener("click", swallow, { capture: true });
      document.body.style.cursor = "";
    };
  }, [show]);

  return show ? <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] h-full w-full print:hidden" /> : null;
}
