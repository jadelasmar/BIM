// The snowball: collected from the snow, carried by hovering, thrown by dragging.
const SMALLEST = 7; // radius in px
const GRAVITY = 1700; // px per second squared
const THROW_SPEED = 250; // let go slower than this and the ball only drops
const FASTEST = 2600;
const LIFT = 380; // a thrown ball always pops back up at least this fast

export function makeBall(x, y) {
  return { x, y, radius: SMALLEST, vx: 0, vy: 0, angle: 0, held: false, carried: false, bounces: 0 };
}

// No real ceiling on the size: it only has to leave the ball room to bounce.
export function grow(ball, area, width, height) {
  const limit = Math.min(width, height) * 0.3;
  ball.radius = Math.max(SMALLEST, Math.min(limit, Math.sqrt(ball.radius * ball.radius + area / Math.PI)));
}

export const touches = (ball, x, y) => Math.hypot(ball.x - x, ball.y - y) <= ball.radius + 6;

export function keepInside(ball, width, height) {
  ball.x = Math.min(width - ball.radius, Math.max(ball.radius, ball.x));
  ball.y = Math.min(height - ball.radius, Math.max(ball.radius, ball.y));
}

// Takes the snow under (or around) x out of the pile and returns its area.
export function gather(pile, column, x, reach) {
  let area = 0;
  const first = Math.max(0, Math.floor((x - reach) / column));
  const last = Math.min(pile.length - 1, Math.ceil((x + reach) / column));
  for (let index = first; index <= last; index += 1) {
    area += pile[index] * column;
    pile[index] = 0;
  }
  return area;
}

// A real throw gets a random number of bounces, more for a bigger ball.
export function release(ball) {
  ball.held = false;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed < THROW_SPEED) {
    Object.assign(ball, { vx: 0, vy: 0, bounces: 0 });
    return;
  }
  const slow = Math.min(1, FASTEST / speed);
  ball.vx *= slow;
  ball.vy *= slow;
  ball.bounces = 2 + Math.floor(Math.random() * 4) + Math.floor(ball.radius / 20);
}

// Moves a free ball on by one frame. Returns "bounce" when a thrown ball hits
// an edge, "gone" when that was its last bounce, and null otherwise.
export function fly(ball, seconds, width, height) {
  if (ball.held || ball.carried) return null;
  const thrown = ball.bounces > 0;
  ball.vy += GRAVITY * seconds;
  ball.x += ball.vx * seconds;
  ball.y += ball.vy * seconds;
  ball.angle += (ball.vx / ball.radius) * seconds;

  const floor = height - ball.radius;
  const wall = ball.x < ball.radius || ball.x > width - ball.radius;
  const ceiling = ball.y < ball.radius;
  const ground = ball.y > floor;
  keepInside(ball, width, height);

  if (wall) ball.vx *= thrown ? -0.85 : -0.5;
  if (ceiling) ball.vy = Math.abs(ball.vy) * 0.85;
  if (ground) {
    if (thrown) {
      ball.vy = -Math.max(ball.vy * 0.75, LIFT);
      ball.vx *= 0.92;
    } else {
      ball.vy = ball.vy > 90 ? -ball.vy * 0.35 : 0;
      ball.vx *= Math.max(0, 1 - 3 * seconds); // rolling to a stop
    }
  }

  if (!thrown || !(wall || ceiling || ground)) return null;
  // Shrinks evenly, so it is nearly nothing by the last bounce.
  ball.radius *= ball.bounces / (ball.bounces + 1);
  ball.bounces -= 1;
  return ball.bounces === 0 ? "gone" : "bounce";
}

// Bits of snow knocked off the ball.
export function burst(ball, count) {
  return Array.from({ length: Math.round(count) }, () => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 60 + Math.random() * 240;
    return {
      x: ball.x,
      y: ball.y,
      vx: Math.cos(angle) * speed + ball.vx * 0.15,
      vy: Math.sin(angle) * speed - 140,
      radius: 1 + Math.random() * 3.5,
      life: 1
    };
  });
}

export function drawBall(context, ball, light) {
  context.save();
  context.translate(ball.x, ball.y);
  context.rotate(ball.angle);
  context.fillStyle = light ? "rgb(190 208 232)" : "rgb(232 240 255)";
  context.beginPath();
  context.arc(0, 0, ball.radius, 0, Math.PI * 2);
  context.fill();
  // Lumps, so the rolling shows.
  context.fillStyle = light ? "rgb(150 175 210 / 0.6)" : "rgb(176 196 228 / 0.55)";
  [[0.45, 0.1, 0.22], [-0.3, 0.42, 0.16], [-0.25, -0.45, 0.19]].forEach(([dx, dy, size]) => {
    context.beginPath();
    context.arc(dx * ball.radius, dy * ball.radius, size * ball.radius, 0, Math.PI * 2);
    context.fill();
  });
  context.restore();
}
