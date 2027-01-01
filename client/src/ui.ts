import '@fontsource/press-start-2p/latin-400.css';
import '@fontsource/vt323/latin-400.css';
import './style.css';

export const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
export const button = (id: string) => $<HTMLButtonElement>('#' + id);
export const input = (id: string) => $<HTMLInputElement>('#' + id);

const dialog = document.createElement('dialog');
dialog.className = 'panel';
dialog.innerHTML = `
<button class="close" aria-label="Close">×</button>
<h2>How to play</h2>
<p>Gather at least two players. Observers can host and watch without taking turns.</p>
<h3>Your turn to pick</h3>
<p>Pick one of four colors and give a one-word cue in 60 seconds. Avoid basic color names, map positions and objects in the room. Your selection is highlighted on your map. Only you can see it until reveal.</p>
<h3>Vote on each cue</h3>
<p>Basic color names and position words are blocked before submission. Guessers have up to 15 seconds to vote on each cue. Badges light up as players vote. Everyone sees the invalid vote count until all guessers have voted or time runs out. Two or more invalid votes skip the turn and cancel any first guesses. The sayer loses 1 point in Standard mode or 50 points in Party mode. Scores can go below zero. With fewer than two invalid votes, guessing begins.</p>
<h3>Your turn to guess</h3>
<p>Tap or drag, then confirm within 45 seconds. Everyone guesses at once. Locked guesses are visible and reserve their spots. The sayer can reveal now or give a second cue of one or two words for another guess.</p>
<h3>Standard mode</h3>
<p>The dashed outline shows where guesses score. Earn 1 in the outer ring, 2 next to the target (including diagonals) and 3 for an exact match. Both guesses count. The sayer gets 1 per guess inside the solid white frame, including the center.</p>
<h3>Party mode</h3>
<p>Pick on the HSL map. Move across for hue, up for lightness. Slide saturation from gray to vivid. Shaded spots are taken. Drag RGB space to rotate the view. Pink bubbles mark locks. Your best guess earns 0–100 by RGB distance. Only the sayer sees the 50-point zone before reveal. When the sayer bonus is tallied, everyone sees the mint sphere. Each player inside earns the sayer 50 points.</p>
<p>After everyone has taken the same number of turns as sayer, highest total wins. Ties share the win.</p>`;
document.body.append(dialog);
$('.close').onclick = () => dialog.close();
$('.help').onclick = () => dialog.showModal();
dialog.onclick = (e) => {
  if (e.target === dialog && !dialog.matches(':hover')) dialog.close();
};
