# Security notes

What was checked on 31 December 2026, and what was not. This is a list of checks, not a promise.

## What is protected, and how

| Risk | What stops it |
|---|---|
| Someone takes the AI key | The key is not on the Sprite. The app calls the Claude connector's gateway with a placeholder |
| Someone runs up the AI bill | 300 pictures a day for everyone together (`MATT_DAILY`, kept on disk), 100 a day per internet address, 150 per check, 600 KB per picture |
| Someone fills the disk | 40 new checks a day per address, 1,000 for everyone |
| Someone sees another person's room | Checks and photos belong to a random ID in a cookie that page scripts cannot read. Another visitor gets "not found" |
| Another website uses your visit | Requests from other sites are refused, and the page cannot be put in a frame |
| A sign in the room tells the AI to say "safe" | The AI can only pick from fixed words, and plain code decides. Two test signs were ignored |
| Someone uses Matt to send spam | Matt can only write to a Telegram chat that was opened with a one-time code from the page. The code works once, for one hour. `/stop` ends it |
| Someone takes the Telegram token | It stays in the connector, like the AI key |
| The AI is tricked into showing a message | The only AI text on the screen is a camera direction. It must start like "Show me", stay short, and may not contain words such as "safe" or "leave" |
| Path tricks to read server files | Only files in `public/` are served |

Internet addresses are counted in memory for the day and never saved.

## Tests

`npm test` covers limits, other visitors, other sites, wrong files, path tricks and two requests at once. A search for keys through every file and every saved version found none, and `npm audit` found no known problems in the packages.

Telegram was tried once for real, on 1 January 2027 with one chat: linking, a warning Matt sent first, and a question answered with the saved photo. The other cases, such as a blocked chat or an old code, are tested with a pretend Telegram.

The public page was tried from outside on 1 January 2027: the server's own files and the clock could not be reached, another site could not start a check, and the limit per address held when the visitor faked a new address every time.

## Known limits

- Photos of what Matt finds stay on the Sprite until you press "Delete all my photos". There is no automatic clean-up yet.
- People behind one shared address share its limit, and the per-address count starts again when the app restarts. The 300 a day does not.
- Someone with many addresses can still use up the day. That costs at most 300 pictures, and Matt is closed until the next day (UTC).
- Matt can be wrong, and never says a home is safe or a door is locked.

- Matt keeps your Telegram chat number and leaving time until you send `/stop` or press "Delete all my photos".

## Not tested

- Heavy traffic, and an outside security review.
