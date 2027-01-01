import { $, button } from './ui';
import { color } from './board';
import { sound } from './sound';
import { clamp, distance, mix, position, scene } from './scene';
import { numberOf, signed, voteTally, type State } from './state';

const playbackRate = 0.8;
const standardPoints = ['Outside · 0 pts', 'Outer ring · 1 pt', 'Neighbor · 2 pts', 'Exact match · 3 pts'];

function awards(s: State) {
  const party = s.settings.mode === 'party';
  const target = s.target && position(s.target);
  const guesses = s.guesses.map((g) => {
    const pos = position(g.point);
    return { ...g, pos, seat: numberOf(s, g.name), fill: color(g.point), distance: distance(pos, target!) };
  });
  guesses.sort((a, b) => a.points! - b.points! || b.distance - a.distance);
  const qualifying = guesses.filter((g) => g.points! >= (party ? 50 : 2));
  const pins = new Set(party ? new Map(qualifying.map((g) => [g.seat, g])).values() : qualifying);
  const earned = new Map<string, number>();
  const queue = guesses.map((g) => {
    const previous = earned.get(g.name) ?? 0;
    const total = party ? Math.max(previous, g.points!) : previous + g.points!;
    earned.set(g.name, total);
    const player = s.players[g.seat - 1];
    return { ...g, previous, amount: total - previous, after: player.score - player.gained + total };
  });
  const sayer = s.players.find((p) => p.name === s.sayer)!;
  return { guesses, pins, queue: [...queue, { name: sayer.name, pass: 0, amount: sayer.gained, after: sayer.score }] };
}

function rankPlayers(rows: HTMLElement[]) {
  const before = new Map(rows.map((row) => [row, row.getBoundingClientRect()]));
  $('#players').append(...rows);
  for (const row of rows) {
    const old = before.get(row)!;
    const now = row.getBoundingClientRect();
    const offset = 'translate(' + (old.left - now.left) + 'px,' + (old.top - now.top) + 'px)';
    row.animate([{ transform: offset }, { transform: 'none' }], {
      duration: 680 / playbackRate,
      easing: 'cubic-bezier(.2,.7,.2,1)',
    });
  }
}

export function reveal(s: State, finish: () => void) {
  const { guesses, pins, queue } = awards(s);
  const party = s.settings.mode === 'party';
  const layer = document.createElement('canvas');
  const flyer = document.createElement('span');
  const game = $('#game');
  const rows = new Map(s.players.map((p) => [p.name, $('#players [data-seat="' + numberOf(s, p.name) + '"]')]));
  const skip = button('action');
  const draw = s.rejected
    ? () => [layer.clientWidth / 2, layer.clientHeight / 2]
    : scene(layer, s.target!, guesses, s.bonusRadius);
  const intro = s.rejected ? 420 : 1250,
    outro = 750;
  const duration = Math.max(740, Math.min(1550, 12500 / queue.length));
  const bonusStart = intro + guesses.length * duration;
  const combineAt = party ? 2400 : 1700;
  const bonusDuration = pins.size ? combineAt + 1220 : 1550;
  const start = performance.now();
  let frame = 0,
    current = -1,
    landed = -1,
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
  const points = $(s.rejected ? '#prompt' : '#points');
  $('#status').textContent = s.rejected ? s.sayer + ' · Hint invalid' : s.sayer + ' · Color picker';
  $('#prompt').textContent = '';
  points.textContent = s.rejected ? voteTally(s) + ' · Turn skipped' : 'Color revealed';
  if (party && !s.rejected) $('#slice').dataset.distance = 'Closer guesses earn more points';

  function tick(now: number) {
    const elapsed = (now - start) * playbackRate;
    const bonusTime = elapsed - bonusStart;
    const end = bonusTime - bonusDuration;
    if (end >= outro + 1450) return finish();
    const progress = (elapsed - intro) / duration;
    const index = end >= 0 ? queue.length : Math.max(-1, Math.min(guesses.length, Math.floor(progress)));
    const award = queue[index];
    const bonus = index === guesses.length;
    let t = progress - index;
    if (index < 0) t = clamp(elapsed / intro);
    if (bonus) t = clamp(bonusTime / 1550);
    if (!award && index >= 0) t = clamp(end / outro);
    const move = clamp(t / (award ? 0.34 : 1));
    const collection = bonus && pins.size ? { pins, time: bonusTime, combineAt } : null;
    const [x, y] = end >= outro ? [0, 0] : draw(index, move * move * (3 - 2 * move), elapsed / 1000, collection);
    if (party) layer.style.opacity = String(index < 0 ? clamp(t * 5) : award ? 1 : clamp((1 - t) * 3));
    else layer.hidden = end >= outro;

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
        if (!s.rejected) {
          $('#status').textContent = award.name + (award.pass ? ' · Guess ' + award.pass : ' · Color picker bonus');
          points.textContent =
            'points' in award
              ? party
                ? (award.points !== award.amount ? 'Best · ' + award.previous + ' → ' : '') + award.points + ' pts'
                : standardPoints[award.points!]
              : party
                ? pins.size + (pins.size === 1 ? ' player' : ' players') + ' at 50+ pts'
                : pins.size + (pins.size === 1 ? ' guess' : ' guesses') + ' in frame';
          if (party)
            $('#slice').dataset.distance =
              'distance' in award ? 'RGB distance · ' + award.distance.toFixed(1) : '50+ pts inside the sphere';
        }
        flyer.textContent = signed(award.amount);
        flyer.classList.toggle('loss', award.amount < 0);
        flyer.classList.toggle('zero', !award.amount);
      } else {
        game.classList.add('standings');
        $('#players').scrollTop = 0;
        $('#status').textContent = 'Standings';
        points.textContent = 'Turn ' + s.turn + ' complete';
      }
    }
    if (end >= outro + 300 && !ranked) {
      ranked = true;
      sound.standings(s.phase === 'finished');
      rankPlayers([...s.players].sort((a, b) => b.score - a.score).map((p) => rows.get(p.name)!));
    }
    if (award) {
      const flight = collection ? clamp((end + 920) / 650) : clamp((t - 0.47) / 0.37);
      const hit = collection ? clamp((end + 270) / 270) : clamp((t - 0.84) / 0.16);
      const pop = collection ? clamp((bonusTime - combineAt) / 100) : clamp((t - 0.35) / 0.06);
      flyer.hidden = !pop || flight === 1;
      if (!flyer.hidden) {
        const rect = layer.getBoundingClientRect();
        const dest = destination.getBoundingClientRect();
        const px = mix(rect.left + x, dest.left + dest.width / 2, flight);
        const py =
          mix(rect.top + y, dest.top + dest.height / 2, flight * flight) -
          Math.min(84, rect.height * 0.18) * Math.sin(Math.PI * flight);
        const size = pop * (1.12 - 0.48 * flight + (collection ? 0.42 * (1 - flight) : 0));
        flyer.style.transform = `translate(${px}px,${py}px) translate(-50%,-50%) scale(${size})`;
      }
      if (hit > 0) {
        if (landed !== index) {
          landed = index;
          sound.score(award.amount);
        }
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
