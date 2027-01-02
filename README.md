# VidWords YouTube MCP Server

**A hosted [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI agent read YouTube videos — and cite the exact second it got the answer from.**

[![MCP Registry](https://img.shields.io/badge/MCP_Registry-com.vidwords%2Fyoutube-blue)](https://registry.modelcontextprotocol.io)
[![Docs](https://img.shields.io/badge/docs-vidwords.com-4f46e5)](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp)

[![Add to Cursor](https://img.shields.io/badge/Add_to-Cursor-000000?style=for-the-badge)](https://cursor.com/en/install-mcp?name=vidwords&config=eyJ1cmwiOiJodHRwczovL3ZpZHdvcmRzLmNvbS9tY3AifQ%3D%3D)
[![Add to VS Code](https://img.shields.io/badge/Add_to-VS_Code-0098FF?style=for-the-badge)](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522vidwords%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fvidwords.com%252Fmcp%2522%257D)

A language model cannot watch a video. Point it at this endpoint and it gains 26 tools for
searching transcripts, searching the videos you have already saved, reading a video's **frames** —
slides, charts, demos, on-screen text — answering questions with citations that are verified
before you see them, and following channels for new uploads.

No integration code to write and nothing to host.

```
https://vidwords.com/mcp
```

That URL is the whole configuration. Clients sign in over OAuth — no key to find or paste — and
headless ones can send an API key instead, as `Authorization: Basic <your-api-token>` or
`Authorization: Bearer <your-api-token>`.

Need the transcripts of a whole channel or playlist as files? Ask your assistant for it
(`bulk_transcripts`), or open `https://vidwords.com/bulk?channel=@HANDLE` in a browser. Listing the
videos is free.

Remote-only and hosted — there is nothing to install or self-host. This repository is the public
manifest, configuration reference and issue tracker for that endpoint.

---

## Quick start

**Most clients need no token at all.** The server speaks OAuth, so the client registers itself,
sends you to VidWords to sign in, and stores a credential it refreshes on its own. You can create
the account during that sign-in step. The free plan includes 25 transcripts and 200 AI Units a
month, plus 100 welcome transcripts for assistants and the API (once per person, used first), so you
can wire this up and use it before paying anything.

### Claude (claude.ai and Claude Desktop)

1. **Customize → Connectors**, then **+ Add → Add custom connector**.
2. URL: `https://vidwords.com/mcp`
3. Under the OAuth client options choose **Register automatically**. VidWords registers each
   connector itself (dynamic client registration), so Claude's default "published identity"
   option will not connect.
4. Connect, sign in to VidWords, and approve.

On a Team or Enterprise plan an owner adds it first, under **Organization settings → Connectors →
Add → Custom → Web**; members then connect from **Customize → Connectors**.

### ChatGPT

1. On chatgpt.com, open **[Plugins](https://chatgpt.com/plugins)**, select **+**, then **Add custom MCP server**.
2. Name: `VidWords` · Server URL: `https://vidwords.com/mcp` · Authentication: **OAuth**.
3. Accept the risk warning and select **Create as a plugin**, then sign in to VidWords and approve.
4. **Install** the new plugin, then type `@` in a chat and pick VidWords.

Do this on the web; on a workspace account an admin may need to allow custom MCP servers.

Either way, the host registers itself, sends you to VidWords to sign in, and shows a consent
screen naming exactly what it is asking for. Registration alone grants nothing — access begins
only when a signed-in person clicks **Approve**, and live connections can be revoked from the
[API & MCP page](https://vidwords.com/api-keys?utm_source=github&utm_medium=readme&utm_campaign=mcp)
with immediate effect.

### Claude Desktop from a config file

`claude_desktop_config.json` only runs **local (stdio)** servers — a remote `url` entry there is
not supported (and has been reported to wipe the file's `mcpServers` section). To declare the
server in the file anyway, bridge it with [`mcp-remote`](https://www.npmjs.com/package/mcp-remote),
which runs the same sign-in flow in your browser — still nothing to paste:

```json
{
  "mcpServers": {
    "vidwords": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://vidwords.com/mcp"]
    }
  }
}
```

Quit and reopen Claude Desktop after editing the file.

### Claude Code

```bash
claude mcp add --transport http vidwords https://vidwords.com/mcp
```

Then type `/mcp` in a session and choose **Authenticate**.

### Cursor — one click, or `.cursor/mcp.json`

Use the **Add to Cursor** button above, or:

```json
{
  "mcpServers": {
    "vidwords": {
      "url": "https://vidwords.com/mcp"
    }
  }
}
```

Cursor shows the server as **Needs login** — click that once and it runs the OAuth flow in your
browser. Because this file carries no secret, it is safe to commit, which the header form below
is not.

### VS Code

Use the **Add to VS Code** button above, or put this in `.vscode/mcp.json`:

```json
{
  "servers": {
    "vidwords": { "type": "http", "url": "https://vidwords.com/mcp" }
  }
}
```

VS Code asks you to sign in the first time the server starts.

### Codex CLI

```bash
codex mcp add vidwords --url https://vidwords.com/mcp
codex mcp login vidwords
```

## A static token instead

For CI, a container, or a client with no OAuth support, authenticate with a header. Create an
account at **[vidwords.com/register](https://vidwords.com/register?utm_source=github&utm_medium=readme&utm_campaign=mcp)**,
**verify your email**, then create a key on the
[API & MCP page](https://vidwords.com/api-keys?utm_source=github&utm_medium=readme&utm_campaign=mcp).
A key's value is shown once, when it is created.

### Claude Code

```bash
claude mcp add --transport http vidwords https://vidwords.com/mcp \
  --header "Authorization: Basic YOUR_API_TOKEN"
```

### Claude Desktop — `claude_desktop_config.json`

The same `mcp-remote` bridge as above, with the key instead of the sign-in. Keep the key in
`env`: Claude Desktop on Windows (and Cursor, and the Codex CLI) do not escape spaces inside
`args`, so `Basic YOUR_API_TOKEN` written there splits in two — the `mcp-remote` README's own
workaround:

```json
{
  "mcpServers": {
    "vidwords": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://vidwords.com/mcp",
               "--header", "Authorization:${VIDWORDS_MCP_AUTH}"],
      "env": { "VIDWORDS_MCP_AUTH": "Basic YOUR_API_TOKEN" }
    }
  }
}
```

### Cursor — `.cursor/mcp.json`

```json
{
  "mcpServers": {
    "vidwords": {
      "url": "https://vidwords.com/mcp",
      "headers": { "Authorization": "Basic YOUR_API_TOKEN" }
    }
  }
}
```

Keep this out of version control, or use `~/.cursor/mcp.json` instead — the header holds a live
credential.

### Codex CLI — `~/.codex/config.toml`

```toml
[mcp_servers.vidwords]
url = "https://vidwords.com/mcp"
env_http_headers = { "Authorization" = "VIDWORDS_MCP_AUTH" }
```

```bash
export VIDWORDS_MCP_AUTH="Basic YOUR_API_TOKEN"
```

Or let Codex build the header. `bearer_token_env_var` sends `Authorization: Bearer <value>`, which
this server takes too; the variable then holds the key alone, without `Basic`:

```toml
[mcp_servers.vidwords]
url = "https://vidwords.com/mcp"
bearer_token_env_var = "VIDWORDS_API_TOKEN"
```

### Clients without custom-header support, and Docker

This repository also ships a small **stdio proxy** (`src/index.js`) that speaks MCP on
stdin/stdout and forwards tool calls to the hosted endpoint. Use it when your client cannot
send a custom HTTP header, or when you want the server in a container:

```json
{
  "mcpServers": {
    "vidwords": {
      "command": "npx",
      "args": ["-y", "github:haljishi/vidwords-mcp"],
      "env": { "VIDWORDS_API_TOKEN": "YOUR_API_TOKEN" }
    }
  }
}
```

> Run straight from this repository — the proxy is not published to npm, so a
> bare `npx @vidwords/mcp` will not resolve.

```bash
docker build -t vidwords-mcp .
docker run --rm -i -e VIDWORDS_API_TOKEN=YOUR_API_TOKEN vidwords-mcp
```

The proxy lists fourteen of the 26 tools: all but the twelve marked † [below](#the-26-tools), which need
a direct connection to the hosted endpoint.

The tool schemas are declared inline in the proxy, so `initialize` and `tools/list` answer
without any credentials. Resource discovery is also local; the upstream is contacted when a tool, prompt, or UI resource is requested.
The proxy also exposes the analysis and account MCP Apps resources. Compatible hosts can render
interactive cards; the analysis card includes **Show full analysis**. UI resource reads and tool
calls use the same authenticated upstream, and structured results pass through unchanged.

A call without `VIDWORDS_API_TOKEN` returns a readable error rather than failing the
handshake. `VIDWORDS_MCP_URL` overrides the endpoint if you are pointing at a non-production
instance.

The generic [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) bridge works too:

```json
{
  "mcpServers": {
    "vidwords": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://vidwords.com/mcp",
               "--header", "Authorization:${VIDWORDS_MCP_AUTH}"],
      "env": { "VIDWORDS_MCP_AUTH": "Basic YOUR_API_TOKEN" }
    }
  }
}
```

Ready-made config files live in [`examples/`](./examples).

---

## The 26 tools

Two balances pay for them. **Transcripts**: reading one new video uses one. **AI Units** pay for
reading frames, for transcribing audio and for what an AI model writes. A fresh frame analysis uses
both: 1 transcript, plus AI Units per minute of video. A video the account has already fetched is in
its Library, and **reading it again is free** — another time range, another page, a search after a
fetch. Every metered result reports what it `charged`.

| Tool | What it does | Cost |
| --- | --- | --- |
| `search_transcript` | Find where a video discusses something. Takes one video **or a list of up to 25**, so one call can answer a question across a whole channel. Returns the matching moments with timestamps, quoted context, and `youtube.com/watch?v=…&t=…s` deep links. Optional `from`/`to`. | 1 transcript per new video |
| `get_transcript` | Transcript text for up to 25 videos, or the span between two timecodes. `lang` picks a caption track, `maxChars` pages a long transcript, `source: "audio"` transcribes the speech itself. | 1 transcript per new video |
| `translate_transcript` | A video's transcript translated by AI into **any** language, line for line: every line keeps its timestamp, so it reads, cites and downloads like the original. For a language the video has no captions in (`get_transcript` then answers `language_unavailable` with an `aiTranslation` offer), or to translate an audio transcription. `estimateOnly: true` returns the price without translating. | 2 AI Units per started minute of video, only when it succeeds; reopening is free · plus 1 transcript for a new video |
| `search_library` | Full-text search across every transcript the account has already saved, with timestamps and deep links. | Free |
| `list_library` | The account's saved videos, newest first, plus the latest finished analysis ID. | Free |
| `list_analyses` | Saved AI Watch analyses with IDs, status and result links; supports pagination and video filtering. | Free |
| `write_posts` † | A LinkedIn post, a thread, a newsletter and word-for-word quotes with their moments, written from one video. Meant for your own videos; from somebody else's, name the source. | 16 AI Units for all parts together, only when they are written, plus 1 transcript for a new video; the same video, brief and language opens free |
| `list_languages` | The caption tracks a video has, and which are auto-generated (the speech) versus uploaded (possibly translations). | Free |
| `find_videos` † | Up to 20 YouTube videos on a topic, for when no link is given. | 1 transcript, or nothing if none is found. Reading one costs 1 more |
| `list_channel_videos` | The newest uploads of a channel (handle, URL or `UC…` id), or its Shorts or past live streams: 25 on Free, up to 500 on Starter and up or with a Channel Pass. | 1 transcript |
| `bulk_transcripts` † | Every transcript of a channel (its videos, Shorts or past live streams), a playlist or a list of links as **one file**, or as a pack for a ChatGPT project, Claude or NotebookLM. The agent first says how many videos it is and what it uses, and starts only after you agree. The job goes on when the chat is closed. | Price check free · 1 transcript per new video with captions · Free: the first 5 videos, once |
| `list_watchlists` | The account's Radar watchlists and how much each has recorded. | Free |
| `watchlist_activity` | Newest uploads Radar has recorded for one watchlist. | Free |
| `daily_brief` † | What the channels you follow published in the last day (or up to a week), with transcripts, in one call. | Listing free · 1 transcript per new video |
| `create_watchlist` † | Create a named Radar watchlist. Automatic analysis starts off. | Free |
| `add_watchlist_channel` † | Monitor a channel URL, `@handle` or `UC…` id on a watchlist, up to 25 channels each. | Free |
| `check_watchlist` † | Check a watchlist's channels for new uploads now. Never starts a paid analysis. | Free |
| `update_watchlist` † | Rename or pause a watchlist; set digest emails, title filters and monthly analysis ceilings. | Free to change; automatic analysis, if turned on, is billed at the usual rates |
| `preview_watchlist_filters` † | Test unsaved title filters against the latest 20 recorded uploads. | Free |
| `remove_watchlist_channel` † | Stop monitoring one channel and delete its recorded history on that watchlist. | Free |
| `delete_watchlist` † | Delete a watchlist with its channels and recorded videos. | Free |
| `set_radar_paused` † | Pause or resume all Radar monitoring and digest emails for the account. | Free |
| `account` | Plan and both balances, so the agent can price a job before running it. | Free |
| `analyze_video` | Start a frame-level analysis — slides, charts, demos and on-screen text, not just captions. Returns an `analysisId` immediately. `mode` is `quick`, `smart`, `deep` or `auto`; Deep runs on any plan with enough AI Units. `estimateOnly: true` returns the price instead, without starting anything. | 1 transcript, then AI Units per minute: Quick 2.8, Standard 4, Deep 30 · estimate free |
| `get_analysis` | Read a finished analysis: overview, chapters, key points, timestamped evidence and steps. Omit `analysisId` to open the latest finished result. `waitSeconds` (up to 25) holds the call until it is ready instead of polling. | Free |
| `ask_video` | Ask a question against a finished analysis. Citations are verified against stored evidence or dropped. | 6 AI Units per question |

† Hosted endpoint only; the stdio proxy in this repository does not list it.

### Check the Library first

`search_library` and `list_library` read what the account already has, for nothing. An agent
that searches the Library before fetching a video again answers "what did that interview I
watched last week say about pricing" without spending anything, and without the round trip.

### Prefer `search_transcript` over `get_transcript`

Both use one transcript per new video, so there is no billing reason to choose. The reason is context.
Ask "what did this two-hour interview say about pricing?" and `get_transcript` returns roughly
20,000 words, of which perhaps 300 are about pricing — those 300 now compete for attention with
19,700 that are not, and the answer gets worse, slower and more expensive to generate.

`search_transcript` returns only the matching stretches, each with a deep link. Reach for
`get_transcript` when you genuinely want the whole text: an export, a diff, a corpus.

### Ask for a span, not a whole video

Both transcript tools take optional `from` and `to` timecodes — seconds (`615`), `m:ss`
(`10:20`) or `h:mm:ss` (`1:02:13`):

```json
{ "videos": ["dQw4w9WgXcQ"], "from": "10:20", "to": "11:00" }
```

These are the same formats the tools print back, so a timestamp out of one answer can be
pasted straight into the next question. A timecode that cannot be parsed is refused before
anything is fetched, so a typo costs nothing — it never silently widens to the whole video.

### Page a long transcript instead of guessing ranges

`get_transcript` takes `maxChars`. A result cut short says `truncated: true` and carries
`nextFrom`, the second to continue from; pass it back as `from`. The cut always lands between
captions, and every page after the first is a re-read of a video already in the Library — free.

```json
{ "videos": ["dQw4w9WgXcQ"], "maxChars": 20000 }
```

### Which language you got, and why

A caption track's language is not necessarily the language spoken. An **auto-generated** track
transcribes the speech; an **uploaded** one may be a translation — some videos carry a dozen
community translations and no track in the language actually spoken. So every transcript says
why it is the track it is:

- `selectionReason`: `requested`, `spoken_language` (it matches the speech), `caption_fallback`
  (no track is known to match the speech — English, if present, was picked for readability),
  `translated` or `audio_transcription`.
- `spokenLanguage`: the language being spoken when it is known, otherwise `null` — not a guess.
- `lang` asks for a track. If the video has none in that language, `get_transcript` answers
  `language_unavailable` with the `availableLanguages` it does have, and charges nothing.
- `source: "audio"` transcribes what is said instead of reading captions — the way to get the
  original words when every caption is a translation. It is priced like any audio transcription
  (3 AI Units per minute of video, on top of the transcript) and passing it is the consent.

- No track in the language you want, and YouTube cannot translate into it? `translate_transcript`
  translates the transcript with AI into any language, timestamps kept (2 AI Units per started
  minute, charged once and only on success; reading it again is free).

`list_languages` answers the same question for free, from what is already stored.

### One call across a channel

`search_transcript` accepts a list, which is how you answer "what has this channel said about
X" without a round trip per video. Get the ids from `list_channel_videos` first:

```json
{ "video": ["VIDEO_ID_1", "VIDEO_ID_2", "VIDEO_ID_3"], "query": "pricing" }
```

Each new video uses the usual 1 transcript, and one unavailable video is reported in
its own row rather than failing the call — the others were fetched and charged for, so you still
get them.

If you want the text files themselves rather than an answer, the website does that as one job:

- [Playlist to text](https://vidwords.com/youtube-playlist-transcript?utm_source=github&utm_medium=readme&utm_campaign=mcp) saves every transcript in a playlist, in playlist order.
- [Channel to text](https://vidwords.com/youtube-channel-to-text?utm_source=github&utm_medium=readme&utm_campaign=mcp) saves the transcripts of a channel's videos, one file per video or all in one.

### It reads the picture, not only the captions

`analyze_video` looks at slides, charts, code samples and on-screen text that is never spoken
aloud. `ask_video` then answers against that stored analysis, and **every citation is checked
before you see it**: a visual claim has to match a frame that was actually recorded, a spoken
claim has to land on a real transcript segment. Anything that fails is dropped, and when nothing
survives the answer says the evidence is insufficient rather than producing a confident guess.

That is occasionally annoying — a refusal is a worse demo than a fluent answer — and it is the
only version of this feature that is safe to put in front of an agent, because an agent repeats
what it is told without the scepticism a human reader applies.

---

## Which AI writes what

VidWords gives your assistant text from videos. Some of that text is written by another AI model,
not by Claude, ChatGPT or the assistant you use. The result then says so in `writtenBy`.

| What you get | Who writes it | What we send them |
| --- | --- | --- |
| The analysis of a video, and answers about it: `analyze_video`, `get_analysis`, `ask_video` | Gemini, run by Google | The public YouTube address, title, channel, chapters and captions. For an answer: your question, the saved analysis and the captions |
| Posts from a video: `write_posts` | Gemini, run by Google | The title and the transcript, what you said about the readers, the goal and the tone, and your analysis of the video if you have one |
| A translation: `translate_transcript` | An AI model run by Cerebras | The lines of the transcript and the two languages |
| A transcript made from the sound, only when you ask for it: `get_transcript`, `search_transcript`, `translate_transcript`, `analyze_video` | A speech-to-text model run by DeepInfra, Cloudflare, Groq or ElevenLabs | The sound of the video |
| Transcripts from captions, whole channels, daily brief, searches and lists | No AI model of ours. The captions come from YouTube, which makes some of them automatically | Nothing |
| The answer you read in the chat | Your own assistant, for example Claude or ChatGPT | What the tools return |

If you turn on automatic analysis for a watchlist, new videos are analyzed as in the first line. We
do not send your name or your email address to these companies.

## Auth, cost and limits

- **If you pasted a token: `Basic` or `Bearer`, both work.** The token is sent as-is; you do not
  base64-encode a `user:pass` pair. Clients that signed in carry their own credential and this does not apply.
- **Verify your email first.** Until you click the verification link every call returns `403`
  with `{"error":"email_unverified"}` — the most common first-call failure on a new account.
- **Balances are shared** with the REST API and the website. Each new video uses 1
  transcript; frame analysis adds AI Units per minute, and so does audio transcription. A run refused before it
  starts costs nothing, and `analyze_video` with `estimateOnly: true` quotes the price for free.
- **Rate limit per minute, by plan:** Free 60, Starter 200, Pro 500, Team 1,000 requests. The
  server is stateless, so a client re-runs `initialize` before every call and one tool call is
  several requests. `analyze_video` has its own ceiling of 10 starts per minute, shared with the
  REST route.
- **RapidAPI tokens are refused here.** That identity is metered per call and has no account
  behind it, neither of which survives a tool-calling session. Use a VidWords API token.
- **Stateless by design.** No resumable SSE streams, no session to delete; every tool answers in
  one shot. `GET` and `DELETE` return a JSON-RPC error rather than an HTML 404.
- **No captions, or the wrong ones.** For a video with no caption track, pass
  `transcribeAudio: true` to transcribe it from the audio; to replace captions that exist (all
  uploaded translations, say), pass `source: "audio"`. Both are paid features, priced per minute
  of video, and never run without being asked for.

Full numbers: [pricing](https://vidwords.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=mcp).

---

## Prompts

The server also publishes three prompts, which clients such as Claude show as ready-made actions.
Each tells the model which tools to use and in what order, cheapest first.

| Prompt | Arguments | What it does |
| --- | --- | --- |
| `summarize_video` | `video` | A timestamped summary of one video, read the cheapest way available. |
| `research_channel` | `channel`, `topic` | What a channel has said about a topic, with cited moments. |
| `find_in_my_library` | `topic` | Searches everything already saved — free. |

## Agent skill

[`skills/youtube-transcripts/SKILL.md`](skills/youtube-transcripts/SKILL.md) is a drop-in agent
skill for this server — tool selection, timecode spans, channel-wide search, the cost table and
the error codes worth acting on, in the format Claude and compatible agents load directly.

Copy the folder into your agent's skills directory:

```bash
git clone --depth 1 https://github.com/haljishi/vidwords-mcp
cp -r vidwords-mcp/skills/youtube-transcripts ~/.claude/skills/
```

It assumes the MCP server is configured (see Quick start). The point of it is that an assistant
which has read the skill knows to reach for `search_transcript` with a timecode span instead of
pulling a whole two-hour transcript into its context.

## Documentation

- [Agent skill (SKILL.md)](skills/youtube-transcripts/SKILL.md)
- [YouTube MCP server — overview](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp)
- [Setup in Claude Code](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp#claude-code)
- [Setup in Claude Desktop](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp#claude)
- [Setup in Cursor](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp#cursor)
- [Setup in ChatGPT](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp#chatgpt)
- [Setup in Codex CLI](https://vidwords.com/resources/youtube-mcp-server?utm_source=github&utm_medium=readme&utm_campaign=mcp#codex)
- [REST API documentation](https://vidwords.com/api-docs?utm_source=github&utm_medium=readme&utm_campaign=mcp)

## Support

Open an issue here for anything about the MCP surface — a tool that misbehaves, a client whose
config we have not documented, a schema that could be clearer. Account and billing questions go to
[support](https://vidwords.com/contact?utm_source=github&utm_medium=readme&utm_campaign=mcp).

## License

The contents of this repository (documentation and configuration examples) are MIT licensed. The
hosted service itself is proprietary and governed by the
[VidWords terms](https://vidwords.com/terms?utm_source=github&utm_medium=readme&utm_campaign=mcp).

---

Independent product; not affiliated with YouTube or Google.
