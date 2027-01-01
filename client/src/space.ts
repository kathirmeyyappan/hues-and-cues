import { color } from './board';
import { distance, position, scene } from './scene';
import { type Point, type State, numberOf } from './state';
import { $, input } from './ui';

const space = $<HTMLCanvasElement>('#space');
const zoom = input('zoom');
let yaw = -0.72,
  pitch = 0.38;
let paint: (() => void) | undefined;

export function setView(s: State, enabled: boolean, rolling: boolean) {
  const picking = s.phase === 'choose' && s.you === s.sayer;
  const visible =
    s.settings.mode === 'party' && !picking && !s.rejected && !['lobby', 'vote', 'invalid'].includes(s.phase);
  const rgb = visible && enabled && !rolling;
  $('#tools').hidden = !visible;
  $('.views').hidden = rolling;
  $('#slice').hidden = !visible || rgb;
  $('#orbit').hidden = space.hidden = !rgb;
  $('#map').inert = rgb;
  $('#hsl').ariaPressed = String(!rgb);
  $('#rgb').ariaPressed = String(rgb);
  paint = undefined;
  return rgb;
}

export function resetSpace(sayer: boolean) {
  zoom.value = sayer ? '210' : '100';
  yaw = -0.72;
  pitch = 0.38;
}

export function showSpace(s: State, pick: Point | null, blocked: boolean) {
  const pins = s.guesses.map((g) => ({ pos: position(g.point), seat: numberOf(s, g.name), fill: color(g.point) }));
  const draw = scene(space, s.target, pins, s.bonusRadius);
  const radius = ['guess', 'encore'].includes(s.phase) ? s.radius : 0;
  paint = () => draw(-1, 1, 0, null, { yaw, pitch, zoom: +zoom.value / 100, radius, pick, blocked });
  paint();
  if (s.target && radius) {
    const target = position(s.target);
    const seats = new Set(pins.filter((p) => distance(p.pos, target) <= s.bonusRadius).map((p) => p.seat));
    $('#prompt').textContent = seats.size + ' in range · +' + 50 * seats.size + ' pts';
  }
}

new ResizeObserver(() => paint?.()).observe(space);
zoom.oninput = () => paint?.();

function rotate(dx: number, dy: number) {
  yaw += dx;
  pitch = Math.min(1.53, Math.max(-1.53, pitch + dy));
  paint?.();
}

let lastX = 0,
  lastY = 0;
space.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  space.setPointerCapture(e.pointerId);
  lastX = e.clientX;
  lastY = e.clientY;
};
space.onpointermove = (e) => {
  if (!space.hasPointerCapture(e.pointerId)) return;
  rotate((e.clientX - lastX) / 110, (e.clientY - lastY) / 110);
  lastX = e.clientX;
  lastY = e.clientY;
};
space.onkeydown = (e) => {
  const dx = +(e.key === 'ArrowRight') - +(e.key === 'ArrowLeft');
  const dy = +(e.key === 'ArrowDown') - +(e.key === 'ArrowUp');
  if (!dx && !dy) return;
  e.preventDefault();
  rotate(dx * 0.1, dy * 0.1);
};
