# Local AI Glossary

A glossary of 242 terms about running AI models on your own hardware, from "token" to "autotune lottery". Each entry says what the thing is in a few plain sentences, then why it matters.

It is for people who follow local AI and keep meeting words nobody explains. You don't need to be a developer to read it. You can search, browse by category or go through the terms as flashcards. It is a web app with no framework and no packages to download, and it is built to be added to a phone's home screen and used offline.

The definitions have not all been reviewed by an expert. Check anything you plan to rely on.

## Install

You need Python 3.7 or newer. Clone the repository and start the local server:

```bash
git clone https://github.com/blizzardbase/local-ai-glossary.git
cd local-ai-glossary
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open <http://127.0.0.1:4173>. Only your own computer can reach that address. Press Ctrl+C to stop.

With Node installed you can also use `npm run dev` for the same server. There is nothing to `npm install`.

To use it on a phone, host the `public/` folder on any static host that serves HTTPS, at the root of its own address. Open it in the phone's browser and add it to the home screen. Offline use and home screen install have not been tested.

## Remove

1. Stop the server with Ctrl+C.
2. In the browser, clear the site data for `127.0.0.1:4173` (or your host's address). This deletes the offline copy and your flashcard progress.
3. On a phone, delete the home screen icon.
4. Delete the folder.

## Ask AI (optional)

When a search finds nothing, the app can ask Claude for a definition. This part needs a server function, so the local server above does not provide it.

`api/ask.js` is written for Vercel. Deploy the whole folder there and set `ANTHROPIC_API_KEY` in the project's environment settings, using a key from <https://console.anthropic.com>. Each lookup is billed to that key. The limit of five requests a minute per address is easy to get around, so set a spending limit on the account too.

The function has been tested with a stand-in for the API. It has not been run against the real service or on Vercel.

## Change the terms

You need Python 3.7 or newer and Node 20.11 or newer (tested with Node 26). Edit the files named `scripts/terms-*.json`, then:

```bash
npm run build   # writes public/data/terms.json and the icons
npm run check   # builds the data again and runs the tests
```

Don't edit `public/data/terms.json` by hand. The build stops on a duplicate id, a missing field, a link to a term that does not exist, or a dash in a definition (real names such as `top-p` are allowed).

Each entry requires `id`, `term`, `category` and `short`. The `aka` field adds optional search terms.

```json
{
  "id": "prefix-caching",
  "term": "Prefix caching",
  "aka": ["automatic prefix caching", "APC"],
  "category": "serving",
  "short": "Two or three sentences saying what it is.",
  "why": "One sentence saying why anyone cares.",
  "related": ["radix-cache", "cache-hit-rate"]
}
```

## License

[MIT](LICENSE).
