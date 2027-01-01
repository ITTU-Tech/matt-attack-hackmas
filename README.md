# Matt Attack

Matt panics, so you don't have to. A nervous doormat checks your home through your phone camera before you leave, stops you when something is wrong or skipped, and remembers it for later: "Did I turn off the stove?"

<img src="docs/matt.png" width="300" alt="Matt, a doormat in an ugly Christmas sweater with fairy lights and a hat that is too small">

Built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/). The sweater is on purpose.

## Run it

    npm install
    ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
    npm start        # http://localhost:8080

## On a Fly.io Sprite

Matt lives on one [Sprite](https://docs.fly.io/sprites/index.md): it sleeps when nobody needs Matt, and its disk is the memory.

- **Claude connector:** set `ANTHROPIC_BASE_URL` to its gateway URL and `ANTHROPIC_API_KEY=sprites`, a placeholder. The real key never enters the Sprite.
- **Telegram connector (optional):** a Custom API connector with base URL `https://api.telegram.org`, the token in the URL path as `/bot{token}`. Set `MATT_TELEGRAM` to its gateway URL and `MATT_URL` to the page's address. Without it, the page does not offer messages.
- **Clock:** an [automation](https://docs.fly.io/sprites/sprites-2/automations.md) wakes the Sprite every 5 minutes and runs `curl -X POST http://localhost:8080/api/tick`.

`MATT_MODEL` changes the model (default `claude-opus-5-6`). `MATT_DAILY` is the most pictures Matt looks at in one day, for everyone together (default 300, about 1 US cent each). `MATT_VISION=cli` uses a local Claude Code sign-in instead, for slow offline tests.

## Test it

    npm test                  # rules and server
    python test/browser.py    # the real page with a fake camera and a scripted AI

## Two checks

- **Home:** stove, iron, window, front door.
- **Hotel:** AC, lights, and the things you are about to leave behind (shoes, passport, charger and so on).

`node tools/video-check.js walk.mp4 1 hotel` runs a real video through the same AI prompt and rules.

## Who decides

The AI only reports what is in each picture. Plain code decides: one unsafe look raises the alarm, two clear looks are needed to pass, with at most one unclear look between them, an unclear look never clears a problem, and a skipped item stops you until you say "No iron here" or "Leave anyway". Then the record says exactly what was not checked. Matt never says a home is safe or a door is locked.

In a hotel, lights and forgotten things are cleared only by your tap: one dark lamp says nothing about the others. Matt saves that as your word ("You told me you packed your shoes"), not as something Matt saw. Once you say a kind of thing is packed, Matt does not warn about that kind again in the same check.

Answers come from the saved record, in fixed sentences. Matt says "The door was shut. I can't tell if it was locked."

## Matt worries without being asked

Tell Matt when you leave. If your check is not done 15 minutes before that, Matt messages you on Telegram. If the time has passed and there is still no check, Matt panics. You can ask there too: "Did I turn off the stove?" and Matt answers with the photo. Nobody types a phone number: you open the chat with a one-time code, and `/stop` ends it.

What was checked, and what was not: [docs/security.md](docs/security.md).
