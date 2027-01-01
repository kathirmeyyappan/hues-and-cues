import unittest

from fastapi.testclient import TestClient
from room import SESSION, api, local, rooms


class Sessions(unittest.TestCase):
    def tearDown(self):
        rooms.clear()

    def test_sticky_header(self):
        with TestClient(api) as client:
            for key in ("one", "two"):
                headers = {SESSION: key}
                self.assertFalse(client.get("/alive", headers=headers).json())
                self.assertEqual(
                    client.post("/setup", json={"room": "INK"}, headers=headers).status_code, 200
                )
                self.assertTrue(client.get("/alive", headers=headers).json())
                with client.websocket_connect("/ws?room=INK&name=A", headers=headers) as ws:
                    ws.send_json({"key": "test"})
                    self.assertTrue(ws.receive_json()["hosting"])
            self.assertIsNot(rooms["one"].game, rooms["two"].game)

    def test_lobby(self):
        with TestClient(local) as c:
            self.assertEqual(c.post("/join?room=INK").status_code, 404)
            self.assertEqual(c.post("/create", json={"room": "X", "rounds": 0}).status_code, 422)
            self.assertEqual(c.post("/create", json={"room": "INK"}).status_code, 200)
            self.assertEqual(c.post("/create", json={"room": "INK"}).status_code, 409)
            self.assertEqual(c.post("/join?room=INK").status_code, 200)
            with c.websocket_connect("/ws?room=INK&name=Alex") as a:
                a.send_json({"key": "alex"})
                self.assertTrue(a.receive_json()["hosting"])
                with c.websocket_connect("/ws?room=INK&name=Alex") as other:
                    other.send_json({"key": "different"})
                    self.assertIn("fatal", other.receive_json())

    def test_legacy_mode_creates_hard_room(self):
        with TestClient(local) as c:
            c.post("/create", json={"room": "OLD", "mode": "party"}).raise_for_status()
            with c.websocket_connect("/ws?room=OLD&name=A") as ws:
                ws.send_json({"key": "key"})
                self.assertEqual(ws.receive_json()["settings"]["mode"], "hard")

    def test_observer_host_reconnect_and_turn(self):
        with TestClient(local) as c:
            ticket = c.post("/create", json={"room": "SKY"}).json()["ticket"]
            with c.websocket_connect("/ws?room=SKY") as tv, c.websocket_connect("/ws?room=SKY&name=A") as a:
                tv.send_json({"key": "screen", "ticket": ticket})
                self.assertTrue(tv.receive_json()["hosting"])
                a.send_json({"key": "a"})
                self.assertFalse(a.receive_json()["hosting"])
                self.assertEqual(len(tv.receive_json()["players"]), 1)
                with c.websocket_connect("/ws?room=SKY&name=B") as b:
                    b.send_json({"key": "b"})
                    for ws in (tv, a, b):
                        self.assertEqual(len(ws.receive_json()["players"]), 2)
                    tv.send_json({"step": 0, "type": "start"})
                    self.assertFalse(tv.receive_json()["choices"])
                    self.assertEqual(len(a.receive_json()["choices"]), 4)
                    b.receive_json()
                    a.send_json({"step": 1, "type": "hint", "index": 0, "text": "Sea"})
                    target = a.receive_json()["target"]
                    self.assertIsNone(tv.receive_json()["target"])
                    self.assertIsNone(b.receive_json()["target"])
                    b.send_json({"step": 2, "type": "vote", "valid": False})
                    for ws in (tv, a, b):
                        self.assertEqual(ws.receive_json()["phase"], "guess")
                    b.send_json({"step": 3, "type": "guess", "point": target})
                    for ws in (tv, a, b):
                        self.assertEqual(ws.receive_json()["phase"], "encore")
                    b.close()
                    self.assertFalse(a.receive_json()["players"][1]["online"])
                    tv.receive_json()
                with c.websocket_connect("/ws?room=SKY&name=B") as again:
                    again.send_json({"key": "new-tab"})
                    self.assertEqual(again.receive_json()["guesses"][0]["point"], target)
                    a.receive_json()
                    tv.receive_json()
                    a.send_json({"type": "reveal", "step": 4})
                    self.assertEqual(tv.receive_json()["players"][1]["score"], 3)

    def test_finished_game_history(self):
        import json
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch

        import history

        with (
            TemporaryDirectory() as folder,
            patch.object(history, "LOG", Path(folder) / "games.jsonl"),
            TestClient(local) as c,
        ):
            c.post("/create", json={"room": "ICE", "mode": "hard"})
            with (
                c.websocket_connect("/ws?room=ICE&name=A") as a,
                c.websocket_connect("/ws?room=ICE&name=B") as b,
            ):
                a.send_json({"key": "key"})
                a.receive_json()
                b.send_json({"key": "b"})
                a.receive_json()
                b.receive_json()
                self.assertEqual(c.get("/logins").json(), [])
                a.send_json({"type": "start", "step": 0})
                for sayer, guesser, step in [(a, b, 1), (b, a, 6)]:
                    target = sayer.receive_json()["choices"][0]
                    guesser.receive_json()
                    sayer.send_json({"type": "hint", "step": step, "text": "Sea", "index": 0})
                    sayer.receive_json()
                    guesser.receive_json()
                    guesser.send_json({"type": "vote", "step": step + 1, "valid": True})
                    sayer.receive_json()
                    guesser.receive_json()
                    guesser.send_json({"type": "guess", "step": step + 2, "point": target})
                    sayer.receive_json()
                    guesser.receive_json()
                    sayer.send_json({"type": "reveal", "step": step + 3})
                    sayer.receive_json()
                    guesser.receive_json()
                    if step == 1:
                        a.send_json({"type": "next", "step": 5})
            (game,) = c.get("/logins").json()
            self.assertEqual(game["mode"], "hard")
            self.assertEqual(game["players"], [{"name": "A", "score": 150}, {"name": "B", "score": 150}])
            self.assertEqual(set(game), {"room", "mode", "rounds", "players", "at"})
            legacy = json.dumps({**game, "mode": "party"})
            history.LOG.write_text(legacy)
            self.assertEqual(c.get("/logins").json(), [game])
            self.assertEqual(history.LOG.read_text(), legacy)
