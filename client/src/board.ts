import { $, input } from './ui';
import { sound } from './sound';
import { type Guess, type Point, type State, numberOf } from './state';

const cols = 30,
  rows = 16;
const map = $('#map'),
  canvas = $<HTMLCanvasElement>('canvas'),
  markers = $('#markers');
const ctx = canvas.getContext('2d')!;
const sat = input('sat');
const depth = $('#depth');
let state: State,
  active = false,
  continuous = false,
  saturation = 0.78;
let pick: Point | null = null;
let changed: (point: Point | null, conflict?: Guess) => void;

export function rgb(h: number, l: number, s: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h * 12) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

export function color(point: Point) {
  const [x, y, s] = point;
  if (s !== undefined) return 'rgb(' + rgb(x, y, s).join(',') + ')';
  const light = 88 - y * 4.6;
  return 'hsl(' + ((x * 11 + 350) % 360) + ' ' + (88 - Math.abs(7 - y) * 3) + '% ' + light + '%)';
}

function conflictAt(p: Point) {
  if (p.length === 2) return state.guesses.find((g) => g.point[0] === p[0] && g.point[1] === p[1]);
  const [r, g, b] = rgb(...p);
  return state.guesses.find(({ point }) => {
    const [u, v, w] = rgb(...(point as [number, number, number]));
    return Math.hypot(r - u, g - v, b - w) < state.radius;
  });
}

const tiles = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => color([x, y])));

