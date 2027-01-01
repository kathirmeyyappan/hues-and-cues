import colorsys
import math
import random
import re
import time
import unicodedata
from dataclasses import dataclass, field
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, Field


def normalize_mode(mode):
    return "hard" if mode == "party" else mode


class Settings(BaseModel):
    room: str = Field(pattern=r"^[A-Z]{3,10}$")
    mode: Annotated[Literal["standard", "hard"], BeforeValidator(normalize_mode)] = "standard"
    rounds: int = Field(default=1, ge=1, le=10)


COLUMNS, ROWS = 30, 16
RADIUS = 18
HALF_SCORE = 64
# The lowest raw score that rounds to 50 is 49.5.
BONUS_RADIUS = HALF_SCORE * math.sqrt(-math.log2(49.5 / 100))
SECONDS = {"choose": 60, "vote": 15, "invalid": 3, "guess": 45, "encore": 30}
BANNED_WORDS = frozenset("""
    black white gray grey red orange yellow green blue purple brown pink violet indigo
    near nearer nearest close closer closest far farther farthest further furthest
    left right up down above below higher lower top bottom middle center centre
    north south east west upper horizontal vertical diagonal row column corner
""".split())
Point = tuple[float, ...]


def rgb(point: Point) -> Point:
    return tuple(255 * c for c in colorsys.hls_to_rgb(*point))


def distance(a: Point, b: Point) -> float:
    return math.dist(rgb(a), rgb(b)) if len(a) == 3 else math.dist(a, b)


def points(target: Point, guess: Point) -> int:
    if len(target) == 2:
        dx, dy = (abs(a - b) for a, b in zip(target, guess))
        return max(0, 3 - int(max(dx, dy)))
    d = distance(target, guess)
    return round(100 * 2 ** -((d / HALF_SCORE) ** 2))


def palette(hard_mode: bool) -> list[Point]:
    if hard_mode:
        return [(random.random(), random.uniform(0.18, 0.82), random.uniform(0.35, 1)) for _ in range(4)]
    return [divmod(i, ROWS) for i in random.sample(range(COLUMNS * ROWS), 4)]


def validate_cue(text, max_words):
    words = text.split() if isinstance(text, str) and len(text) <= 40 else []
    if not 1 <= len(words) <= max_words:
        raise ValueError("Use exactly one word." if max_words == 1 else "Use one or two words.")
    for word in re.findall(r"[^\W\d_]+", unicodedata.normalize("NFKC", text).casefold()):
        if word in BANNED_WORDS:
            raise ValueError(f'“{word}” is banned. Try another cue.')
    return " ".join(words)


def valid(point, hard_mode: bool) -> bool:
    if not isinstance(point, list):
        return False
    if hard_mode:
        return len(point) == 3 and all(type(v) in (float, int) and 0 <= v <= 1 for v in point)
    return len(point) == 2 and all(type(v) is int and 0 <= v < n for v, n in zip(point, (COLUMNS, ROWS)))


@dataclass
class Player:
    name: str
    score: int = 0
    gained: int = 0


