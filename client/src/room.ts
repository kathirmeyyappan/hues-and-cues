import { $, button, input } from './ui';
import { board, color, highlight, preview } from './board';
import { type State, type Point, numberOf, signed, voteTally } from './state';
import { reveal } from './reveal';
import { cueAlert } from './sound';
import { setView, resetSpace, showSpace } from './space';
import './room.css';

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const room = params.get('room')!;
const homeKey = 'home:' + room;
if (hash.has('home')) sessionStorage.setItem(homeKey, hash.get('home')!);
const home = new URL(sessionStorage.getItem(homeKey) ?? './', location.href);
if (!['https:', 'http:'].includes(home.protocol)) throw Error('Invalid home link');
$<HTMLAnchorElement>('.leave').href = home.href;
home.searchParams.set('room', room);
params.delete('modal_session_token');
history.replaceState(null, '', '?' + params);
const secret = (sessionStorage.tabKey ??= Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'));
const notice = $('#notice');
let timer = 0,
  deadline = 0;
function toast(text: string, keep = false) {
  clearTimeout(timer);
  notice.textContent = text;
  if (!keep) timer = window.setTimeout(() => (notice.textContent = ''), 2600);
}
button('share').onclick = button('invite').onclick = async () => {
  try {
    await navigator.clipboard.writeText(home.href);
    toast('Invite link copied!');
  } catch {
    prompt('Invite link', home.href);
  }
};
function tick() {
  const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  $('#clock').textContent = deadline ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : '';
  $('#clock').classList.toggle('low', left <= 10);
}
setInterval(tick, 200);

let socket: WebSocket, state: State;
function send(type: string, body: object = {}) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, step: state.step, ...body }));
}
function connect() {
  const url = new URL('/ws', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = params.toString();
  socket = new WebSocket(url);
  socket.onopen = () => socket.send(JSON.stringify({ key: secret, ticket: hash.get('ticket') }));
  socket.onmessage = (e) => {
    const data = JSON.parse(e.data);
    if (data.fatal) {
      socket.onclose = null;
      $('#game').hidden = true;
      return toast(data.fatal + ' Use Home to rejoin.', true);
    }
    if (data.error) return toast(data.error);
    if (!state || data.step !== state.step || notice.textContent === 'Reconnecting…') toast('');
    show(data);
  };
  socket.onclose = (e) => {
    if (e.code === 4001) {
      $('#game').hidden = true;
      return toast('Room opened in another tab.', true);
    }
    toast('Reconnecting…', true);
    setTimeout(connect, 1800);
  };
}

function element(tag: string, text: string, cls = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
}
function badge(s: State, name: string) {
  const icon = element('span', String(numberOf(s, name)), 'badge');
  icon.dataset.player = name;
  return icon;
}

function scores(s: State, publicTarget: boolean, rolling: boolean) {
  const total = (p: State['players'][number]) => p.score - (rolling ? p.gained : 0);
  const sorted = [...s.players].sort((a, b) => total(b) - total(a));
  $('#count').textContent = String(sorted.length);
  $('#players').replaceChildren(
    ...sorted.map((p) => {
      const row = document.createElement('li');
      row.dataset.seat = String(numberOf(s, p.name));
      row.onpointerenter = () => highlight(p.name);
      row.onpointerleave = () => highlight(null);
      const details = element('div', '');
      details.append(element('span', p.name, 'name'));
      if (p.name === s.you) row.className = 'me';
      const label = p.name === s.sayer ? 'Color picker' : p.name === s.you ? 'You' : '';
      const guesses = s.guesses.filter((g) => g.name === p.name);
      const line = element('div', p.online ? label : 'Away', 'label');
      for (const g of guesses) {
        const sample = element('span', '', 'sample');
        sample.style.background = color(g.point);
        sample.title = 'Guess ' + g.pass;
        line.append(sample);
        if (g.points !== null && !rolling) {
          sample.title += ' · ' + g.points + ' pts';
          line.append(String(g.points));
        }
      }
      if (line.textContent || line.children.length) details.append(line);
      row.append(badge(s, p.name), details);
      if (publicTarget) row.append(element('span', signed(p.gained), p.gained < 0 ? 'gain loss' : 'gain'));
      row.append(element('b', String(total(p))));
      return row;
    }),
  );
  $('#audience').textContent = s.watching + ' watching';
  return sorted.filter((p) => p.score === sorted[0].score).map((p) => p.name);
}

let selected = -1;
const say = $<HTMLFormElement>('#say'),
  cue = input('cue');
say.onsubmit = (e) => {
  e.preventDefault();
  cue.value = cue.value.trim().replace(/\s+/g, ' ');
  if (!cue.reportValidity()) return;
  send('hint', { text: cue.value, index: selected });
};
button('skip').onclick = () => send('reveal');
button('valid').onclick = () => send('vote', { valid: true });
button('invalid').onclick = () => send('vote', { valid: false });
function compose(s: State) {
  const first = s.phase === 'choose';
  selected = -1;
  cue.value = '';
  cue.placeholder = first ? 'One-word cue' : 'One or two words';
  cue.ariaLabel = first ? 'First cue, one word' : 'Second cue, one or two words';
  $('#encore').hidden = first;
  button('skip').hidden = first;
  button('send').textContent = first ? 'Send cue' : 'Send cue 2';
  button('send').disabled = first;
  $('#choices').replaceChildren(
    ...s.choices.map((pt, i) => {
      const el = element('button', '', 'choice') as HTMLButtonElement;
      el.type = 'button';
      el.ariaLabel = 'Color ' + (i + 1);
      el.style.background = color(pt);
      el.onclick = () => {
        selected = i;
        preview(pt);
        for (const b of document.querySelectorAll('.choice')) b.ariaPressed = String(el === b);
        button('send').disabled = false;
        cue.focus();
      };
      return el;
    }),
  );
}

const action = button('action');
let preferRGB = false;
for (const id of ['hsl', 'rgb']) {
  button(id).onclick = () => {
    preferRGB = id === 'rgb';
    show(state);
  };
}

let stopReveal: (() => void) | undefined;

function finishReveal() {
  stopReveal?.();
  stopReveal = undefined;
  show(state);
}

function show(s: State) {
  const previous = state;
  const next = previous?.step !== s.step;
  state = s;
  if (stopReveal) {
    if (!next) return;
    stopReveal();
    stopReveal = undefined;
  }
  const { phase, you, sayer, settings, hints, guesses, players } = s;
  const publicTarget = phase === 'reveal' || phase === 'finished';
  const animate =
    publicTarget &&
    next &&
    !!previous &&
    (s.rejected || (!!s.target && guesses.length > 0)) &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#game').classList.toggle('rejected', s.rejected);
  $('#game').classList.toggle('finished', phase === 'finished' && !animate);
  const own = !!you && you === sayer;
  const penalty = settings.mode === 'party' ? '50 points' : '1 point';
  if (previous?.turn !== s.turn) {
    preferRGB = own;
    resetSpace(own);
  }
  const rgb = setView(s, preferRGB, animate);
  const mine = guesses.find((g) => g.name === you && g.pass === hints.length);
  const active = phase === 'guess' && !!you && !own && !mine;
  const done = guesses.filter((g) => g.pass === hints.length).length;
  const progress = done + ' of ' + (players.length - 1) + ' locked in';
  const winners = scores(s, publicTarget, animate);
  deadline = s.remaining ? performance.now() + s.remaining * 1000 : 0;
  tick();
  $('#game').hidden = false;
  $('#code').textContent = $('#lobby h2').textContent = room;
  $('#mode').textContent = settings.mode;
  $('#turn').textContent = s.turn
    ? 'Turn ' + s.turn + ' / ' + players.length * settings.rounds
    : settings.rounds + ' turn' + (settings.rounds === 1 ? '' : 's') + ' each';
  $('#role').textContent = you ?? 'Observer';
  $('#lobby').hidden = phase !== 'lobby';
  const voting = phase === 'vote' || phase === 'invalid';
  $('#ballot').hidden = !voting;
  say.hidden = !(own && (phase === 'choose' || phase === 'encore'));
  if (next) {
    const encore = own && phase === 'encore';
    $('.play').classList.toggle('encore', encore);
    $(encore ? '#auto-reveal' : '.meta').append($('#clock'));
    if (voting) $('#ballot').prepend($('#hints'));
    else $('.headline').append($('#hints'));
    if (!say.hidden) compose(s);
    if (encore) {
      cueAlert();
      say.scrollIntoView({ block: 'nearest' });
    }
  }
  $('#hints').textContent = voting || s.rejected ? hints.at(-1)! : hints.join('  ·  ');
  const status = $('#status'),
    prompt = $('#prompt'),
    chip = $('#chip');
  chip.hidden = action.hidden = true;
  action.disabled = false;
  function swatch(pt: Point) {
    chip.hidden = false;
    chip.style.background = color(pt);
  }
  function offer(label: string, type: string, body: object = {}) {
    action.textContent = label;
    action.hidden = false;
    action.onclick = () => send(type, body);
  }
  if (s.target) swatch(s.target);
  switch (phase) {
    case 'lobby':
      status.textContent = 'Waiting for players';
      prompt.textContent =
        players.length < 2
          ? 'You need at least two players.'
          : s.hosting
            ? 'Everyone here?'
            : 'Waiting for the game to start.';
      if (s.hosting) {
        offer('Start game', 'start');
        action.disabled = players.length < 2;
      }
      break;
    case 'choose':
      status.textContent = own ? 'Choose a color' : 'Waiting for ' + sayer + ' to pick a color';
      prompt.textContent = own ? 'Avoid color names and positions.' : 'Get ready for a one-word cue.';
      break;
    case 'vote':
    case 'invalid': {
      const invalid = phase === 'invalid';
      const eligible = !!you && !own;
      status.textContent = sayer + ' · Cue ' + hints.length;
      $('#ballot').classList.toggle('sayer', own);
      $('#ballot').classList.toggle('invalid', invalid);
      $('#tally').textContent = voteTally(s);
      $('#voters').replaceChildren(
        ...players
          .filter((p) => p.name !== sayer)
          .map(({ name }) => {
            const icon = badge(s, name);
            const voted = s.voters.includes(name);
            icon.classList.toggle('voted', voted);
            icon.title = name + (voted ? ' · Voted' : ' · Waiting');
            icon.ariaLabel = icon.title;
            return icon;
          }),
      );
      $('#ballot .actions').hidden = $('#ballot p').hidden = invalid || !eligible || s.vote !== null;
      if (invalid) {
        $('#question').textContent = 'Hint invalid';
        prompt.textContent = sayer + ' will lose ' + penalty + ' and skip this turn.';
        break;
      }
      $('#question').textContent = !eligible
        ? 'Voting in progress'
        : s.vote === null
          ? 'Does this hint break the rules?'
          : s.vote
            ? 'You voted valid'
            : 'You voted invalid';
      const left = players.length - 1 - s.voters.length;
      prompt.textContent =
        s.invalidVotes >= 2
          ? 'Waiting for ' + left + ' more vote' + (left === 1 ? '.' : 's.')
          : players.length === 2
            ? 'One vote alone can’t reject a hint.'
            : 'Two invalid votes cost the color picker ' + penalty + ' and skip this turn.';
      break;
    }
    case 'guess':
      status.textContent = own
        ? progress + (hints.length === 1 ? ' · Cue 2 is next' : '')
        : sayer + ' · Cue ' + hints.length;
      if (mine) swatch(mine.point);
      if (!active) prompt.textContent = own ? 'Your target' : (mine ? 'Locked in!  ' : '') + progress;
      break;
    case 'encore':
      status.textContent = own ? 'First cue' : 'Waiting for ' + sayer + ' to decide';
      prompt.textContent = own ? 'Your target  ·  ' + progress : 'The color picker can send cue 2 or reveal now.';
      break;
    default: {
      if (animate) break;
      if (s.rejected) {
        status.textContent = 'Hint invalid';
        prompt.textContent = sayer + ' lost ' + penalty + ' · Turn skipped';
      } else if (!s.target) {
        const timeout = (own ? 'You' : sayer) + ' ran out of time';
        status.textContent = timeout;
        prompt.textContent =
          phase === 'finished'
            ? timeout + ' before sending the first cue. No points this turn.'
            : 'No first cue submitted. No points this turn.';
      } else {
        status.textContent = 'Color revealed';
        prompt.textContent =
          'Target  ·  ' + sayer + ' earned ' + players.find((p) => p.name === sayer)!.gained + ' pts';
      }
      if (phase === 'finished') status.textContent = winners.join(' & ') + (winners.length === 1 ? ' wins!' : ' tie!');
      if (s.hosting) phase === 'finished' ? offer('Play again', 'replay') : offer('Next turn', 'next');
      else if (phase === 'reveal' && !s.rejected) prompt.textContent += '  ·  Waiting for the next turn';
    }
  }
  board(s, active, (point, conflict) => {
    prompt.classList.toggle('warning', !!conflict);
    if (rgb) showSpace(s, point, !!conflict);
    if (!active) return;
    if (point) swatch(point);
    if (rgb) {
      prompt.textContent = conflict ? 'Inside a locked bubble.' : 'Pick on the HSL map.';
      return;
    }
    let message = point ? 'Your guess  ·  ' + progress : 'Tap or drag to pick a color.';
    if (conflict) {
      if (settings.mode === 'standard') message = 'Spot taken. Try another.';
      else if (conflict.name === you) message = 'This is too close to your first guess!';
      else message = "This is too close to another player's guess!";
    }
    if (prompt.textContent !== message) prompt.textContent = message;
    offer('Confirm', 'guess', { point });
    action.disabled = !point || !!conflict;
  });
  if (animate) stopReveal = reveal(s, finishReveal);
}
connect();