export function fitCanvas(canvas: HTMLCanvasElement, scale = devicePixelRatio) {
  const rect = canvas.getBoundingClientRect();
  const pixel = (v: number) => Math.round(Math.round(v) * scale);
  const w = pixel(rect.right) - pixel(rect.left);
  const h = pixel(rect.bottom) - pixel(rect.top);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return { w: w / scale, h: h / scale };
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  left = 0,
  top = 0,
  dx = ctx.canvas.width / devicePixelRatio / cols,
  dy = ctx.canvas.height / devicePixelRatio / rows,
) {
  const gap = Math.max(1, Math.round(devicePixelRatio * 0.75));
  const edge = (v: number) => Math.round(v * devicePixelRatio - gap / 2);
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = '#201637';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let y = 0; y < rows; y++) {
    const y0 = edge(top + y * dy) + gap;
    const y1 = edge(top + (y + 1) * dy);
    if (y1 <= 0 || y0 >= ctx.canvas.height) continue;
    for (let x = 0; x < cols; x++) {
      const x0 = edge(left + x * dx) + gap;
      const x1 = edge(left + (x + 1) * dx);
      if (x1 <= 0 || x0 >= ctx.canvas.width) continue;
      ctx.fillStyle = tiles[y][x];
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  ctx.restore();
}

new ResizeObserver(() => {
  if (!continuous) paint();
}).observe(canvas);

const width = 720;
const hues = Array.from({ length: width }, (_, i) => rgb(i / (width - 1), 0.5, 1).map((c) => c / 127.5 - 1));
type Center = [number, number];

function centers({ counts, sums }: { counts: Uint16Array; sums: Uint32Array }): Center[] {
  const result: Center[] = [];
  // A lock that crosses the hue seam has a visible piece at each edge.
  for (let x = 0; x < width; x++) {
    if (!counts[x]) continue;
    let total = 0,
      weighted = 0;
    while (counts[x]) {
      total += counts[x];
      weighted += x * counts[x];
      x++;
    }
    const mid = Math.round(weighted / total);
    result.push([mid / (width - 1), sums[mid] / counts[mid] / (canvas.height - 1)]);
  }
  return result;
}

function paint() {
  if (!continuous) {
    fitCanvas(canvas);
    drawGrid(ctx);
    return;
  }
  const w = (canvas.width = width),
    h = (canvas.height = 384);
  const img = ctx.createImageData(w, h);
  const locked = ['guess', 'encore'].includes(state.phase)
    ? state.guesses.map((g) => ({
        pos: rgb(...(g.point as [number, number, number])),
        counts: new Uint16Array(w),
        sums: new Uint32Array(w),
      }))
    : [];
  const target = state.target?.length === 3 ? rgb(...state.target) : null;
  const feather = 2.5;
  const outer = state.radius + feather;
  const outerSquared = outer ** 2;
  for (let i = 0; i < w * h; i++) {
    const l = 1 - Math.floor(i / w) / (h - 1);
    const intensity = saturation * Math.min(l, 1 - l) * 255;
    const base = l * 255;
    const c = hues[i % w];
    const r = base + intensity * c[0],
      g = base + intensity * c[1],
      b = base + intensity * c[2];
    let nearest = outerSquared;
    let owner;
    for (const lock of locked) {
      const p = lock.pos;
      const d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
      if (d < nearest) {
        nearest = d;
        owner = lock;
      }
    }
    if (owner && nearest < state.radius ** 2) {
      owner.counts[i % w]++;
      owner.sums[i % w] += Math.floor(i / w);
    }
    let shade = 1;
    if (nearest < outerSquared) {
      const t = Math.min(1, (outer - Math.sqrt(nearest)) / (2 * feather));
      shade -= 0.4 * t * t * (3 - 2 * t);
    }
    if (target && (r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2 > state.bonusRadius ** 2) {
      shade *= 0.72;
    }
    img.data[4 * i] = r * shade;
    img.data[4 * i + 1] = g * shade;
    img.data[4 * i + 2] = b * shade;
    img.data[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return locked.map(centers);
}

const pct = (x: number) => 100 * x + '%';
function mark(point: Point, kind: string) {
  const el = document.createElement('div');
  el.className = 'marker ' + kind;
  const [x, y] = point;
  el.style.left = pct(continuous ? x : (x + 0.5) / cols);
  el.style.top = pct(continuous ? 1 - y : (y + 0.5) / rows);
  el.style.setProperty('--color', color(point));
  markers.append(el);
  return el;
}

export function highlight(name: string | null) {
  for (const pin of document.querySelectorAll<HTMLElement>('[data-player]')) {
    pin.classList.toggle('highlight', pin.dataset.player === name);
  }
}

export function preview(point: Point) {
  markers.querySelector('.bullseye')?.remove();
  if (point.length === 3) {
    saturation = point[2];
    paint();
  }
  mark(point, 'bullseye');
}

function pins(locations: Center[][] = []) {
  const cursor = markers.querySelector('.cursor');
  markers.replaceChildren();
  depth.replaceChildren();
  const { target } = state;
  const scoring = !continuous && ['reveal', 'finished'].includes(state.phase);
  if (target && scoring) {
    mark(target, 'guide');
    mark(target, 'frame');
  }
  for (const [i, g] of state.guesses.entries()) {
    const el = mark(g.point, 'pin' + (g.name === state.you ? ' mine' : ''));
    el.textContent = String(numberOf(state, g.name));
    el.title =
      g.name + ' · Guess ' + g.pass + (continuous ? ' · ' + Math.round(g.point[2]! * 100) + '% saturation' : '');
    el.dataset.player = g.name;
    if (continuous) {
      el.style.background = color(g.point);
      const dot = el.cloneNode(true) as HTMLElement;
      dot.style.left = pct(g.point[2]!);
      dot.style.top = '50%';
      depth.append(dot);
      locations[i]?.forEach(([x, y], part) => {
        const pin = part ? (el.cloneNode(true) as HTMLElement) : el;
        pin.style.left = pct(x);
        pin.style.top = pct(y);
        if (part) markers.append(pin);
      });
    }
  }
  if (target && !scoring) mark(target, 'bullseye');
  if (cursor) markers.append(cursor);
}

let blocked = false;
function render(select = false) {
  markers.querySelector('.cursor')?.remove();
  const conflict = pick ? conflictAt(pick) : undefined;
  if (conflict && (!blocked || select)) sound.blocked();
  else if (select && !conflict) sound.place();
  blocked = !!conflict;
  if (active && pick) mark(pick, 'cursor' + (conflict ? ' taken' : ''));
  const [x, y] = pick ?? state.target ?? [0.55, 0.5];
  sat.style.background = 'linear-gradient(to right,' + color([x, y, 0]) + ',' + color([x, y, 1]) + ')';
  $('#slice output').textContent = Math.round(saturation * 100) + '%';
  changed(pick, conflict);
}

export function board(s: State, enabled: boolean, onPick: typeof changed) {
  const reset = state?.step !== s.step;
  const repaint = reset || state.guesses.length !== s.guesses.length;
  state = s;
  active = enabled;
  changed = onPick;
  continuous = s.settings.mode === 'hard';
  map.classList.toggle('standard', !continuous);
  map.classList.toggle('active', active);
  map.tabIndex = active ? 0 : -1;
  if (!active || reset) pick = null;
  if (reset) {
    saturation = s.target?.[2] ?? 0.78;
    sat.value = String(saturation * 1000);
  }
  if (repaint) pins(paint());
  render();
}

function drag(e: PointerEvent) {
  const rect = map.getBoundingClientRect();
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const x = clamp((e.clientX - rect.left) / rect.width),
    y = clamp((e.clientY - rect.top) / rect.height);
  pick = continuous
    ? [x, 1 - y, saturation]
    : [Math.min(cols - 1, Math.floor(x * cols)), Math.min(rows - 1, Math.floor(y * rows))];
  render(e.type === 'pointerdown');
}
map.onpointerdown = (e) => {
  if (!active || !e.isPrimary || e.button !== 0) return;
  map.setPointerCapture(e.pointerId);
  drag(e);
};
map.onpointermove = (e) => {
  if (active && map.hasPointerCapture(e.pointerId)) drag(e);
};
map.onkeydown = (e) => {
  if (!active) return;
  if (e.key === 'Enter') {
    $('#action').click();
    return;
  }
  const dx = +(e.key === 'ArrowRight') - +(e.key === 'ArrowLeft'),
    dy = +(e.key === 'ArrowDown') - +(e.key === 'ArrowUp');
  if (!dx && !dy) return;
  e.preventDefault();
  const [x, y] = pick ?? (continuous ? [0.5, 0.5] : [15, 8]);
  const bump = (v: number, max = 1) => Math.min(max, Math.max(0, v));
  pick = continuous
    ? [bump(x + dx / 360), bump(y - dy / 200), saturation]
    : [bump(x + dx, cols - 1), bump(y + dy, rows - 1)];
  render(!e.repeat);
};
let frame = 0;
sat.onchange = () => {
  if (active && pick && !blocked) sound.place();
};
sat.oninput = () => {
  saturation = +sat.value / 1000;
  if (active && pick) pick = [pick[0], pick[1], saturation];
  render();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => pins(paint()));
};
