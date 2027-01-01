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

    def approve(self):
        self.assertEqual(self.game.phase, "vote")
        for name in self.game.players:
            if name != self.game.sayer:
                self.do(name, "vote", valid=True)
        self.assertEqual(self.game.phase, "guess")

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
        self.approve()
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
        self.approve()
        self.do("B", "guess", point=[8, 8])
        self.do("C", "guess", point=[8, 7])
        self.do("A", "hint", text="Fresh fruit")
        self.approve()
        with self.assertRaisesRegex(ValueError, "taken"):
            self.do("C", "guess", point=[8, 8])
        self.do("C", "guess", point=[6, 6])
        self.do("B", "guess", point=[9, 9])
        self.assertEqual([p.score for p in self.game.players.values()], [3, 5, 3])

    def test_party_best_and_distinct_bonus(self):
        self.start("party")
        self.game.choices[0] = (0, 0.5, 1)
        self.do("A", "hint", index=0, text="Stop")
        self.approve()
        self.do("B", "guess", point=[1, 0.5, 1])
        with self.assertRaisesRegex(ValueError, "taken"):
            self.do("C", "guess", point=[0, 0.5, 0.96])
        self.do("C", "guess", point=[0, 0.5, 0.8])
        self.do("A", "hint", text="Fire truck")
        self.approve()
        self.do("B", "guess", point=[0, 0.45, 1])
        self.do("C", "guess", point=[0, 0, 1])
        self.assertEqual(self.game.players["A"].score, 100)
        self.assertEqual(self.game.players["B"].score, 100)
        self.assertGreaterEqual(self.game.players["C"].score, 50)

    def test_one_winner_of_race(self):
        self.start()
        self.do("A", "hint", index=0, text="Ice")
        self.approve()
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
        self.approve()
        for name, pt in [(None, [1, 1]), ("A", [1, 1]), ("B", [1, 16]), ("B", [1.0, 0]), ("C", [True, 1])]:
            with self.assertRaises(ValueError):
                self.do(name, "guess", point=pt)
        self.game.advance()
        for text in ["   ", "A pine tree"]:
            with self.assertRaises(ValueError):
                self.do("A", "hint", text=text)
        self.do("A", "hint", text="  Tree  ")
        self.assertEqual(self.game.hints, ["Pine", "Tree"])
        self.approve()

    def test_stale_and_nonfinite(self):
        self.start("party")
        step = self.game.step
        self.do("A", "hint", index=0, text="Sun")
        self.approve()
        with self.assertRaises(ValueError):
            self.game.act("B", False, {"step": step, "type": "guess", "point": [0, 0, 0]})
        for pt in [[0, -1, 0], [0, float("nan"), 0], [1, 1], [1, "0", 1]]:
            with self.assertRaises(ValueError):
                self.do("B", "guess", point=pt)

    def test_banned_words_keep_cue_private_and_allow_retry(self):
        self.start()
        g = self.game
        deadline = g.deadline
        for word in ["RED!", "blue-green", "grey", "near", "nearer", "Far", "farther", "RIGHT", "ｙｅｌｌｏｗ"]:
            with self.subTest(word=word), self.assertRaisesRegex(ValueError, "banned"):
                self.do("A", "hint", index=0, text=word)
        self.assertEqual((g.phase, g.target, g.hints, g.deadline), ("choose", None, [], deadline))
        self.do("A", "hint", index=0, text="Blueberry")
        self.approve()
        g.advance()
        for text in ["near", "Fresh orange", "Closer please", "Fresh (BLUE)"]:
            with self.assertRaisesRegex(ValueError, "banned"):
                self.do("A", "hint", text=text)
        self.assertEqual((g.phase, g.hints), ("encore", ["Blueberry"]))
        self.do("A", "hint", text="Fresh fruit")
        self.approve()

    def test_vote_eligibility_privacy_timeout_and_stale_messages(self):
        self.start()
        g = self.game
        self.do("A", "hint", index=0, text="Grass")
        step = g.step
        for name, vote in [(None, True), ("A", False), ("Nobody", False), ("C", 0), ("C", "false")]:
            with self.assertRaises(ValueError):
                self.do(name, "vote", valid=vote)
        with self.assertRaises(ValueError):
            self.do("B", "guess", point=[4, 5])
        self.do("B", "vote", valid=False)
        self.assertIs(g.view("B")["vote"], False)
        for who in ["C", None]:
            view = g.view(who)
            self.assertEqual(view["invalidVotes"], 1)
            self.assertEqual(view["voters"], ["B"])
            self.assertEqual(view["invalidVoters"], ["B"])
            self.assertIsNone(view["vote"])
            self.assertIsNone(view["target"])
        with self.assertRaisesRegex(ValueError, "Already"):
            self.do("B", "vote", valid=False)
        g.advance()
        self.assertEqual(g.phase, "guess")
        self.assertFalse(g.votes)
        with self.assertRaisesRegex(ValueError, "ended"):
            g.act("C", False, {"type": "vote", "step": step, "valid": False})
        self.assertEqual(g.players["A"].score, 0)

    def test_votes_continue_past_threshold_until_all_vote_or_time_runs_out(self):
        g = self.game
        g.players["D"] = Player("D")
        self.start()
        for count in (3, 2):
            self.do(g.sayer, "hint", index=0, text="Sky")
            deadline = g.deadline
            voters = [name for name in g.players if name != g.sayer]
            for n, name in enumerate(voters[:count], 1):
                self.assertEqual(g.phase, "vote")
                self.assertEqual(g.deadline, deadline)
                self.do(name, "vote", valid=False)
                self.assertEqual(g.view(None)["invalidVotes"], n)
            if count == 2:
                self.assertEqual(g.phase, "vote")
                g.advance()
            self.assertEqual(g.phase, "invalid")
            self.assertEqual(g.players[g.sayer].score, 0)
            g.advance()
            self.assertEqual(g.view(None)["invalidVotes"], count)
            self.assertEqual(g.players[g.sayer].score, -1)
            g.advance()
            self.assertEqual(g.view(None)["invalidVotes"], 0)

    def test_rejection_skips_turn_once_and_can_go_negative(self):
        g = self.game
        g.players["D"] = Player("D")
        self.start()
        g.advance()
        self.do("A", "next")
        self.do("B", "hint", index=0, text="Pear")
        self.do("D", "vote", valid=True)
        self.assertEqual(g.view(None)["invalidVotes"], 0)
        self.do("A", "vote", valid=False)
        self.assertEqual(g.view("B")["invalidVotes"], 1)
        self.assertEqual(g.view(None)["voters"], ["A", "D"])
        self.assertEqual(g.view(None)["invalidVoters"], ["A"])
        self.do("C", "vote", valid=False)
        self.assertEqual(g.phase, "invalid")
        for who in [None, *g.players]:
            self.assertEqual(g.view(who)["invalidVotes"], 2)
            self.assertEqual(g.view(who)["voters"], ["A", "C", "D"])
            self.assertEqual(g.view(who)["invalidVoters"], ["A", "C"])
        self.assertGreater(g.view(None)["remaining"], 0)
        self.assertTrue(all(p.score == p.gained == 0 for p in g.players.values()))
        with self.assertRaises(ValueError):
            self.do("A", "next")
        with self.assertRaises(ValueError):
            self.do("D", "guess", point=[0, 0])
        g.advance()
        self.assertEqual((g.rejected, g.phase), (True, "reveal"))
        self.assertEqual([p.score for p in g.players.values()], [0, -1, 0, 0])
        self.assertEqual(g.players["B"].gained, -1)
        self.assertGreater(g.view(None)["remaining"], 0)
        with self.assertRaises(ValueError):
            self.do("D", "vote", valid=False)
        g.advance()
        self.assertEqual((g.phase, g.sayer, g.turn), ("choose", "C", 3))
        self.assertFalse(g.rejected)
        self.assertEqual((g.players["B"].score, g.players["B"].gained), (-1, 0))

    def test_second_cue_has_fresh_vote_and_rejection_voids_guesses(self):
        self.start("party")
        g = self.game
        self.do("A", "hint", index=0, text="Ocean")
        self.do("B", "vote", valid=False)
        self.do("C", "vote", valid=True)
        self.do("B", "guess", point=list(g.target))
        g.advance()
        self.do("A", "hint", text="Deep sea")
        self.assertEqual(g.view("B")["invalidVotes"], 0)
        self.assertEqual(g.view(None)["voters"], [])
        self.assertEqual(g.view(None)["invalidVoters"], [])
        self.do("C", "vote", valid=False)
        self.assertEqual(g.phase, "vote")
        self.do("B", "vote", valid=False)
        self.assertEqual(g.phase, "invalid")
        self.assertEqual(g.view(None)["invalidVotes"], 2)
        g.advance()
        self.assertEqual([p.score for p in g.players.values()], [-50, 0, 0])
        self.assertFalse(g.guesses)
        self.assertIsNone(g.view(None)["target"])

    def test_last_rejection_finishes_and_replay_resets(self):
        self.start()
        g = self.game
        for name in "ABC":
            self.do(name, "hint", index=0, text="Ocean")
            for voter in g.players:
                if voter != name:
                    self.do(voter, "vote", valid=False)
            self.assertEqual(g.phase, "invalid")
            g.advance()
            if name != "C":
                g.advance()
        self.assertEqual((g.phase, g.deadline), ("finished", 0))
        self.assertEqual([p.score for p in g.players.values()], [-1, -1, -1])
        self.do("A", "replay")
        self.assertFalse(g.rejected)
        self.assertTrue(all(p.score == p.gained == 0 for p in g.players.values()))
