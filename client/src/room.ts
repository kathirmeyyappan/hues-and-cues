import { $, button, input } from './ui';
import { board, color, highlight, preview } from './board';
import { type State, type Point, numberOf, signed, voteTally } from './state';
import { reveal } from './reveal';
import { sound } from './sound';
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
let lastTick = 6;
function tick() {
  const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  $('#clock').textContent = deadline ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : '';
  $('#clock').classList.toggle('low', left <= 10);
  if (left > 0 && left < lastTick && !task.hidden && socket.readyState === WebSocket.OPEN) {
    lastTick = left;
    sound.tick(left === 1);
  }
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
    if (data.error) {
      sound.blocked();
      return toast(data.error);
    }
    if (!state || data.step !== state.step || notice.textContent === 'Reconnecting…') toast('');
    deadline = data.remaining ? performance.now() + data.remaining * 1000 : 0;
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
      const name = element('span', p.name, 'name');
      if (!p.online) {
        name.classList.add('offline');
        name.ariaLabel = p.name + ', disconnected';
      }
      details.append(name);
      if (p.name === s.you) row.className = 'me';
      const label = p.name === s.sayer ? 'Color picker' : p.name === s.you ? 'You' : '';
      const guesses = s.guesses.filter((g) => g.name === p.name);
      const line = element('div', label, 'label');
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
  return sorted.filter((p) => p.score === sorted[0].score);
}

let selected = -1;
const say = $<HTMLFormElement>('#say'),
  cue = input('cue');
const task = $('#task');
function instruct(text: string) {
  const instruction = $('#instruction');
  if (instruction.textContent !== text) instruction.textContent = text;
}

function firstCue() {
  if (selected < 0) instruct('Pick one of four colors');
  else instruct(cue.value.trim() ? 'Send cue 1' : 'Type a one-word cue');
}
cue.oninput = () => {
  if (state.phase === 'choose') firstCue();
};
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
        firstCue();
        cue.focus();
      };
      return el;
    }),
  );
}

