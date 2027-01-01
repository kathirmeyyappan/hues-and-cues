import { button } from './ui';

const toggle = button('sound');
let context: AudioContext | undefined;
let enabled = localStorage.getItem('sound') !== 'off';

function updateToggle() {
  toggle.ariaPressed = String(enabled);
  toggle.title = enabled ? 'Mute sound effects' : 'Enable sound effects';
}

function unlock() {
  if (!enabled || !window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
}

function chirp(from: number, to: number, duration: number, volume = 0.08, delay = 0) {
  if (!enabled || !context || context.state !== 'running') return;
  const start = context.currentTime + delay;
  const tone = context.createOscillator();
  const gain = context.createGain();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(from, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  tone.connect(gain).connect(context.destination);
  tone.start(start);
  tone.stop(start + duration);
}

export const sound = {
  turn(picker: boolean) {
    chirp(600, 840, 0.14, 0.1);
    if (picker) chirp(900, 1100, 0.18, 0.1, 0.13);
  },
  tick: (last: boolean) => chirp(last ? 960 : 740, 560, last ? 0.1 : 0.06, 0.06),
  place: () => chirp(530, 650, 0.065, 0.05),
  blocked: () => chirp(300, 165, 0.14),
  lock: () => chirp(470, 320, 0.085, 0.05),
  reveal: () => chirp(400, 780, 0.25),
  penalty: () => chirp(360, 140, 0.28),
  score(amount: number) {
    if (amount < 0) sound.penalty();
    else if (amount > 0) chirp(720, 940, 0.125, 0.065);
    else chirp(320, 290, 0.06, 0.04);
  },
  standings: (final: boolean) => chirp(510, final ? 1020 : 680, final ? 0.32 : 0.18),
};

toggle.hidden = !window.AudioContext;
updateToggle();
document.addEventListener('pointerdown', unlock, true);
document.addEventListener('keydown', unlock, true);
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element && event.target.closest('button');
  if (target === toggle) {
    enabled = !enabled;
    localStorage.setItem('sound', enabled ? 'on' : 'off');
    updateToggle();
    if (!enabled) {
      void context?.close();
      context = undefined;
    }
  }
  unlock();
  if (target) chirp(1100, 290, 0.065);
});
