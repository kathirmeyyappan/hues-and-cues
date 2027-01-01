import { color, rgb } from './board';
import { type Point } from './state';

type Vec = [number, number, number];
type Screen = [number, number];

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (t: number) => Math.max(0, Math.min(1, t));
export const position = (p: Point): Vec => (p.length === 3 ? rgb(...p) : [p[0] + 0.5, p[1] + 0.5, 0]);
export const distance = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export type Spot = { pos: Vec; fill: string; seat: number };

export function scene(canvas: HTMLCanvasElement, board: HTMLCanvasElement, answer: Point, guesses: Spot[]) {
  const ctx = canvas.getContext('2d')!;
  const party = answer.length === 3;
  const target = position(answer);
  const ink = '#100c26';
  const gold = '#ffdc80';
  const tint = color(answer);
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
    const pos = spot?.pos ?? target;
    const d = distance(pos, target);
    const center = target.map((v, i) => mix(v, pos[i], party ? 0.58 : 0.76)) as Vec;
    if (party && d > 1) {
      const angle = Math.atan2(pos[2] - target[2], pos[0] - target[0]);
      yaw = angle + Math.round((yaw - angle) / Math.PI) * Math.PI;
    }
    return { center, yaw, span: party ? (spot ? Math.max(58, d * 1.56) : 210) : spot ? 6 : 7.5 };
  }
  const wide = { center: (party ? [127.5, 127.5, 127.5] : [15, 8, 0]) as Vec, yaw: -1.12, span: party ? 510 : 16 };
  const views = [wide];
  // Overview, target, each guess, sayer bonus, overview.
  for (const spot of [null, ...guesses, null]) views.push(camera(spot, views.at(-1)!.yaw + 0.22));
  views.push({ ...wide, yaw: views.at(-1)!.yaw });

  return (index: number, progress: number, time: number): Screen => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const prev = views[index + 1],
      next = views[index + 2];
    const arc = index > 0 && index <= guesses.length ? Math.sin(Math.PI * progress) : 0;
    const span = mix(prev.span, next.span, progress) * (1 + 0.34 * arc);
    const center = next.center.map((v, i) => mix(prev.center[i], v, progress));
    const yaw = mix(prev.yaw, next.yaw, progress) + 0.28 * Math.sin(time * 1.23);
    const pitch = 0.38 + 0.14 * Math.sin(1.4 * time);
    const cosYaw = Math.cos(yaw),
      sinYaw = Math.sin(yaw),
      cosPitch = Math.cos(pitch),
      sinPitch = Math.sin(pitch);
    const sx = (w / 30) * (16 / span),
      syBoard = h / span;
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

    const focus = guesses[index];
    const origin = project(target);
    const at = focus ? project(focus.pos) : origin;
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    const radius = Math.min(18, w / 28);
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
      ctx.globalAlpha = 1;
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
      for (const g of guesses) line(origin, project(g.pos), '#c9caff35');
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
      halo(origin, radius * (5 + pulse), tint);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(...origin, radius * 2.4, radius * 0.9, time * 0.6 + (i * Math.PI) / 3, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffefba75';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else {
      ctx.drawImage(board, left, top, 30 * sx, 16 * syBoard);
      const x = origin[0] - 1.5 * sx,
        y = origin[1] - 1.5 * syBoard;
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(x, y, 3 * sx, 3 * syBoard);
      ctx.fillStyle = '#100c265e';
      ctx.fill('evenodd');
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      ctx.strokeRect(x, y, 3 * sx, 3 * syBoard);
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, 3 * sx, 3 * syBoard);
    }

    circle(origin, radius + 5 + 2 * pulse, tint, gold, 3);
    circle(origin, radius + 2, 'transparent', ink, 2);
    if (party) {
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
    function pin(g: Spot) {
      const p = project(g.pos);
      const r = radius * (focus === g ? 0.94 : 0.73);
      ctx.globalAlpha = focus && g !== focus ? 0.55 : 1;
      circle(p, r + 1.5, ink, ink, 2);
      circle(p, r, party ? g.fill : ink, focus === g ? gold : 'white', 2);
      ctx.font = Math.round(r * 1.55) + 'px VT323';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 3;
      ctx.strokeText(String(g.seat), ...p);
      ctx.fillStyle = 'white';
      ctx.fillText(String(g.seat), ...p);
    }
    for (const g of guesses) if (g !== focus) pin(g);
    if (focus) pin(focus);
    ctx.globalAlpha = 1;
    if (focus) circle(at, radius * (1.4 + 0.18 * pulse), 'transparent', gold, 2);
    return at;
  };
}
