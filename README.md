<p align="center">
  <img src="public/knight.svg" width="88" alt="Chess Experience logo">
</p>

<h1 align="center">Chess Experience</h1>

<p align="center"><b>Play on a real board. The room plays along.</b><br>
A webcam watches your game, and your table comes alive with voices, weather and light.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-LTS-339933?logo=node.js&logoColor=white" alt="Node.js LTS">
  <img src="https://img.shields.io/badge/runs%20in-your%20browser-1769c2" alt="Runs in your browser">
  <img src="https://img.shields.io/badge/hardware-one%20webcam-555" alt="One webcam is enough">
</p>

<p align="center">
  <a href="https://alderoberge.com/chess/">Try it live</a> ·
  <a href="docs/guide.md">Full guide</a> ·
  <a href="LICENSE">License</a> ·
  <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <img src="docs/screenshots/table.png" width="820" alt="The Game tab: a live board read from the cameras, the move list and the commentator's line">
</p>

## See it in action

<table>
  <tr>
    <td width="33%"><img src="docs/images/room-projector.jpg" width="260" alt="The room: a projector beams the board and the Move Tracker onto the table"></td>
    <td width="33%"><img src="docs/images/board-grid.jpg" width="260" alt="The board with a green projected grid around the pieces"></td>
    <td width="33%"><img src="docs/images/move-tracker.jpg" width="260" alt="The Move Tracker panel showing the detected position and the next move"></td>
  </tr>
  <tr>
    <td align="center"><sub>The projector lights the table with the live board and Move Tracker.</sub></td>
    <td align="center"><sub>The projected grid follows the board as you play.</sub></td>
    <td align="center"><sub>Move Tracker: the position read from the camera and the next move.</sub></td>
  </tr>
</table>

## Get started

```sh
git clone https://github.com/AldeRoberge/Chess
cd Chess
npm install
npm run setup:stockfish
npm run dev
```

Open **http://localhost:5555**. A short guided setup walks you through your camera, your board and the mood. That's it.

On Windows, you can also just double-click `start-chess.bat`.

No camera yet? No problem. Pick a **virtual camera** in the setup and watch a 3D hand play a full game for you.

## What it does

♟️ **You play on a real board.** Ordinary pieces, no special sensors, no app to tap.

📷 **A webcam follows the game.** Every move is read from the camera and checked against the rules, so it never invents a move you didn't play.

🎙️ **Two commentators talk about it.** In French or English, reacting to captures, checks and blunders, with Stockfish whispering ideas.

⛈️ **The room reacts.** Rain, snow and thunder, a winter forest or a fire watchtower, lights and projectors on your walls.

📱 **Your phone joins in.** Type a short code to watch the board, see the cameras, scroll through the moves, or play from your couch.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/setup-board.png" alt="Setup: drag four handles onto the board corners"></td>
    <td width="50%"><img src="docs/screenshots/setup-scenes.png" alt="Setup: pick a scene, here a snowy winter forest"></td>
  </tr>
  <tr>
    <td align="center"><sub>Show the camera where the board is: drag four corners.</sub></td>
    <td align="center"><sub>Pick the atmosphere. The weather follows the game.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/3d-mapping.png" alt="World tab: the room in 3D with projector beams"></td>
    <td width="50%"><img src="docs/screenshots/log.png" alt="Log tab: every move becomes a line of commentary"></td>
  </tr>
  <tr>
    <td align="center"><sub>Map projectors onto your room, in 3D.</sub></td>
    <td align="center"><sub>Every move becomes a line of commentary.</sub></td>
  </tr>
</table>

## Good to know

- 🧩 **It's all nodes.** Under the hood, cameras, readers, the tracker, voices and lights are boxes wired together, like TouchDesigner or Resolume. Simple mode hides them; **Show nodes** reveals them.
- 🎯 **Calibrate once.** Set up a few positions on your board and Chess Experience tunes itself to your pieces, lighting and camera.
- 🪶 **Light on hardware.** Runs smoothly on a laptop with an old GTX 1060.
- 🧪 **Well tested.** Whole games are played through the full pipeline in tests, under bad light, noise and failing cameras.

## Learn more

- 📘 [Full guide](docs/guide.md): setup, phone remote, calibration, projectors, voices and how the vision works
- 🎮 [Live version](https://alderoberge.com/chess/): open it on your computer, then join from your phone
- 📜 [MIT License](LICENSE)
