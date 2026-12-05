<p align="center">
  <img src="public/knight.svg" width="88" alt="Logo de Chess Experience">
</p>

<h1 align="center">Chess Experience</h1>

<p align="center"><b>Jouez sur un vrai échiquier. La pièce joue avec vous.</b><br>
Une webcam suit votre partie, et votre table prend vie avec des voix, de la météo et de la lumière.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue.svg" alt="Licence MIT"></a>
  <img src="https://img.shields.io/badge/node-LTS-339933?logo=node.js&logoColor=white" alt="Node.js LTS">
  <img src="https://img.shields.io/badge/fonctionne%20dans-votre%20navigateur-1769c2" alt="Fonctionne dans votre navigateur">
  <img src="https://img.shields.io/badge/mat%C3%A9riel-une%20webcam-555" alt="Une webcam suffit">
</p>

<p align="center">
  <a href="https://alderoberge.com/chess/">Essayer en ligne</a> ·
  <a href="docs/guide.md">Guide complet (anglais)</a> ·
  <a href="LICENSE">Licence</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <img src="docs/screenshots/table.png" width="820" alt="L'onglet Partie : l'échiquier lu par les caméras, la liste des coups et la réplique du commentateur">
</p>

## En action

<table>
  <tr>
    <td width="33%"><img src="docs/images/room-projector.jpg" width="260" alt="La pièce : un projecteur diffuse l'échiquier et le Move Tracker sur la table"></td>
    <td width="33%"><img src="docs/images/board-grid.jpg" width="260" alt="L'échiquier avec une grille verte projetée autour des pièces"></td>
    <td width="33%"><img src="docs/images/move-tracker.jpg" width="260" alt="Le panneau Move Tracker affichant la position détectée et le prochain coup"></td>
  </tr>
  <tr>
    <td align="center"><sub>Le projecteur éclaire la table avec l'échiquier en direct et le Move Tracker.</sub></td>
    <td align="center"><sub>La grille projetée suit l'échiquier pendant la partie.</sub></td>
    <td align="center"><sub>Move Tracker : la position lue par la caméra et le prochain coup.</sub></td>
  </tr>
</table>

## Pour commencer

```sh
git clone https://github.com/AldeRoberge/Chess
cd Chess
npm install
npm run setup:stockfish
npm run dev
```

Ouvrez **http://localhost:5555**. Une courte configuration guidée vous accompagne : votre caméra, votre échiquier et l'ambiance. C'est tout.

Sous Windows, un double-clic sur `start-chess.bat` suffit aussi.

Pas encore de caméra ? Aucun problème. Choisissez une **caméra virtuelle** dans la configuration et regardez une main en 3D jouer une partie complète pour vous.

## Ce que ça fait

♟️ **Vous jouez sur un vrai échiquier.** Des pièces ordinaires, aucun capteur spécial, aucune application à toucher.

📷 **Une webcam suit la partie.** Chaque coup est lu par la caméra et vérifié selon les règles : elle n'invente jamais un coup que vous n'avez pas joué.

🎙️ **Deux commentateurs en parlent.** En français ou en anglais, ils réagissent aux prises, aux échecs et aux gaffes, pendant que Stockfish souffle des idées.

⛈️ **La pièce réagit.** Pluie, neige et tonnerre, une forêt d'hiver ou une tour de guet en feu, des lumières et des projecteurs sur vos murs.

📱 **Votre téléphone s'invite.** Entrez un court code pour voir l'échiquier et les caméras, parcourir les coups ou jouer depuis le divan.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/setup-board.png" alt="Configuration : glisser quatre poignées sur les coins de l'échiquier"></td>
    <td width="50%"><img src="docs/screenshots/setup-scenes.png" alt="Configuration : choisir une scène, ici une forêt d'hiver enneigée"></td>
  </tr>
  <tr>
    <td align="center"><sub>Montrez l'échiquier à la caméra : glissez quatre coins.</sub></td>
    <td align="center"><sub>Choisissez l'ambiance. La météo suit la partie.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/3d-mapping.png" alt="Onglet Monde : la pièce en 3D avec les faisceaux des projecteurs"></td>
    <td width="50%"><img src="docs/screenshots/log.png" alt="Onglet Journal : chaque coup devient une ligne de commentaire"></td>
  </tr>
  <tr>
    <td align="center"><sub>Projetez sur les murs de votre pièce, en 3D.</sub></td>
    <td align="center"><sub>Chaque coup devient une ligne de commentaire.</sub></td>
  </tr>
</table>

## Bon à savoir

- 🧩 **Tout est en nœuds.** Sous le capot, caméras, lecteurs, suivi des coups, voix et lumières sont des boîtes reliées entre elles, comme dans TouchDesigner ou Resolume. Le mode simple les cache ; **Show nodes** les montre.
- 🎯 **Calibrez une fois.** Placez quelques positions sur votre échiquier et Chess Experience s'ajuste à vos pièces, à votre éclairage et à votre caméra.
- 🪶 **Léger.** Tourne bien sur un portable avec une vieille GTX 1060.
- 🧪 **Bien testé.** Des parties entières passent par tout le système dans les tests, sous un mauvais éclairage, du bruit et des caméras qui flanchent.

## En savoir plus

- 📘 [Guide complet](docs/guide.md) (en anglais) : configuration, téléphone, calibration, projecteurs, voix et fonctionnement de la vision
- 🎮 [Version en ligne](https://alderoberge.com/chess/) : ouvrez-la sur votre ordinateur, puis rejoignez la partie avec votre téléphone
- 📜 [Licence MIT](LICENSE)
