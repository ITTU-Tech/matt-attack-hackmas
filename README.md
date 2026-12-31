# Matt Attack

He panics, so you don't have to. Matt is a nervous doormat that checks your home through your phone camera before you leave, stops you when something is wrong or skipped, and remembers it for later: "Did I turn off the stove?"

Work in progress for [Fly.io Hack-mas 2026](https://fly.io/hackmas/).

## Run it

    npm install
    ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
    npm start        # http://localhost:8080

On a Fly.io Sprite, set `ANTHROPIC_BASE_URL` to the Claude connector's gateway URL and `ANTHROPIC_API_KEY=sprites` (a placeholder; the real credential never enters the Sprite).

`MATT_MODEL` changes the model (default `claude-opus-5-6`). `MATT_DAILY` is the most pictures Matt looks at in one day, for everyone together (default 300, about 1 US cent each). `MATT_VISION=cli` uses a local Claude Code sign-in instead, for slow offline tests.

## Test it

    npm test                  # rules and server
    python test/browser.py    # the real page with a fake camera and a scripted AI

## Two checks

- **Home:** stove, iron, window, front door.
- **Hotel:** AC, lights, and the things you are about to leave behind (shoes, passport, charger and so on).

`node tools/video-check.js walk.mp4 1 hotel` runs a real video through the same AI prompt and rules.

## Who decides

The AI only reports what is in each picture. Plain code decides: one unsafe look raises the alarm, two clear looks in a row are needed to pass, an unclear look never clears a problem, and a skipped item stops you. Matt never says a home is safe or a door is locked.

In a hotel, lights and forgotten things are cleared only by your tap: one dark lamp says nothing about the others. Matt saves that as your word ("You told me you packed your shoes"), not as something he saw. Once you say a kind of thing is packed, he does not warn about that kind again in the same check.

What was checked, and what was not: [docs/security.md](docs/security.md).
