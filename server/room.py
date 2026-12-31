import asyncio
import logging
import secrets
import time
from contextlib import suppress
from dataclasses import asdict, dataclass
from pathlib import Path

import history
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from game import Game, Player, Settings

DIST = Path(__file__).resolve().parent.parent / "client/dist"
SESSION = "x-modal-server-session-id"
api = FastAPI()


@dataclass
class Seat:
    name: str | None
    key: str


class Room:
    def __init__(self, settings):
        self.game = Game(settings)
        self.ticket = secrets.token_urlsafe()
        self.creator = None
        self.clients: dict[WebSocket, Seat] = {}
        self.timer = None
        self.expiry = None
        self.lock = asyncio.Lock()
        self.logged_step = None

    @property
    def host(self):
        return next(
            (ws for ws, seat in self.clients.items() if seat == self.creator), next(iter(self.clients), None)
        )

    def prune(self):
        if self.game.phase == "lobby":
            present = {seat.name for seat in self.clients.values()}
            self.game.players = {n: p for n, p in self.game.players.items() if n in present}

    async def attach(self, ws, seat, ticket):
        game = self.game
        if seat.name is not None:
            if not 1 <= len(seat.name) <= 16 or not seat.name.isprintable():
                raise ValueError("Use a name of 1–16 characters.")
            for old, other in list(self.clients.items()):
                if other.name == seat.name:
                    if other.key != seat.key:
                        raise ValueError("Someone is already using that name.")
                    del self.clients[old]
                    with suppress(RuntimeError, WebSocketDisconnect):
                        await old.close(4001)
            if seat.name not in game.players:
                if game.phase != "lobby":
                    raise ValueError("Game in progress. Join as an observer.")
                if len(game.players) >= 16:
                    raise ValueError("Room full. Join as an observer.")
                game.players[seat.name] = Player(seat.name)
        if ticket == self.ticket and self.creator is None:
            self.creator = seat
        self.clients[ws] = seat
        if self.expiry:
            self.expiry.cancel()

    async def publish(self):
        game = self.game
        self.prune()
        if game.phase == "finished" and game.step != self.logged_step:
            self.logged_step = game.step
            try:
                history.record(game.settings, game.players.values())
            except OSError:
                logging.getLogger(__name__).exception("Could not save game history")
        if self.timer:
            self.timer.cancel()
        if game.deadline and self.clients:
            self.timer = asyncio.get_running_loop().call_at(
                game.deadline, lambda step=game.step: asyncio.create_task(self.timeout(step))
            )
        present = {s.name for s in self.clients.values()}
        players = [dict(asdict(p), online=p.name in present) for p in game.players.values()]
        host = self.host

        async def update(ws, seat):
            with suppress(RuntimeError, WebSocketDisconnect, TimeoutError):
                await asyncio.wait_for(
                    ws.send_json(
                        {
                            **game.view(seat.name),
                            "players": players,
                            "hosting": ws == host,
                            "host": self.clients[host].name,
                            "watching": sum(s.name is None for s in self.clients.values()),
                        }
                    ),
                    3,
                )

        await asyncio.gather(*(update(ws, seat) for ws, seat in self.clients.items()))

    async def timeout(self, step):
        async with self.lock:
            if self.game.step == step:
                self.game.advance()
                await self.publish()


rooms: dict[str, Room] = {}


def setup(key, settings):
    if key in rooms:
        raise HTTPException(409)
    room = rooms[key] = Room(settings)
    room.expiry = asyncio.get_running_loop().call_later(120, rooms.pop, key, None)
    return room.ticket


@api.post("/setup")
async def initialize(request: Request, settings: Settings):
    if SESSION not in request.headers:
        raise HTTPException(403)
    return setup(request.headers[SESSION], settings)


@api.get("/alive")
async def alive(request: Request):
    return request.headers.get(SESSION) in rooms


@api.websocket("/ws")
async def play(ws: WebSocket, room: str, name: str | None = None):
    await ws.accept()
    key = ws.headers.get(SESSION, room)
    table = rooms.get(key)
    try:
        if not table or table.game.settings.room != room:
            raise ValueError("This room has closed.")
        hello = await asyncio.wait_for(ws.receive_json(), 10)
        if not isinstance(hello, dict) or not isinstance(hello.get("key"), str) or not hello["key"]:
            raise ValueError("Session missing.")
        seat = Seat(name.strip() if name is not None else None, hello["key"])
        async with table.lock:
            await table.attach(ws, seat, hello.get("ticket"))
            await table.publish()
        async for msg in ws.iter_json():
            async with table.lock:
                if ws not in table.clients:
                    break
                game = table.game
                if game.deadline and time.monotonic() >= game.deadline:
                    game.advance()
                    await table.publish()
                try:
                    game.act(seat.name, ws == table.host, msg if isinstance(msg, dict) else {})
                except ValueError as error:
                    await ws.send_json({"error": str(error)})
                else:
                    await table.publish()
    except (WebSocketDisconnect, TimeoutError):
        pass
    except ValueError as error:
        await ws.send_json({"fatal": str(error)})
        await ws.close()
    finally:
        if table:
            async with table.lock:
                if table.clients.pop(ws, None):
                    await table.publish()
                    if not table.clients:
                        table.expiry = asyncio.get_running_loop().call_later(120, rooms.pop, key, None)


@api.get("/")
async def page():
    return FileResponse(DIST / "room.html")


api.mount("/", StaticFiles(directory=DIST))


local = FastAPI()


@local.get("/logins")
def finished():
    return history.logins(history.LOG.parent)


@local.post("/create")
async def create(settings: Settings):
    return {"url": "/room.html", "ticket": setup(settings.room, settings)}


@local.post("/join")
async def join(room: str):
    if room not in rooms:
        raise HTTPException(404)
    return {"url": "/room.html"}


local.add_api_websocket_route("/ws", play)
local.mount("/", StaticFiles(directory=DIST, html=True))
