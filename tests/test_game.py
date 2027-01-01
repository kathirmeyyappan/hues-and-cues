import unittest

from game import Game, Player, Settings, distance, points


class Rules(unittest.TestCase):
    def setUp(self):
        self.game = Game(Settings(room="INK"))
        self.game.players = {n: Player(n) for n in "ABC"}

    def do(self, name, action, **body):
        self.game.act(name, name == "A", dict(type=action, step=self.game.step, **body))

    def start(self, mode="standard"):
        self.game.settings.mode = mode
        self.do("A", "start")

    def test_frame_includes_corners(self):
        self.assertEqual([points((5, 5), (5 + n, 5 + n)) for n in range(4)], [3, 2, 1, 0])

    def test_party_scale_and_seam(self):
        self.assertAlmostEqual(distance((0, 0.5, 1), (1, 0.5, 1)), 0)
        self.assertEqual(
            [points((0, 0, 1), (0, k / 510, 1)) for k in [0, 32, 64, 128, 180]], [100, 84, 50, 6, 0]
        )

    def test_party_bonus_boundary_includes_rounded_fifties(self):
        self.start("party")
        radius = self.game.view("A")["bonusRadius"]
        target = (0, 0, 1)
        self.assertEqual(points(target, (0, (radius - 0.001) / 510, 1)), 50)
        self.assertEqual(points(target, (0, (radius + 0.001) / 510, 1)), 49)

    def test_private_then_public(self):
        self.start()
        g = self.game
        self.assertEqual(len(g.view("A")["choices"]), 4)
        self.assertFalse(g.view("B")["choices"])
        self.do("A", "hint", index=1, text="Cherry")
        for who in ["B", None]:
            self.assertIsNone(g.view(who)["target"])
        self.do("C", "guess", point=list(g.target))
        self.assertIsNone(g.view(None)["guesses"][0]["points"])
        g.advance()
        self.do("A", "reveal")
        self.assertEqual(g.view(None)["target"], g.target)
        self.assertEqual(g.players["C"].score, 3)

    def test_standard_both_guesses(self):
        self.start()
        self.game.choices[0] = (8, 8)
        self.do("A", "hint", index=0, text="Pear")
        self.do("B", "guess", point=[8, 8])
        self.do("C", "guess", point=[8, 7])
        self.do("A", "hint", text="Fresh fruit")
        with self.assertRaisesRegex(ValueError, "taken"):
            self.do("C", "guess", point=[8, 8])
        self.do("C", "guess", point=[6, 6])
        self.do("B", "guess", point=[9, 9])
        self.assertEqual([p.score for p in self.game.players.values()], [3, 5, 3])

    def test_party_best_and_distinct_bonus(self):
        self.start("party")
        self.game.choices[0] = (0, 0.5, 1)
        self.do("A", "hint", index=0, text="Stop")
        self.do("B", "guess", point=[1, 0.5, 1])
        with self.assertRaisesRegex(ValueError, "taken"):
            self.do("C", "guess", point=[0, 0.5, 0.96])
        self.do("C", "guess", point=[0, 0.5, 0.8])
        self.do("A", "hint", text="Fire truck")
        self.do("B", "guess", point=[0, 0.45, 1])
        self.do("C", "guess", point=[0, 0, 1])
        self.assertEqual(self.game.players["A"].score, 100)
        self.assertEqual(self.game.players["B"].score, 100)
        self.assertGreaterEqual(self.game.players["C"].score, 50)

    def test_one_winner_of_race(self):
        self.start()
        self.do("A", "hint", index=0, text="Ice")
        self.do("B", "guess", point=[3, 3])
        with self.assertRaisesRegex(ValueError, "taken"):
            self.do("C", "guess", point=[3, 3])
        with self.assertRaisesRegex(ValueError, "locked"):
            self.do("B", "guess", point=[4, 3])
        self.assertEqual(len(self.game.guesses), 1)

    def test_timeout_rotation_and_restart(self):
        self.game.settings.rounds = 2
        self.start()
        for i, name in enumerate("ABCABC"):
            if i:
                self.do("A", "next")
            self.assertEqual(self.game.sayer, name)
            self.game.advance()
        self.assertEqual(self.game.phase, "finished")
        self.do("A", "replay")
        self.assertEqual(self.game.phase, "lobby")
        self.assertIsNone(self.game.sayer)

    def test_permissions_and_validation(self):
        with self.assertRaises(ValueError):
            self.do("C", "start")
        self.start()
        for name, index, text in [("B", 0, "Moss"), ("A", 4, "Moss"), ("A", 1, "Pine tree"), ("A", 0, " ")]:
            with self.assertRaises(ValueError):
                self.do(name, "hint", index=index, text=text)
        self.do("A", "hint", index=1, text="Pine")
        for name, pt in [(None, [1, 1]), ("A", [1, 1]), ("B", [1, 16]), ("B", [1.0, 0]), ("C", [True, 1])]:
            with self.assertRaises(ValueError):
                self.do(name, "guess", point=pt)
        self.game.advance()
        with self.assertRaises(ValueError):
            self.do("A", "hint", text="Tree")
        self.game.advance()
        self.assertEqual(self.game.phase, "reveal")

    def test_stale_and_nonfinite(self):
        self.start("party")
        step = self.game.step
        self.do("A", "hint", index=0, text="Sun")
        with self.assertRaises(ValueError):
            self.game.act("B", False, {"step": step, "type": "guess", "point": [0, 0, 0]})
        for pt in [[0, -1, 0], [0, float("nan"), 0], [1, 1], [1, "0", 1]]:
            with self.assertRaises(ValueError):
                self.do("B", "guess", point=pt)
