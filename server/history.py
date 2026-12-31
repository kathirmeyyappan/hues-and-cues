import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

# Each server writes its own file on the shared Volume.
LOG = Path("games") / f"{uuid4()}.jsonl"


def record(settings, players):
    game = {
        "at": datetime.now(UTC).isoformat(),
        **settings.model_dump(),
        "players": [{"name": p.name, "score": p.score} for p in sorted(players, key=lambda p: -p.score)],
    }
    LOG.parent.mkdir(exist_ok=True)
    with LOG.open("a") as file:
        file.write(json.dumps(game) + "\n")


def logins(folder: Path):
    lines = (line for file in folder.glob("*.jsonl") for line in file.read_text().splitlines())
    return sorted(map(json.loads, lines), key=lambda game: game["at"], reverse=True)
