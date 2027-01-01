import { $, input } from './ui';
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
  party = false,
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

const width = 720;
const hues = Array.from({ length: width }, (_, i) => rgb(i / (width - 1), 0.5, 1).map((c) => c / 127.5 - 1));
function paint() {
  if (!party) {
    canvas.width = cols * 40;
    canvas.height = rows * 40;
    ctx.fillStyle = '#201637';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        ctx.fillStyle = color([x, y]);
        ctx.fillRect(x * 40 + 1, y * 40 + 1, 38, 38);
      }
    return;
  }
  const w = (canvas.width = width),
    h = (canvas.height = 384);
  const img = ctx.createImageData(w, h);
  const locked = ['guess', 'encore'].includes(state.phase)
    ? state.guesses.map((g) => rgb(...(g.point as [number, number, number])))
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
    for (const p of locked) {
      const d = (r - p[0]) ** 2 + (g - p[1]) ** 2 + (b - p[2]) ** 2;
      nearest = Math.min(nearest, d);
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
}

const pct = (x: number) => 100 * x + '%';
function mark(point: Point, kind: string) {
  const el = document.createElement('div');
  el.className = 'marker ' + kind;
  const [x, y] = point;
  el.style.left = pct(party ? x : (x + 0.5) / cols);
  el.style.top = pct(party ? 1 - y : (y + 0.5) / rows);
  el.style.setProperty('--color', color(point));
  markers.append(el);
  return el;
}

export function highlight(name: string | null) {
  for (const pin of document.querySelectorAll<HTMLElement>('[data-player]')) {
    pin.classList.toggle('highlight', pin.dataset.player === name);
  }
}

function pins() {
  markers.replaceChildren();
  depth.replaceChildren();
  for (const g of state.guesses) {
    const el = mark(g.point, 'pin' + (g.name === state.you ? ' mine' : ''));
    el.textContent = String(numberOf(state, g.name));
    el.title = g.name + ' · Guess ' + g.pass + (party ? ' · ' + Math.round(g.point[2]! * 100) + '% saturation' : '');
    el.dataset.player = g.name;
    if (party) {
      el.style.background = color(g.point);
      const dot = el.cloneNode(true) as HTMLElement;
      dot.style.left = pct(g.point[2]!);
      dot.style.top = '50%';
      depth.append(dot);
    }
  }
  if (state.target && (party || ['reveal', 'finished'].includes(state.phase))) {
    if (!party) mark(state.target, 'frame');
    mark(state.target, 'bullseye');
  }
}

function render() {
  markers.querySelector('.cursor')?.remove();
  const conflict = pick ? conflictAt(pick) : undefined;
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
  party = s.settings.mode === 'party';
  map.classList.toggle('active', active);
  map.tabIndex = active ? 0 : -1;
  if (!active || reset) pick = null;
  if (reset) {
    saturation = s.target?.[2] ?? 0.78;
    sat.value = String(saturation * 1000);
  }
  if (repaint) {
    paint();
    pins();
  }
  render();
}

function drag(e: PointerEvent) {
  const rect = map.getBoundingClientRect();
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const x = clamp((e.clientX - rect.left) / rect.width),
    y = clamp((e.clientY - rect.top) / rect.height);
  pick = party
    ? [x, 1 - y, saturation]
    : [Math.min(cols - 1, Math.floor(x * cols)), Math.min(rows - 1, Math.floor(y * rows))];
  render();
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
  const [x, y] = pick ?? (party ? [0.5, 0.5] : [15, 8]);
  const bump = (v: number, max = 1) => Math.min(max, Math.max(0, v));
  pick = party
    ? [bump(x + dx / 360), bump(y - dy / 200), saturation]
    : [bump(x + dx, cols - 1), bump(y + dy, rows - 1)];
  render();
};
let frame = 0;
sat.oninput = () => {
  saturation = +sat.value / 1000;
  if (active && pick) pick = [pick[0], pick[1], saturation];
  render();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(paint);
};
