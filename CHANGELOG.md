# Changelog

## 2026-12-10
- Every build has a version (v0.1.N) shown next to the build time, with links to new Status and Changelog pages; an Update chip appears when a newer version is deployed.
  fr: Chaque compilation a un numéro de version (v0.1.N) affiché près de l'heure de compilation, avec des liens vers les nouvelles pages État et Journal des changements; un bouton Mettre à jour apparaît quand une version plus récente est en ligne.
- The local dev server now uses its own port, 5187 (it fails with a clear message if taken); `launch.bat` starts it.
  fr: Le serveur local utilise maintenant son propre port, 5187 (il s'arrête avec un message clair s'il est occupé); `launch.bat` le démarre.
- Link previews (title, description, icon) and a favicon.ico; README.md is now in French with README.en.md in English; an API description is published at `/chess/openapi.json` and a public `/chess/api/health` was added.
  fr: Aperçus de lien (titre, description, icône) et favicon.ico; README.md est maintenant en français avec README.en.md en anglais; une description de l'API est publiée à `/chess/openapi.json` et un `/chess/api/health` public a été ajouté.
- Game tab: a Narrator button mutes the commentary, and a slider beside it sets its volume. Both are kept after a reload.
  fr: Onglet de partie : un bouton Narrator coupe les commentaires, et un curseur à côté règle leur volume. Les deux sont conservés après un rechargement.
- Game tab: one clear camera card ("Camera blocked", "Allow camera", "Play on screen") replaces four overlapping messages.
- Game tab: Flip, Takeback and More now show labels; Resign is red and asks before it ends the game; clocks appear once.
- Top bar: one status pill ("Ready" or the problem, like "Camera off") with every reading inside; undo, redo and Pause appear only when usable.
- Performance moved under More, next to Settings; `#/performance` now opens it. Tab numbers show while Alt is held.
- Assistant: a "Connect an AI key" card replaces the key form until you add one.
- Log: clearer empty state with a Start a game button.
- Setup: shorter text, "3 of 12" progress, "Next: <step name>", build info moved to the footer.
## 2026-12-09
- The site has a /brand page with the Chess XP logo on dark and light, the knight alone, the brand colours with hex and rgb values, the typeface, and download links for the logo files.
  fr: Le site a une page /brand avec le logo de Chess XP sur fond sombre et clair, le cavalier seul, les couleurs de la marque avec leurs valeurs hex et rgb, la police, et des liens pour télécharger les fichiers du logo.

## 2026-12-08
- The Game tab has a panel beside the board showing the pieces each side has taken, drawn with your piece set. It follows the position you are looking at.
  fr: L’onglet de partie a un panneau à côté du plateau qui montre les pièces prises par chaque camp, dessinées avec votre jeu de pièces. Il suit la position que vous regardez.
- The Game tab has a labelled Flip Board button, and it now turns the 3D view around too. Your choice is kept after a reload.
  fr: L’onglet de partie a un bouton Flip Board bien identifié, qui retourne maintenant aussi la vue 3D. Votre choix est conservé après un rechargement.
