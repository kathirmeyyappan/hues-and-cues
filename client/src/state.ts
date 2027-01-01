export type Mode = 'standard' | 'hard';
export type Point = [number, number] | [number, number, number];
export type Player = { name: string; online: boolean; score: number; gained: number };
export type Guess = { name: string; pass: number; point: Point; points: number | null };
export type State = {
  settings: { room: string; mode: Mode; rounds: number };
  phase: 'lobby' | 'choose' | 'vote' | 'invalid' | 'guess' | 'encore' | 'reveal' | 'finished';
  step: number;
  turn: number;
  remaining: number;
  you: string | null;
  hosting: boolean;
  host: string | null;
  watching: number;
  players: Player[];
  sayer: string | null;
  hints: string[];
  rejected: boolean;
  vote: boolean | null;
  voters: string[];
  invalidVoters: string[];
  invalidVotes: number;
  choices: Point[];
  target: Point | null;
  guesses: Guess[];
  radius: number;
  bonusRadius: number;
};
export const numberOf = (s: State, name: string) => s.players.findIndex((p) => p.name === name) + 1;

export const signed = (amount: number) => (amount < 0 ? '' : '+') + amount;

export const voteTally = (s: State) => Math.min(s.invalidVotes, 2) + '/2 voted invalid';
