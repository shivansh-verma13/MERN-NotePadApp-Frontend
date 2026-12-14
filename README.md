# Notes

Write notes, add text from PDFs, and find the passages you saved. Try the sample notebook on the homepage before signing in.

[Open Notes](https://nottepaddapp.netlify.app/) · [Backend repository](https://github.com/shivansh-verma13/NotepadAppBackend)

## Using Notes

- Notes saves bold, italics, underline, and text color with each note. Open the same note on another device to see its formatting.
- Drop a PDF into the editor and choose pages to add. Your browser reads the file. Notes saves the text you add.
- Use **Find in notes** to search selected notes. Pin a quote or jump back to its source.
- The owner review account can ask Cloudflare to answer a question or summarize PDF text. Notes shows the excerpts first. You choose whether to send them.

Loading states show when Notes is checking your session or fetching notes. The interface respects your reduced-motion setting.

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

Netlify builds `master` after GitHub checks pass for that commit and Render is serving a compatible backend that passed its checks. After publication, GitHub verifies the live commit, the homepage, and the signed-out API response.

If the frontend needs a newer API, update the minimum backend commit in [the release script](scripts/notes-release.mjs).

## Reset a forgotten password

While signed in, open the account menu, choose **Password recovery**, confirm your current password, and save the one-time code somewhere private. At sign-in, choose **Forgot password?** to use the code and set a new password. Save the new code shown after reset and sign in again. For an account with a duplicate legacy username, use the part before the dot as the optional account ID at login. Accounts without a previously saved recovery code cannot reset their password from the sign-in page.

### Verified-email recovery

When the backend has a verified mail sender configured, signed-in users are prompted to add a recovery email. They re-enter their current password, then follow the email link and explicitly confirm their address. On the login page, **Forgot password? → Use a verified email instead** sends a reset link after they enter their username and verified address. The email link expires after 30 minutes and works once. Saved recovery codes still work. This does not backfill email addresses for people who are already locked out.
