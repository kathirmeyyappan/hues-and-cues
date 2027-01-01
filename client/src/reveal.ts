import { $, button } from './ui';
import { color } from './board';
import { clamp, distance, mix, position, scene } from './scene';
import { numberOf, type State } from './state';

function awards(s: State) {
  const party = s.settings.mode === 'party';
  const target = position(s.target!);
  const guesses = s.guesses.map((g) => {
    const pos = position(g.point);
    return { ...g, pos, seat: numberOf(s, g.name), fill: color(g.point), distance: distance(pos, target) };
  });
  guesses.sort((a, b) => a.points! - b.points! || b.distance - a.distance);
  const earned = new Map<string, number>();
  const queue = guesses.map((g) => {
    const previous = earned.get(g.name) ?? 0;
    const total = party ? Math.max(previous, g.points!) : previous + g.points!;
    earned.set(g.name, total);
    const player = s.players[g.seat - 1];
    return { ...g, previous, amount: total - previous, after: player.score - player.gained + total };
  });
  const sayer = s.players.find((p) => p.name === s.sayer)!;
  return { guesses, queue: [...queue, { name: sayer.name, pass: 0, amount: sayer.gained, after: sayer.score }] };
}

function rankPlayers(rows: HTMLElement[]) {
  const before = new Map(rows.map((row) => [row, row.getBoundingClientRect()]));
  $('#players').append(...rows);
  for (const row of rows) {
    const old = before.get(row)!;
    const now = row.getBoundingClientRect();
    const offset = 'translate(' + (old.left - now.left) + 'px,' + (old.top - now.top) + 'px)';
    row.animate([{ transform: offset }, { transform: 'none' }], { duration: 680, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
}

export function reveal(s: State, finish: () => void) {
  const { guesses, queue } = awards(s);
  const layer = document.createElement('canvas');
  const flyer = document.createElement('span');
  const game = $('#game');
  const rows = new Map(s.players.map((p) => [p.name, $('#players [data-seat="' + numberOf(s, p.name) + '"]')]));
  const skip = button('action');
  const draw = scene(layer, $<HTMLCanvasElement>('#map canvas'), s.target!, guesses);
  const intro = 1250,
    outro = 750;
  const duration = Math.max(740, Math.min(1550, 12500 / queue.length));
  const start = performance.now();
  let frame = 0,
    current = -1,
    ranked = false;
  let row: HTMLElement, score: HTMLElement, destination: HTMLElement;

  layer.className = 'reveal';
  flyer.className = 'flyer';
  flyer.hidden = true;
  flyer.ariaHidden = 'true';
  $('#map').append(layer);
  document.body.append(flyer);
  game.classList.add('revealing');
  skip.hidden = false;
  skip.textContent = 'Skip';
  skip.onclick = finish;
  $('#status').textContent = 'Color revealed';
  $('#prompt').textContent = 'Target color';

  function tick(now: number) {
    const elapsed = now - start;
    const index = elapsed < intro ? -1 : Math.min(queue.length, Math.floor((elapsed - intro) / duration));
    const award = queue[index];
    const end = elapsed - intro - duration * queue.length;
    if (end >= outro + 1450) return finish();
    const t = clamp(index < 0 ? elapsed / intro : award ? (elapsed - intro) / duration - index : end / outro);
    const move = clamp(t / (award ? 0.39 : 1));
    const [x, y] = end >= outro ? [0, 0] : draw(index, move * move * (3 - 2 * move), elapsed / 1000);
    layer.style.opacity = String(index < 0 ? clamp(t * 5) : award ? 1 : clamp((1 - t) * 3));

    if (index !== current) {
      if (current >= 0) {
        destination.style.transform = '';
        row.classList.remove('receiving');
      }
      for (let i = Math.max(0, current); i < index; i++) {
        const done = queue[i];
        rows.get(done.name)!.querySelector('b')!.textContent = String(done.after);
      }
      current = index;
      flyer.hidden = true;
      if (award) {
        row = rows.get(award.name)!;
        score = row.querySelector('b')!;
        destination = award.amount ? score : row.querySelector('.name')!;
        row.classList.add('receiving');
        row.scrollIntoView({ block: 'nearest' });
        $('#status').textContent = award.name + (award.pass ? ' · Guess ' + award.pass : ' · Sayer bonus');
        $('#prompt').textContent =
          'points' in award
            ? (award.points !== award.amount ? 'Best · ' + award.previous + ' → ' : '') + award.points + ' pts'
            : 'Sayer bonus';
        if ('distance' in award) $('#slice').dataset.distance = 'RGB distance · ' + award.distance.toFixed(1);
        else delete $('#slice').dataset.distance;
        flyer.textContent = '+' + award.amount;
        flyer.classList.toggle('zero', !award.amount);
      } else {
        game.classList.add('standings');
        $('#players').scrollTop = 0;
        $('#status').textContent = 'Standings';
        $('#prompt').textContent = 'Turn ' + s.turn + ' complete';
      }
    }
    if (end >= outro + 300 && !ranked) {
      ranked = true;
      rankPlayers([...s.players].sort((a, b) => b.score - a.score).map((p) => rows.get(p.name)!));
    }
    if (award) {
      const flight = clamp((t - 0.4) / 0.42);
      const hit = clamp((t - 0.82) / 0.18);
      flyer.hidden = t < 0.34 || t >= 0.82;
      if (!flyer.hidden) {
        const rect = layer.getBoundingClientRect();
        const dest = destination.getBoundingClientRect();
        const px = mix(rect.left + x, dest.left + dest.width / 2, flight);
        const py = mix(rect.top + y, dest.top + dest.height / 2, flight * flight) - 84 * Math.sin(Math.PI * flight);
        const size = Math.min(1, (t - 0.34) / 0.05) * (1.12 - 0.48 * flight);
        flyer.style.transform = `translate(${px}px,${py}px) translate(-50%,-50%) scale(${size})`;
      }
      if (hit > 0) {
        score.textContent = String(award.after - Math.round(award.amount * (1 - hit) ** 2));
        destination.style.transform = 'scale(' + (1 + Math.sin(Math.PI * hit) * 0.28) + ')';
      }
    }
    frame = requestAnimationFrame(tick);
  }

  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    layer.remove();
    flyer.remove();
    game.classList.remove('revealing', 'standings');
    delete $('#slice').dataset.distance;
  };
}