const action = button('action');
let preferRGB = false;
function switchView(rgb: boolean) {
  preferRGB = rgb;
  show(state);
}
for (const id of ['hsl', 'rgb']) {
  button(id).onclick = () => switchView(id === 'rgb');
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
  const result = publicTarget && !!s.target;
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
  if (next && phase === 'guess' && hints.length === 1 && you && !own) preferRGB = false;
  const rgb = setView(s, preferRGB, animate);
  const mine = guesses.find((g) => g.name === you && g.pass === hints.length);
  const active = phase === 'guess' && !!you && !own && !mine;
  const guessers = players.filter((p) => p.name !== sayer);
  const locked = guesses.filter((g) => g.pass === hints.length).map((g) => g.name);
  const progress = locked.length + ' of ' + guessers.length + ' locked in';
  function waiting(done: string[], verb: string) {
    const left = guessers.filter((p) => !done.includes(p.name));
    if (left.length === 1) return 'Waiting for ' + left[0].name + ' to ' + verb;
    return 'Waiting for ' + left.length + (verb === 'vote' ? ' votes' : ' guesses');
  }
  const winners = scores(s, publicTarget, animate);
  $('#game').hidden = false;
  $('#code').textContent = $('#lobby h2').textContent = room;
  $('#mode').textContent = settings.mode;
  $('#turn').textContent = s.turn
    ? 'Turn ' + s.turn + ' / ' + players.length * settings.rounds
    : settings.rounds + ' turn' + (settings.rounds === 1 ? '' : 's') + ' each';
  $('#role').textContent = you ?? 'Observer';
  $('#lobby').hidden = phase !== 'lobby';
  const voting = phase === 'vote' || phase === 'invalid';
  const needsVote = phase === 'vote' && !!you && !own && s.vote === null;
  const canStart = phase === 'lobby' && s.hosting && players.length >= 2;
  const canAdvance = phase === 'reveal' && !animate && !s.rejected && s.hosting;
  $('#ballot').hidden = !voting;
  say.hidden = !(own && (phase === 'choose' || phase === 'encore'));
  const hadTask = !task.hidden;
  task.hidden = say.hidden && !needsVote && !active && !canStart && !canAdvance;
  if (next) {
    lastTick = 6;
    const encore = own && phase === 'encore';
    $('.play').classList.toggle('encore', encore);
    $(encore ? '#encore' : result ? 'footer' : '.headline').prepend(task);
    $('#target').hidden = $('#points').hidden = !result;
    $(result ? '.headline' : 'footer').prepend($('#chip'));
    $(encore ? '#auto-reveal' : '.meta').append($('#clock'));
    if (voting) $('#ballot').prepend($('#hints'));
    else $('.headline').append($('#hints'));
    if (!say.hidden) compose(s);
  }
  tick();
  $('#hints').textContent = voting || s.rejected ? hints.at(-1)! : hints.join('  ·  ');
  const status = $('#status'),
    prompt = $('#prompt'),
    chip = $('#chip');
  chip.hidden = action.hidden = true;
  action.disabled = false;
  status.textContent = '';
  function swatch(pt: Point) {
    chip.hidden = false;
    chip.style.background = color(pt);
  }
  function offer(label: string, onClick: () => void) {
    action.textContent = label;
    action.hidden = false;
    action.onclick = onClick;
  }
  if (s.target) swatch(s.target);
  switch (phase) {
    case 'lobby':
      if (players.length < 2) status.textContent = 'Waiting for players';
      else if (canStart) instruct('Start when ready');
      else status.textContent = 'Waiting for the game to start';
      prompt.textContent = players.length < 2 ? 'You need at least two players.' : players.length + ' players joined';
      if (s.hosting) {
        offer('Start game', () => send('start'));
        action.disabled = players.length < 2;
      }
      break;
    case 'choose':
      if (own) firstCue();
      else status.textContent = 'Waiting for ' + sayer + '’s cue';
      prompt.textContent = own
        ? 'Avoid color names and positions.'
        : you
          ? 'You’ll vote on the cue next.'
          : 'Watching the color picker.';
      break;
    case 'vote':
    case 'invalid': {
      const invalid = phase === 'invalid';
      const eligible = !!you && !own;
      if (needsVote) instruct('Vote on ' + sayer + '’s ' + (hints.length === 1 ? 'cue' : 'second cue'));
      else status.textContent = invalid ? sayer + ' · Cue ' + hints.length : waiting(s.voters, 'vote');
      $('#ballot').classList.toggle('sayer', own);
      $('#ballot').classList.toggle('invalid', invalid);
      $('#tally').textContent = voteTally(s);
      $('#voters').replaceChildren(
        ...guessers.map(({ name }) => {
          const icon = badge(s, name);
          const voted = s.voters.includes(name);
          const votedInvalid = s.invalidVoters.includes(name);
          icon.classList.toggle('voted', voted);
          icon.classList.toggle('invalid', votedInvalid);
          icon.title = name + (votedInvalid ? ' · Voted invalid' : voted ? ' · Voted valid' : ' · Waiting');
          icon.ariaLabel = icon.title;
          return icon;
        }),
      );
      $('#ballot .actions').hidden = $('#ballot p').hidden = !needsVote;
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
      prompt.textContent =
        s.invalidVotes >= 2
          ? 'This cue will be rejected when voting ends.'
          : players.length === 2
            ? 'One vote alone can’t reject a hint.'
            : 'Two invalid votes cost the color picker ' + penalty + ' and skip this turn.';
      break;
    }
    case 'guess':
      if (!active) {
        status.textContent = waiting(locked, 'guess') + (own && hints.length === 1 ? ' · Cue 2 is next' : '');
        prompt.textContent = mine ? 'Guess ' + hints.length + ' locked in.' : (own ? 'Your target · ' : '') + progress;
      }
      if (mine) swatch(mine.point);
      break;
    case 'encore':
      if (own) instruct('Send cue 2 or reveal');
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
        const bonus = players.find((p) => p.name === sayer)!.gained;
        status.textContent = sayer + ' · Color picker';
        const finished = phase === 'finished';
        const points = finished ? winners[0].score : bonus;
        $('#points').textContent = (finished ? points : signed(points)) + (points === 1 ? ' pt' : ' pts');
        prompt.textContent = finished ? 'Color picker · ' + sayer + ' ' + signed(bonus) : '';
      }
      if (phase === 'finished') {
        status.textContent = winners.map((p) => p.name).join(' & ') + (winners.length === 1 ? ' wins!' : ' tie!');
        if (s.hosting) offer('Play again', () => send('replay'));
      } else {
        if (s.rejected) prompt.textContent += ' · Next turn starts automatically';
        else if (canAdvance) instruct('Start the next turn');
        else prompt.textContent += (result ? '' : '  ·  ') + 'Waiting for the next turn';
        if (s.hosting) offer('Next turn', () => send('next'));
      }
    }
  }
  board(s, active, (point, conflict) => {
    prompt.classList.toggle('warning', !!conflict);
    if (rgb) showSpace(s, point, !!conflict);
    if (!active) return;
    if (point) swatch(point);
    if (rgb) {
      instruct('Switch to the HSL map');
      prompt.textContent = 'RGB space is view only.';
      offer('HSL map', () => switchView(false));
      return;
    }
    instruct(conflict ? 'Pick another spot' : (point ? 'Confirm guess ' : 'Make guess ') + hints.length);
    let message = point ? 'Not locked in yet.' : 'Tap or drag, then confirm.';
    if (conflict) {
      if (settings.mode === 'standard') message = 'Spot taken. Try another.';
      else if (conflict.name === you) message = 'This is too close to your first guess!';
      else message = "This is too close to another player's guess!";
    }
    if (prompt.textContent !== message) prompt.textContent = message;
    offer('Confirm', () => send('guess', { point }));
    action.disabled = !point || !!conflict;
  });
  if (next && phase === 'invalid') sound.blocked();
  if (previous && next && publicTarget) {
    if (s.rejected) {
      if (!animate) sound.penalty();
    } else if (!s.target) sound.blocked();
    else if (!animate && phase === 'finished') sound.standings(true);
    else sound.reveal();
  }
  if (!task.hidden && (next || !hadTask)) {
    if (deadline) sound.turn(own);
    if (task.getBoundingClientRect().top < 0) task.scrollIntoView({ block: 'start' });
  } else if (
    previous?.phase === 'guess' &&
    !publicTarget &&
    guesses.length > previous.guesses.length &&
    guesses.at(-1)?.name !== you
  ) {
    sound.lock();
  }
  if (animate) stopReveal = reveal(s, finishReveal);
}
connect();
