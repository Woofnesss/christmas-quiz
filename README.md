# Christmas Quiz

A classroom buzzer quiz. The teacher runs the big screen, each group buzzes in on one Chromebook, answers are spoken
aloud and the teacher rules correct or wrong. Present questions give a present; snowball questions throw a snowball at
the team with the most presents. First to the goal wins the round; most round wins takes the game.

## Run it
- Locally: `npm install` then `npm start`, open http://localhost:3000
- Online (Render): upload the *contents* of this folder (about 45 files, so one drag-and-drop upload is enough) to your GitHub repo so `package.json` and `server.js` sit at the
  top level. Build command `npm install`, start command `npm start`. (If the QR code ever shows the wrong address, set an
  environment variable `PUBLIC_URL` to your site address.)

## Teacher guide
1. Open the site on the classroom computer and press **Create game**. A room code and QR code appear.
2. Each group opens the QR code / `/play` on its Chromebook and picks a hat colour (up to 6 teams).
3. Choose presents to win, when buzzers open, how many snowball questions, and a question set for each round, then **Start**.
4. Keys on the host computer: **Space** next question / open buzzers, **Y** correct, **N** wrong, **S** skip, **R** teacher remote info, **Esc** back to lobby.
5. Teacher remote: press **R**, open the `/teacher` address on your phone and enter the room code and PIN. It shows the answer privately and has the same buttons.

Several teachers can run their own games at the same time; each game has its own room code.

## Question sets
Put CSV files in `sets/` (or use **Upload CSV** in the lobby for a one-off). Columns: `question,answer,type`.
`type` can be `present`, `snowball`, or left blank to let the game choose. Save from Excel / Google Sheets as CSV (UTF-8).

## Art
`tools/process_art.py` turns your 1280x720 exports into `public/img` (crops, cleans, shrinks the character frames).
`python3 tools/process_art.py <folder of PNGs> <folder of Character_Animation>`
Things to tweak are at the top of `public/js/host.js` (animation speed, where the snowball leaves the hand, character size)
and in `server.js` (hat colours, timings).
Font: to use your own, save it as `public/fonts/quiz.otf` (`quiz.ttf` or `quiz.woff2` also work). The file name must match exactly, in lowercase.
If it is missing or fails to load the game falls back to Patrick Hand (also in `public/fonts`, open licence).
Extra background layer: put `Background_3.png` (the raw 1280x720 export) in `public/img` and it appears between the two hills automatically.
The host screen shows a red bar along the top if any picture files are missing.

Version check: the host screen shows a version (for example v3) at the top, and `/js/host.js` starts with the same version in a comment. If it isn't the newest, the latest files haven't been deployed yet.
