# Pilot: the player and goalie model's daily run in Blood

A port of `tools/players.js`'s daily run (with the parts of `tools/elo.js` and `tools/hist.js` it uses) to Blood 0.0.28,
on a side branch. The live job still runs the JavaScript; nothing here is read by the job, the page or the tests.

**Result (30 Dec 2026, today's data):** the `data/players.json` it writes is byte for byte the one `node tools/players.js`
writes (1,231,562 bytes, 1,694 players, every rating, lineup, goalie choice and game to come), checked by running it on a
scratch copy with the file's one field changed so it had to write the whole file again. Time: about 0.7 s against 2.5 s for
the JavaScript (about 3.5x). In the job that is about 2 seconds of a 21-minute run.

Not ported: `players.js fit` (the refit, by hand only); the Blood build refuses it and says to run the JavaScript.

Run: install Blood 0.0.28 (`sh install.sh --version 0.0.28`), then in this folder
`blood build -o players` and `NHL_DATA=<copy of data> NHL_STATE=<copy of state.json> NHL_TODAY=<date> ./players`.
Never point it at the real `data/` while comparing: it writes `players.json` where it reads it.
