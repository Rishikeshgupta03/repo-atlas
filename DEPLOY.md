# Deploy (free tier)

One Render web service runs the API and the built React app on the same URL.
The app is not a separate static site. Express serves `client/dist`.

## Files that make this work

- `render.yaml` — Render blueprint: build command, start command, env var names.
- `server/src/index.js` — serves `client/dist` and sends `index.html` for any non-API route.

## Steps

1. Create a free MongoDB Atlas cluster (M0).
   - Cluster → Connect → Drivers → copy the `mongodb+srv://...` string.
   - Database Access: add a user with a password.
   - Network Access: allow `0.0.0.0/0` (Render IPs change).
2. Push this code to a GitHub repository (public or private).
3. In Render: New → Blueprint → pick the repository. Render reads `render.yaml`.
4. Render asks for three values:
   - `MONGO_URI` — the Atlas string. Add the database name, e.g. `/repo-atlas`.
   - `GEMINI_API_KEY` — free key from Google AI Studio (https://aistudio.google.com/api-keys). It turns on the Q&A panel (Phase 3). Without it, the rest of the app still works and Q&A shows a setup message.
   - `GITHUB_TOKEN` — optional. A plain GitHub token, no scopes. It raises the GitHub API limit from 60 to 5000 requests/hour.
5. Apply. The first build takes about 3 minutes.
6. Open `https://<service>.onrender.com/api/health`. It must show `"db":"connected"`, `"geminiKey":"set"` when the Q&A key is in place.

## How Q&A works (Phase 3)

- No extra npm package. The server calls the Gemini REST API with Node's built-in `fetch`.
- After a repo is ready, the server splits the stored files into small line chunks, embeds them once, and saves the vectors in MongoDB. The first question waits for this index if it is not ready yet.
- A question is embedded, the server ranks all chunks by cosine similarity in Node (no Atlas Vector Search), and sends the top chunks to the Gemini chat model. The answer cites excerpts like `[1]`, and the UI lists the source files and lines. Click a source to open it in the file viewer with those lines highlighted.
- Free-tier limits: the free key has per-minute and per-day limits. If a limit is hit, the panel shows a message and you can retry after a minute. On the free tier, Google may use the data to improve its products.
- Optional env vars: `GEMINI_CHAT_MODEL` (default `gemini-3.8-flash`) and `GEMINI_EMBED_MODEL` (default `gemini-embedding-001`). If a default model name is not found, the server lists the models for your key and picks a current one.
- Changing `GEMINI_EMBED_MODEL` makes old vectors useless: the index is rebuilt for that repo on the next question.

## Local production check

```bash
npm --prefix client install
npm --prefix server install
npm --prefix client run build
node server/src/index.js
```

Open `http://localhost:5000`. The page and the API use the same port.

## Limits of the free plan

- The service sleeps after 15 minutes without traffic. The first request then takes about 50 seconds.
- Free Render gives 512 MB RAM. The 50 MB file cap keeps memory safe.
- The dev server (`npm run dev:client`) still uses port 3011 and proxies `/api` to port 5000.
