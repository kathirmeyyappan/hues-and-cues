import { button } from './ui';

const toggle = button('sound');
let context: AudioContext | undefined;
let enabled = localStorage.getItem('sound') !== 'off';

function updateToggle() {
  toggle.ariaPressed = String(enabled);
  toggle.title = enabled ? 'Mute sound effects' : 'Enable sound effects';
}

function chirp(from: number, to: number, duration: number, delay = 0) {
  if (!enabled || !context || context.state === 'closed') return;
  const start = context.currentTime + delay;
  const tone = context.createOscillator();
  const gain = context.createGain();
  tone.type = 'triangle';
  tone.frequency.setValueAtTime(from, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.12, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  tone.connect(gain).connect(context.destination);
  tone.start(start);
  tone.stop(start + duration);
}

export function turnAlert(picker: boolean) {
  chirp(600, 840, 0.14);
  if (picker) chirp(900, 1250, 0.21, 0.13);
}

toggle.hidden = !window.AudioContext;
updateToggle();
document.addEventListener('click', (event) => {
  const target = event.target instanceof Element && event.target.closest('button');
  if (!target || !window.AudioContext) return;
  if (target === toggle) {
    enabled = !enabled;
    localStorage.setItem('sound', enabled ? 'on' : 'off');
    updateToggle();
  }
  if (!enabled) return;
  context ??= new AudioContext();
  if (context.state !== 'running') void context.resume();
  chirp(1100, 290, 0.065);
});
