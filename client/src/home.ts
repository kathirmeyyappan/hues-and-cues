import type { Mode } from './state';
import { $, button, input } from './ui';
import { JOIN_URL as api } from './join';

if (api) fetch(api + '/warm', { method: 'POST' }).catch(() => {});
const form = $<HTMLFormElement>('#entry');
const name = input('name'),
  code = input('code'),
  watch = input('watch');
const error = $('#error');
const go = button('go');
const rounds = $<HTMLOutputElement>('#rounds');
let mode: Mode = 'standard';
let creating = false,
  joinCode = '',
  createCode = '';
name.value = localStorage.getItem('nickname') ?? '';
code.value = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
code.oninput = () => (code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''));
form.oninput = () => (error.textContent = '');
const roll = () => Array.from({ length: 4 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');
button('dice').onclick = () => (code.value = roll());

function toggle(left: string, right: string, change: (b: boolean) => void) {
  for (const id of [left, right]) {
    button(id).onclick = () => {
      button(left).ariaPressed = String(id === left);
      button(right).ariaPressed = String(id === right);
      change(id === right);
      error.textContent = '';
    };
  }
}
toggle('join', 'create', (create) => {
  if (creating === create) return;
  if (create) joinCode = code.value;
  else createCode = code.value;
  creating = create;
  code.value = create ? createCode || roll() : joinCode;
  $('#settings').hidden = button('dice').hidden = !create;
  go.textContent = create ? 'Create room' : 'Join room';
});
toggle('standard', 'hard', (on) => {
  mode = on ? 'hard' : 'standard';
  $('#explain').textContent = on
    ? 'Guess on a continuous RGB spectrum. Closer guesses score more.'
    : 'Pick a square on the color grid.';
});
function step(n: number) {
  rounds.value = String(n);
  button('less').disabled = n <= 1;
  button('more').disabled = n >= 10;
}
step(1);
button('less').onclick = () => step(+rounds.value - 1);
button('more').onclick = () => step(+rounds.value + 1);
watch.onchange = () => {
  name.disabled = $('#who').hidden = watch.checked;
};
form.onsubmit = async (event) => {
  event.preventDefault();
  const room = code.value,
    label = go.textContent;
  const observer = watch.checked,
    nickname = name.value.trim();
  if (!observer) localStorage.setItem('nickname', nickname);
  const settings = { room, mode, rounds: +rounds.value };
  error.textContent = '';
  go.textContent = 'Connecting…';
  form.inert = true;
  try {
    const res = await fetch(api + (creating ? '/create' : '/join?room=' + room), {
      method: 'POST',
      ...(creating && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) }),
    });
    if (res.status === 404) throw Error('No room with that code. Check it or create one.');
    if (res.status === 409) throw Error('That code is in use. Try a different one.');
    if (!res.ok) throw Error('Could not open room. Please try again.');
    const { url, ticket } = await res.json();
    const dest = new URL(url, location.href);
    dest.searchParams.set('room', room);
    if (!observer) dest.searchParams.set('name', nickname);
    dest.hash = new URLSearchParams({
      home: location.origin + location.pathname,
      ...(ticket && { ticket }),
    }).toString();
    location.assign(dest);
  } catch (e) {
    error.textContent = e instanceof TypeError ? 'Could not reach the lobby. Try again.' : (e as Error).message;
    go.textContent = label;
    form.inert = false;
  }
};
window.onpageshow = (e) => {
  if (e.persisted) location.reload();
};
