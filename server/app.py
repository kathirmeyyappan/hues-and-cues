import subprocess
from pathlib import Path
from threading import Lock
from urllib.parse import urlencode

import modal
from game import Settings
from history import logins

app = modal.App("hues-and-cues")
tokens = modal.Dict.from_name("hues-and-cues-rooms", create_if_missing=True)
games = modal.Volume.from_name("hues-and-cues-games", create_if_missing=True)
base = modal.Image.debian_slim(python_version="3.13").uv_pip_install("fastapi[standard]==0.168.1")
base = base.add_local_file("server/game.py", "/root/game.py").add_local_file(
    "server/history.py", "/root/history.py"
)
image = base.add_local_file("server/room.py", "/root/server/room.py").add_local_dir(
    "client/dist", "/root/client/dist"
)

with base.imports():
    import httpx
    from fastapi import FastAPI, HTTPException
    from fastapi.middleware.cors import CORSMiddleware


@app.server(
    image=image,
    volumes={"/root/games": games},
    min_containers=0,
    max_containers=3,
    nonpreemptible=True,
    scaledown_window=300,
    target_concurrency=4,
    max_concurrency=10,
    startup_timeout=120,
    experimental_options={"queue_timeout": 120},
)
@modal.sessioned()
class Room:
    @modal.enter()
    def start(self):
        self.process = subprocess.Popen(["uvicorn", "server.room:api", "--host", "0.0.0.0"], cwd="/root")

    @modal.exit()
    def stop(self):
        self.process.terminate()


@app.function(image=base, volumes={"/games": games}, max_containers=1, scaledown_window=300)
@modal.concurrent(max_inputs=100)
@modal.asgi_app()
def join():
    api = FastAPI()
    api.add_middleware(
        CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST"], allow_headers=["Content-Type"]
    )
    creating = Lock()
    reading = Lock()

    @api.get("/logins")
    def finished():
        with reading:
            games.reload()
            return logins(Path("/games"))

    def link(token):
        return f"{Room.get_url()}?{urlencode({'modal_session_token': token})}"

    def auth(token):
        return {"Modal-Authorization": f"Bearer {token}"}

    def find(room):
        token = tokens.get(room)
        if token:
            response = httpx.get(f"{Room.get_url()}/alive", headers=auth(token))
            if response.status_code >= 500:
                raise HTTPException(503)
            if response.is_success and response.json():
                return token

    @api.post("/warm")
    def warm():
        Room.sessions.start(idle_timeout=5)

    @api.post("/create")
    def create(settings: Settings):
        with creating:
            if find(settings.room):
                raise HTTPException(409)
            token = Room.sessions.start(idle_timeout=120).token
            response = httpx.post(
                f"{Room.get_url()}/setup", headers=auth(token), json=settings.model_dump(), timeout=120
            )
            response.raise_for_status()
            tokens[settings.room] = token
            return {"url": link(token), "ticket": response.json()}

    @api.post("/join")
    def enter(room: str):
        token = find(room)
        if not token:
            raise HTTPException(404)
        return {"url": link(token)}

    return api