@dataclass
class Game:
    settings: Settings
    players: dict[str, Player] = field(default_factory=dict)
    phase: str = "lobby"
    turn: int = 0
    step: int = 0
    deadline: float = 0
    choices: list[Point] = field(default_factory=list)
    target: Point | None = None
    hints: list[str] = field(default_factory=list)
    rejected: bool = False
    votes: dict[str, bool] = field(default_factory=dict)
    guesses: dict[tuple[str, int], Point] = field(default_factory=dict)

    @property
    def sayer(self):
        names = list(self.players)
        return names[(self.turn - 1) % len(names)] if self.turn else None

    @property
    def hard_mode(self):
        return self.settings.mode == "hard"

    @property
    def invalid_votes(self):
        return sum(not vote for vote in self.votes.values())

    def enter(self, phase, *, rejected=False):
        self.phase = phase
        if phase != "invalid" and not rejected:
            self.votes.clear()
        self.rejected = rejected
        self.step += 1
        seconds = 6 if rejected and phase == "reveal" else SECONDS.get(phase, 0)
        self.deadline = time.monotonic() + seconds if seconds else 0

    def choose(self):
        self.turn += 1
        self.choices = palette(self.hard_mode)
        self.target = None
        self.hints.clear()
        self.guesses.clear()
        for p in self.players.values():
            p.gained = 0
        self.enter("choose")

    def act(self, name: str | None, host: bool, msg: dict):
        if msg.get("step") != self.step:
            raise ValueError("That phase has ended.")
        action = msg.get("type")
        if host:
            if action == "start" and self.phase == "lobby" and len(self.players) >= 2:
                return self.choose()
            if action == "next" and self.phase == "reveal":
                return self.choose()
            if action == "replay" and self.phase == "finished":
                self.turn = 0
                for p in self.players.values():
                    p.score = p.gained = 0
                self.guesses.clear()
                self.hints.clear()
                self.target = None
                return self.enter("lobby")
        if name and name == self.sayer:
            if self.phase == "encore" and action == "reveal":
                return self.reveal()
            if action == "hint" and self.phase in ("choose", "encore"):
                count = len(self.hints) + 1
                text = validate_cue(msg.get("text"), count)
                if count == 1:
                    index = msg.get("index")
                    if type(index) is not int or not 0 <= index < 4:
                        raise ValueError("Choose one color first.")
                    self.target = self.choices[index]
                self.hints.append(text)
                return self.enter("vote")
        if name not in self.players or name == self.sayer:
            raise ValueError("You can't do that right now.")
        if action == "vote" and self.phase == "vote":
            if name in self.votes:
                raise ValueError("Already voted.")
            if not isinstance(msg.get("valid"), bool):
                raise ValueError("Vote valid or invalid.")
            self.votes[name] = msg["valid"]
            if len(self.votes) == len(self.players) - 1:
                self.advance()
            return
        if action == "guess" and self.phase == "guess":
            key = (name, len(self.hints))
            if key in self.guesses:
                raise ValueError("Already locked in.")
            point = msg.get("point")
            if not valid(point, self.hard_mode):
                raise ValueError("Pick a spot on the board.")
            if any(
                distance(tuple(point), old) < (RADIUS if self.hard_mode else 1) for old in self.guesses.values()
            ):
                raise ValueError("That spot is taken. Try another.")
            self.guesses[key] = tuple(point)
            if all(
                (player, len(self.hints)) in self.guesses for player in self.players if player != self.sayer
            ):
                self.advance()
            return
        raise ValueError("You can't do that right now.")

    def advance(self):
        if self.phase == "vote":
            self.enter("invalid" if self.invalid_votes >= 2 else "guess")
        elif self.phase == "invalid":
            self.reveal(rejected=True)
        elif self.phase == "guess" and len(self.hints) == 1:
            self.enter("encore")
        elif self.phase == "reveal" and self.rejected:
            self.choose()
        elif self.deadline:
            self.reveal()

    def reveal(self, rejected=False):
        if rejected:
            self.guesses.clear()
            self.target = None
            self.players[self.sayer].gained = -50 if self.hard_mode else -1
        elif self.target is not None:
            for name, p in self.players.items():
                if name == self.sayer:
                    continue
                scores = [points(self.target, pt) for (who, _), pt in self.guesses.items() if who == name]
                p.gained = max(scores, default=0) if self.hard_mode else sum(scores)
                bonus = 50 * (p.gained >= 50) if self.hard_mode else sum(n >= 2 for n in scores)
                self.players[self.sayer].gained += bonus
        for player in self.players.values():
            player.score += player.gained
        last = self.turn == len(self.players) * self.settings.rounds
        self.enter("finished" if last else "reveal", rejected=rejected)

    def view(self, name):
        public = self.phase in ("reveal", "finished")
        own = name is not None and name == self.sayer
        return {
            "settings": self.settings.model_dump(),
            "phase": self.phase,
            "step": self.step,
            "turn": self.turn,
            "sayer": self.sayer,
            "remaining": max(0, self.deadline - time.monotonic()),
            "you": name,
            "hints": self.hints,
            "rejected": self.rejected,
            "vote": self.votes.get(name),
            "voters": [player for player in self.players if player in self.votes],
            "invalidVoters": [player for player in self.players if self.votes.get(player) is False],
            "invalidVotes": self.invalid_votes,
            "choices": self.choices if own and self.phase == "choose" else [],
            "target": self.target if public or own else None,
            "radius": RADIUS,
            "bonusRadius": BONUS_RADIUS,
            "guesses": [
                {"name": who, "pass": n, "point": pt, "points": points(self.target, pt) if public else None}
                for (who, n), pt in self.guesses.items()
            ],
        }
