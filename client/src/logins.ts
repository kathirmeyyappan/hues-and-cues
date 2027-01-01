import type { Mode } from './state';
import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/vt323/latin-400.css';
import { JOIN_URL } from './join';

/** A finished game, with players, best first. */
interface Game {
  at: string;
  room: string;
  players: { name: string; score: number }[];
  mode: Mode;
  rounds: number;
}

const status = document.querySelector<HTMLElement>('#status')!;
const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function who(players: Game['players']) {
  const [details, summary, list] = ['details', 'summary', 'ol'].map((tag) => document.createElement(tag));
  summary.textContent = 'Show';
  list.append(
    ...players.map(({ name, score }) => {
      const player = document.createElement('li');
      player.textContent = `${name} · ${score}`;
      return player;
    }),
  );
  details.append(summary, list);
  return details;
}

function row({ at, room, players, ...game }: Game) {
  const winners = players.filter(({ score }) => score === players[0].score).map(({ name }) => name);
  const tr = document.createElement('tr');
  const cells = [
    room,
    players.length,
    who(players),
    winners.join(', ') || 'Nobody',
    when.format(new Date(at)),
    game.mode === 'hard' ? 'Hard' : 'Standard',
    game.rounds,
  ];
  for (const cell of cells) tr.insertCell().append(cell instanceof Node ? cell : String(cell));
  return tr;
}

try {
  const answer = await fetch(`${JOIN_URL}/logins`);
  if (!answer.ok) throw new Error(answer.statusText);
  const games: Game[] = await answer.json();
  document.querySelector('tbody')!.append(...games.map(row));
  status.textContent = games.length ? '' : 'No games yet';
} catch {
  status.textContent = 'Could not load. Try again in a moment.';
}
