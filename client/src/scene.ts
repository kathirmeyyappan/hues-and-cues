import { color, drawGrid, fitCanvas, rgb } from './board';
import { type Point } from './state';

type Vec = [number, number, number];
type Screen = [number, number];

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (t: number) => Math.max(0, Math.min(1, t));
export const position = (p: Point): Vec => (p.length === 3 ? rgb(...p) : [p[0] + 0.5, p[1] + 0.5, 0]);
export const distance = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export type Spot = { pos: Vec; fill: string; seat: number };
type Orbit = { yaw: number; pitch: number; zoom: number; radius: number; pick: Point | null; blocked: boolean };
type Collection = { pins: ReadonlySet<Spot>; time: number; combineAt: number };

export function scene(canvas: HTMLCanvasElement, answer: Point | null, guesses: Spot[], bonusRadius: number) {
  const ctx = canvas.getContext('2d')!;
  const party = answer?.length !== 2;
  const cube: Vec = [127.5, 127.5, 127.5];
  const target = answer ? position(answer) : cube;
  const ink = '#100c26';
  const gold = '#ffdc80';
  const tint = answer ? color(answer) : 'transparent';
  const grid = Array.from({ length: party ? 1000 : 0 }, (_, i) => {
    const p: Vec = [i % 10, Math.floor(i / 10) % 10, Math.floor(i / 100)];
    const pos = p.map((v) => v * (255 / 9)) as Vec;
    return { pos, fill: 'rgb(' + pos.join(',') + ')' };
  });

  function circle([x, y]: Screen, radius: number, fill: string | CanvasGradient, stroke = '', width = 1) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  function halo(p: Screen, radius: number, fill: string) {
    const g = ctx.createRadialGradient(...p, 0, ...p, radius);
    g.addColorStop(0, fill);
    g.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    circle(p, radius, g);
    ctx.restore();
  }

  function line(a: Screen, b: Screen, stroke: string, width = 1) {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  function camera(spot: Spot | null, yaw: number) {
    if (!spot) return { center: target, yaw, span: party ? 2.5 * bonusRadius : 7.5 };
    const pos = spot.pos;
    if (!party) {
      const inside = Math.max(Math.abs(pos[0] - target[0]), Math.abs(pos[1] - target[1])) <= 2;
      const center = inside ? (target.map((v, i) => mix(v, pos[i], 0.2)) as Vec) : pos;
      return { center, yaw, span: 6 };
    }
    const d = distance(pos, target);
    if (d > 1) {
      const angle = Math.atan2(pos[2] - target[2], pos[0] - target[0]);
      yaw = angle + Math.round((yaw - angle) / Math.PI) * Math.PI;
    }
    // Frame the sphere and any distance the guess extends beyond it.
    const extra = Math.max(0, d - bonusRadius);
    const center = extra ? (target.map((v, i) => mix(v, pos[i], extra / (2 * d))) as Vec) : target;
    return { center, yaw, span: 1.2 * (2 * bonusRadius + extra) };
  }
  const wide = { center: (party ? [127.5, 127.5, 127.5] : [15, 8, 0]) as Vec, yaw: -1.12, span: party ? 510 : 16 };
  const views = [wide];
  // Overview, target, each guess, sayer bonus, overview.
  for (const spot of [null, ...guesses, null]) views.push(camera(spot, views.at(-1)!.yaw + 0.22));
  views.push({ ...wide, yaw: views.at(-1)!.yaw });

  const rings =
    party && answer
      ? [0, 1, 2].map((axis) =>
          Array.from({ length: 72 }, (_, i) => {
            const angle = (i * Math.PI) / 36;
            const p: Vec = [...target];
            p[axis] += Math.cos(angle) * bonusRadius;
            p[(axis + 1) % 3] += Math.sin(angle) * bonusRadius;
            return p;
          }),
        )
      : [];

  return (index: number, progress: number, time: number, collection: Collection | null, orbit?: Orbit): Screen => {
    const scale = party ? Math.min(devicePixelRatio, 2) : devicePixelRatio;
    const { w, h } = fitCanvas(canvas, scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const prev = views[index + 1],
      next = views[index + 2];
    const arc = index > 0 && index <= guesses.length ? Math.sin(Math.PI * progress) : 0;
    const span = orbit === undefined ? mix(prev.span, next.span, progress) * (1 + 0.34 * arc) : 510 / orbit.zoom;
    const pivot = orbit?.pick ? position(orbit.pick) : target;
    const center = orbit
      ? cube.map((v, i) => mix(v, pivot[i], clamp((orbit.zoom - 1) * 1.5)))
      : next.center.map((v, i) => mix(prev.center[i], v, progress));
    const yaw = orbit?.yaw ?? mix(prev.yaw, next.yaw, progress) + 0.28 * Math.sin(time * 1.23);
    const pitch = orbit?.pitch ?? 0.38 + 0.14 * Math.sin(1.4 * time);
    const cosYaw = Math.cos(yaw),
      sinYaw = Math.sin(yaw),
      cosPitch = Math.cos(pitch),
      sinPitch = Math.sin(pitch);
    const syBoard = h / span;
    const sx = mix((w / 30) * (16 / span), syBoard, clamp((16 - span) / 8));
    const left = Math.min(0, Math.max(w - 30 * sx, w / 2 - center[0] * sx));
    const top = Math.min(0, Math.max(h - 16 * syBoard, h / 2 - center[1] * syBoard));

    function project([r, g, b]: Vec): Screen {
      if (!party) return [left + r * sx, top + g * syBoard];
      const x = r - center[0],
        y = g - center[1],
        z = b - center[2];
      const depth = x * sinYaw + z * cosYaw;
      const k = h / Math.max(span * 0.15, span - (depth * cosPitch + y * sinPitch) * 0.42);
      return [w / 2 + (x * cosYaw - z * sinYaw) * k, h / 2 - (y * cosPitch - depth * sinPitch) * k];
    }

    const dashed = !orbit && index < guesses.length;
    const bonus = !orbit && index === guesses.length;

    function sphere(point: Vec, size: number, color: string, guide = false) {
      const depth =
        ((point[0] - center[0]) * sinYaw + (point[2] - center[2]) * cosYaw) * cosPitch +
        (point[1] - center[1]) * sinPitch;
      // The silhouette of a sphere off the camera axis is an ellipse.
      const focal = h / 0.42;
      const ratio = size / (span / 0.42 - depth);
      if (ratio <= 0 || ratio >= 1) return;
      const origin = project(point);
      const stretch = 1 / (1 - ratio * ratio);
      const dx = origin[0] - w / 2,
        dy = origin[1] - h / 2;
      const b = focal * ratio * Math.sqrt(stretch);
      const a = b * Math.sqrt(1 + (stretch * (dx * dx + dy * dy)) / (focal * focal));
      ctx.save();
      const center2d: Screen = [w / 2 + dx * stretch, h / 2 + dy * stretch];
      ctx.translate(...center2d);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.beginPath();
      ctx.ellipse(0, 0, a, b, 0, 0, 2 * Math.PI);
      if (guide) {
        ctx.setLineDash([5, 5]);
        ctx.globalAlpha = 0.7;
      } else {
        const shell = ctx.createRadialGradient(0, 0, 0, 0, 0, a);
        shell.addColorStop(0, color + '09');
        shell.addColorStop(0.8, color + '1f');
        shell.addColorStop(1, color + '5a');
        ctx.fillStyle = shell;
        ctx.fill();
      }
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.restore();
      return { center: center2d, radius: b };
    }

    const bubbles = new Map<Spot, ReturnType<typeof sphere>>();
    const focus = guesses[index];
    const origin = project(target);
    const at = focus ? project(focus.pos) : origin;
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    const cell = Math.min(sx, syBoard);
    const radius = party ? Math.min(18, w / 28) : Math.min(18, cell * 0.34);
    if (party) {
      ctx.fillStyle = '#0c0920';
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.25 + 0.55 * clamp(span / 420);
      for (const { pos, fill } of grid) {
        const [x, y] = project(pos);
        if (x < 0 || y < 0 || x > w || y > h) continue;
        ctx.fillStyle = fill;
        const size = 1.5 + 1.6 * clamp(1 - span / 420);
        ctx.fillRect(x, y, size, size);
      }
      ctx.globalAlpha = clamp((span - 125) / 110);
      for (let i = 0; i < 8; i++) {
        const corner: Vec = [(i & 1) * 255, ((i >> 1) & 1) * 255, (i >> 2) * 255];
        for (let axis = 0; axis < 3; axis++) {
          if (corner[axis]) continue;
          const end: Vec = [...corner];
          end[axis] = 255;
          line(project(corner), project(end), ['#ff749887', '#59ffd687', '#7baaff87'][axis]);
        }
      }
      ctx.globalAlpha = 1;
      if (answer) sphere(target, bonusRadius, '#60ffcc', dashed);
      if (orbit?.radius) for (const g of guesses) bubbles.set(g, sphere(g.pos, orbit.radius, '#ff93b9'));
      for (const ring of dashed ? [] : rings) {
        ctx.beginPath();
        for (const p of ring) ctx.lineTo(...project(p));
        ctx.closePath();
        ctx.strokeStyle = '#7dffe462';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (answer && !bonus) for (const g of guesses) line(origin, project(g.pos), '#c9caff35');
      if (focus) {
        const corner: Vec = [...target];
        ctx.setLineDash([4, 5]);
        for (const [axis, stroke] of ['#ff7698', '#64ebb8', '#80b0ff'].entries()) {
          const from = project(corner);
          corner[axis] = focus.pos[axis];
          line(from, project(corner), stroke, 1.5);
        }
        ctx.setLineDash([]);
        line(origin, at, gold, 1.6);
        halo(at, radius * 3, focus.fill);
      }
      if (answer && !bonus) halo(origin, radius * (5 + pulse), tint);
    } else {
      drawGrid(ctx, left, top, sx, syBoard);
      const side = dashed ? 5 : 3;
      const width = side * sx,
        height = side * syBoard;
      ctx.save();
      ctx.beginPath();
      ctx.rect(origin[0] - width / 2, origin[1] - height / 2, width, height);
      if (dashed) ctx.setLineDash([5, 5]);
      const edge = dashed ? 1.5 : Math.min(2.5, cell * 0.08);
      ctx.lineWidth = edge + 2;
      ctx.strokeStyle = dashed ? '#100c2640' : ink;
      ctx.stroke();
      ctx.lineWidth = edge;
      ctx.strokeStyle = dashed ? '#ffffffa6' : 'white';
      ctx.stroke();
      ctx.rect(0, 0, w, h);
      ctx.fillStyle = dashed ? '#100c2640' : '#100c265e';
      ctx.fill('evenodd');
      ctx.restore();
    }

    if (party && answer && !bonus) {
      circle(origin, radius + 5 + 2 * pulse, tint, gold, 3);
      circle(origin, radius + 2, 'transparent', ink, 2);
      const glint = ctx.createRadialGradient(
        origin[0] - radius * 0.35,
        origin[1] - radius * 0.45,
        0,
        ...origin,
        radius + 2,
      );
      glint.addColorStop(0, '#ffffffee');
      glint.addColorStop(0.48, 'transparent');
      glint.addColorStop(1, '#130e364a');
      circle(origin, radius + 2, glint);
    }
    function pin(g: Spot, p = project(g.pos), collecting = false) {
      const inRange = party && !dashed && !!answer && distance(g.pos, target) <= bonusRadius;
      const bubble = bubbles.get(g);
      const r = bubble
        ? Math.min(radius * 0.73, Math.max(5, bubble.radius - 3))
        : radius * (collecting || focus === g ? 0.94 : 0.73);
      if (bubble) p = bubble.center;
      const stroke = collecting || focus === g ? gold : inRange ? '#60ffcc' : 'white';
      ctx.globalAlpha = collecting
        ? 1
        : collection || (orbit && answer && !inRange)
          ? 0.43
          : focus && g !== focus
            ? 0.55
            : 1;
      if (party) {
        if (bubble && r < 8) circle(p, r, ink, stroke, 1);
        else {
          circle(p, r + 1.5, ink, ink, 2);
          circle(p, r, g.fill, stroke, 2);
        }
      } else {
        circle(p, r, ink, cell < 20 ? '' : stroke, 1.5);
      }
      ctx.font = Math.round(bubble ? Math.max(12, r * 1.7) : r * (party ? 1.55 : 1.9)) + 'px VT323';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      if (party && r >= 8) ctx.strokeText(String(g.seat), ...p);
      ctx.fillStyle = 'white';
      ctx.fillText(String(g.seat), ...p);
    }
    for (const g of guesses) if (g !== focus && !collection?.pins.has(g)) pin(g);
    if (focus) pin(focus);
    ctx.globalAlpha = 1;
    if (focus) {
      const ring = party ? radius * (1.4 + 0.18 * pulse) : radius * (1.16 + 0.08 * pulse);
      circle(at, ring, 'transparent', gold, 2);
    }
    if (orbit?.pick) {
      const draft = project(position(orbit.pick));
      circle(draft, radius, orbit.blocked ? 'transparent' : color(orbit.pick), ink, 4);
      circle(draft, radius + 3, 'transparent', orbit.blocked ? '#ff4967' : gold, 3);
    }
    if (orbit) {
      ctx.font = '18px VT323';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4;
      function key(label: string, x: number, fill: string) {
        ctx.strokeText(label, x, 8);
        ctx.fillStyle = fill;
        ctx.fillText(label, x, 8);
      }
      if (answer) key('50+ pts', 10, '#60ffcc');
      if (bubbles.size) key('Locked', answer ? 85 : 10, '#ff93b9');
    }
    if (collection) {
      const { pins, time: ms, combineAt } = collection;
      const size = Math.min(38, w / 11);
      const cx = w / 2,
        cy = h / 2;
      const gatherX = cx - (party ? size * 1.6 : 0);
      ctx.fillStyle = 'rgba(10,7,31,' + 0.57 * clamp((ms - 500) / 600) + ')';
      ctx.fillRect(0, 0, w, h);
      if (ms < 1350) {
        let i = 0;
        for (const g of pins) {
          const [x, y] = project(g.pos);
          const delay = (150 * i) / Math.max(1, pins.size - 1);
          const u = clamp((ms - 720 - delay) / 480);
          const arc = Math.sin(u * Math.PI);
          const p: Screen = [
            mix(x, gatherX, u) + Math.cos(i * 2.4) * radius * 2 * arc,
            mix(y, cy, u) - radius * 3 * arc,
          ];
          i++;
          line([x, y], p, '#ffdb7b8c', 2);
          pin(g, p, true);
        }
      } else if (ms < combineAt) {
        const pop = clamp((ms - 1350) / 140);
        const collide = clamp((ms - combineAt + 230) / 230) ** 2;
        const enter = clamp((ms - 1480) / 240);
        ctx.font = size + 'px "Press Start 2P"';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 7;
        ctx.strokeStyle = ink;
        ctx.fillStyle = gold;
        const x = mix(gatherX, cx, collide);
        ctx.globalAlpha = pop;
        ctx.strokeText(String(pins.size), x, cy);
        ctx.fillText(String(pins.size), x, cy);
        if (party) {
          const x = mix(cx + size * (1.1 + 4 * (1 - enter) ** 2), cx, collide);
          ctx.globalAlpha = enter;
          ctx.fillStyle = '#60ffcc';
          ctx.strokeText('×50', x, cy);
          ctx.fillText('×50', x, cy);
        }
        ctx.globalAlpha = 1;
      } else {
        const burst = clamp((ms - combineAt) / 450);
        ctx.globalAlpha = 1 - burst;
        for (let i = 0; i < 18; i++) {
          const angle = (i * Math.PI) / 9;
          const d = size * (0.7 + (3 + (i % 3)) * burst);
          ctx.fillStyle = i % 2 ? gold : '#60ffcc';
          ctx.fillRect(cx + Math.cos(angle) * d, cy + Math.sin(angle) * d, 5, 5);
        }
        ctx.globalAlpha = 1;
      }
      return [cx, cy];
    }
    if (focus && progress === 1) {
      const occupied = [origin, ...guesses.map((g) => project(g.pos))];
      const step = party ? radius + 32 : Math.min(60, cell);
      const margin = Math.min(42, Math.max(26, w * 0.04)) * (party ? 1.7 : 1);
      for (const d of [step, 2 * step, 3 * step]) {
        for (const [dx, dy] of [
          [0, -d],
          [0, d],
          [d, 0],
          [-d, 0],
        ]) {
          const x = Math.max(margin, Math.min(w - margin, at[0] + dx));
          const y = at[1] + dy;
          if (y < 20 || y > h - 20) continue;
          if (occupied.every(([u, v]) => Math.abs(x - u) > margin + radius || Math.abs(y - v) > 18 + radius))
            return [x, y];
        }
      }
    }
    return at;
  };
}
