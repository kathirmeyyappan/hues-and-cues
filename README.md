# Hues and Cues Online

A simultaneous multiplayer color guessing game for 2–16 players and observers. One player gives a cue. Everyone else finds the color. The same room, turn order and timer drive both modes.

<p align="center">
  <img src="screenshots/home.png" width="49%" alt="Creating a room in Hard mode">
  <img src="screenshots/standard-picker.png" width="49%" alt="Picking a Standard color and entering Ocean as the first cue"><br>
  <img src="screenshots/vote.png" width="49%" alt="Voting on whether Ocean follows the rules">
  <img src="screenshots/standard-tv.png" width="49%" alt="Standard scores and guesses around the Ocean target"><br>
  <img src="screenshots/hard-tv.png" width="49%" alt="Hard mode guesses for Lime on the HSL map">
  <img src="screenshots/hard-rgb.png" width="49%" alt="The same guesses inside the 50-point sphere in 3D RGB space">
</p>

## Play locally

Use Node 22.12+ and Python 3.12 or 3.13. From the project root run

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm --prefix client ci
npm --prefix client run build
uvicorn --app-dir server room:local
```

Open [localhost:8000](http://localhost:8000/), create a room, then open the invite link in another tab and join with a different name. For a TV, select **Join as observer**. An observer can create and host a room. When editing the client, keep Uvicorn running and use `npm --prefix client run dev` for hot reload.

## Deploy

Set GitHub Pages to **GitHub Actions** as its source. Add the two parts of a Modal token as GitHub Actions repository secrets named **MODAL_TOKEN_ID** and **MODAL_TOKEN_SECRET**. Only the Modal deploy step reads them. Never put them in a Vite variable.

The [workflow](.github/workflows/deploy.yml) builds the client, imports the server and runs the tests on pull requests. On main it deploys the Modal app first, looks up its join URL, builds the Pages launcher with that URL and publishes Pages. Markdown-only and screenshot-only changes skip the workflow. Use **Run workflow** on main for a manual deploy.

To deploy by hand after the local build and Modal authentication, run

```sh
modal deploy server/app.py
VITE_JOIN_URL=https://YOUR-JOIN-URL npm --prefix client run build
```

Use the HTTPS address printed for `join`. Publish the contents of `client/dist` to Pages. For a temporary endpoint use `modal serve server/app.py` and pass the temporary join URL to the Vite dev command.

## Room flow

1. The launcher warms the server. Creating claims a code of 3–10 letters, a mode and 1–10 turns per player as color picker. Joining looks up the same code. Share the invite button's URL, which contains only the room code.
2. Modal's `join` function starts a sticky session, initializes the room and gives the creator a one-use host ticket. A Modal Dict maps code to session token. The room page and WebSocket share an origin so Modal can route both with its session cookie. The room process indexes games by `x-modal-server-session-id`.
3. The creator hosts. The earliest remaining connection hosts during a disconnect. Names identify players within a room. A refresh resumes the seat, and another browser can take a disconnected name. Use this for friends, since names aren't authenticated. Mid-game newcomers can observe and join as players in the next lobby.
4. The color picker has 60 seconds to pick a color and send a one-word cue. The server blocks basic color names and positional words before sending either cue. The color picker can retry within the original time limit.
5. Before each guess, everyone except the color picker and observers has up to 15 seconds to vote. Everyone sees each vote (mint for valid, red for invalid) and the live invalid vote count until all guessers have voted or time runs out. With at least two invalid votes, the room displays “Hint invalid” for three seconds. The color picker loses 1 point in Standard or 50 points in Hard. The turn is void and play advances after the animation. Scores can go negative. Otherwise, guessing begins. A single guesser cannot reject a cue.
6. Guessers have 45 seconds to confirm a private draft. Each confirmed guess is broadcast immediately and reserves its position through the turn. The color picker can reveal or send a second cue of one or two words within 30 seconds for one more vote and guessing pass. A missed first cue costs the turn. A missed second cue reveals the first pass.
7. Only the color picker sees candidate colors and the target highlighted on the map until reveal. The host advances from a normal reveal. After the final turn, all players tied for the highest total win. Replay returns to the lobby.
8. Rooms live in memory and expire after two empty minutes or when the server is lost. Finished scores survive separately.

**Standard** uses a 30 × 16 palette sampled from [the board photo](https://cld-assets.dick-blick.com/image/upload/f_auto/q_auto/v1748362368/83279-1003-5-4ww.jpg) by averaging the central 16 × 16 pixels of each square. [The color table](client/src/standard.csv) lists rows A–P from top to bottom and columns 1–30 from left to right. Each locked square earns 3 for a match, 2 for a neighbor, 1 for the next ring, or 0. Diagonals count. Both guesses score. The color picker earns one per guess inside the 3 × 3 frame.

**Hard** covers sRGB with a hue and lightness plane and a saturation slider. Drag or use arrows to aim. Numbered pins use the same IDs on the map, slider and scoreboard. Hover a name to bring its guesses forward. Shading shows the slice of each reserved RGB sphere. Your better guess scores 0–100. Each player earning at least 50 gives the color picker 50 once. The server uses `HALF_SCORE = 64` and `RADIUS = 18` in `server/game.py`.

[How close is close enough?](https://kathirm.com/hues-and-cues/hard.html) lets you score a pair of colors, tune the Gaussian and move through a locked guess one saturation slice at a time. You can also open [the standalone HTML](client/public/hard.html) offline.

## History and checks

As in Kathrillion, the unlinked `logins.html` page reads the public `GET /logins` endpoint. Anyone with the URL can read completed games, including room codes, display names, scores, finish times, modes and turns per player. Each server appends to its own JSONL file on the `hues-and-cues-games` Modal Volume, or in ignored `games/` locally. Volume changes may take a little time to appear. Cues, individual coordinates, observers and credentials are omitted.

```sh
PYTHONPATH=server python -m unittest discover -s tests -v
npm --prefix client run build
```
