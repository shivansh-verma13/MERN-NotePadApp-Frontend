# Notes

Notes is a private notebook with search, rich text formatting, and source-linked PDF notes. The public homepage includes a guided sample notebook you can try without signing in.

[Open Notes](https://nottepaddapp.netlify.app/) · [Backend repository](https://github.com/shivansh-verma13/NotepadAppBackend)

## What you can do

- Write and search your notes. Bold, italic, underline, and text colors save with the note and sync across devices.
- Drop in a PDF and select pages to add to a note. The PDF is read in the browser. Notes saves the text you choose to add.
- Find passages across selected notes, pin useful quotes, and jump back to the original text.
- On the owner review account, preview and approve exact excerpts before sending them to Cloudflare for an answer or PDF summary. Citations point to the source text.

## Run locally

Use Node 22.13+ on the Node 22 line, or Node 24+.

```sh
npm ci
npm start
```

Open http://localhost:3000. Start the paired backend for signed-in features. The frontend defaults to the same-origin `/notepad` proxy. For a separate local backend, set `REACT_APP_API_URL=http://localhost:4040/notepad` in an ignored `.env.local`. See [local integration](docs/LOCAL_INTEGRATION.md) and [the build tools guide](docs/TOOLCHAIN.md).

## Checks and deployment

```sh
npm run lint
npm test
npm run test:proxy
npm run build
npm run test:toolchain
```

Netlify builds production from `master`. The [release gate](scripts/notes-release.mjs) waits for GitHub checks on the exact frontend commit and a compatible Render backend whose own checks passed. When the build publishes, GitHub checks the live commit, homepage, and signed-out API response. For a frontend change that requires a newer API, update the minimum compatible backend commit in the release gate.
