#!/usr/bin/env node
/**
 * VidWords MCP proxy.
 *
 * Exposes the hosted VidWords MCP server (https://vidwords.com/mcp) as a local
 * stdio server, for Docker deployments and for clients that cannot send a custom
 * HTTP header.
 *
 * Tool schemas are declared inline, so `initialize` and `tools/list` answer
 * without any credentials — the upstream endpoint is not contacted until a tool
 * is actually called. `tools/call` forwards to the upstream with
 * `Authorization: Basic ${VIDWORDS_API_TOKEN}`.
 *
 * TOOLS and PROMPTS below are the upstream server's own `tools/list` and
 * `prompts/list` answers, copied verbatim — same names, parameters, bounds,
 * defaults, descriptions and annotations — so calls round-trip without remapping
 * and an agent reads the same guidance (prices, when to use each tool) either way.
 * Hand-maintained copies drifted: this file still offered a single-video
 * search_transcript with no time range long after upstream took a list and
 * from/to. When upstream changes, re-capture both lists rather than editing here.
 *
 * Most users do not need this file: point your client straight at
 * https://vidwords.com/mcp with the Authorization header, or use OAuth from
 * claude.ai and ChatGPT. See the README.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const UPSTREAM_URL = process.env.VIDWORDS_MCP_URL || 'https://vidwords.com/mcp';
const API_TOKEN = process.env.VIDWORDS_API_TOKEN;

// Captured from the deployed server source, 2026-10-10; translate_transcript added 2026-10-21 (haljishi/vidwords#733). Preserve UI metadata:
// resources/list works offline; resources/read forwards through the authenticated upstream.
const TOOLS = [
  {
    "name": "search_transcript",
    "title": "Search video transcripts",
    "description": "Search one or many YouTube videos for a phrase or topic and return the matching moments with timestamps and deep links you can cite. Costs 1 Cloud Request per video the account does not already have (the transcript is fetched to search it); searching a video already in its library is free. Use this instead of get_transcript when the user asks what a video says about something — pass a list to answer \"what does this channel say about X\" in a single call (get the ids from list_channel_videos first).",
    "inputSchema": {
      "type": "object",
      "properties": {
        "video": {
          "description": "A YouTube video URL or 11-character id, or a list of them (max 25 per call)",
          "anyOf": [
            {
              "type": "string"
            },
            {
              "minItems": 1,
              "maxItems": 25,
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          ]
        },
        "videos": {
          "description": "Alias for \"video\".",
          "anyOf": [
            {
              "type": "string"
            },
            {
              "minItems": 1,
              "maxItems": 25,
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          ]
        },
        "query": {
          "type": "string",
          "minLength": 1,
          "description": "Words to find. All terms must appear near each other; not a strict phrase match."
        },
        "contextSegments": {
          "default": 1,
          "description": "How many caption segments of surrounding context to include with each match.",
          "type": "integer",
          "minimum": 0,
          "maximum": 5
        },
        "from": {
          "description": "Only search from this point on. Seconds (\"615\"), \"m:ss\" (\"10:20\") or \"h:mm:ss\".",
          "type": "string"
        },
        "to": {
          "description": "Only search up to this point. Same formats as \"from\".",
          "type": "string"
        },
        "transcribeAudio": {
          "description": "Allow transcribing the AUDIO of videos that have no captions. Off by default because it is priced by duration — 3 AI Units per minute of video, on top of the Cloud Request — so a batch of long captionless videos can spend a large share of the account’s monthly allowance in one call. Left off, such a video is reported as having no transcript and nothing is charged for it.",
          "type": "boolean"
        }
      },
      "required": [
        "query"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": true
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "get_transcript",
    "title": "Get full video transcripts",
    "description": "Fetch the complete transcript text for one or more YouTube videos, or just the part between two timecodes. Costs 1 Cloud Request per video the account does not already have; re-reading a video already in its library (another time range, another page) is free, and each result reports what it `charged`. Prefer search_transcript when you only need the parts about a specific topic — full transcripts of long videos are large and mostly irrelevant to the question. When the user names a time span (\"what was said between 10:20 and 11:00\"), pass from/to rather than fetching the whole thing.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "videos": {
          "minItems": 1,
          "maxItems": 25,
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "YouTube video URLs or ids (max 25 per call)"
        },
        "lang": {
          "default": "",
          "description": "Caption language code, e.g. \"en\", \"es\". Omit for the video's default track. If the video has no track in that language the result is a `language_unavailable` error listing `availableLanguages`, and nothing is charged — retry with one of those codes. Every result says why its track was chosen: `selectionReason` \"caption_fallback\" means no track is known to match the speech (uploaded tracks are often translations), so do not report its `language` as the language spoken in the video.",
          "type": "string"
        },
        "from": {
          "description": "Start of the span to return. Seconds (\"615\"), \"m:ss\" (\"10:20\") or \"h:mm:ss\" (\"1:02:13\").",
          "type": "string"
        },
        "to": {
          "description": "End of the span to return. Same formats as \"from\".",
          "type": "string"
        },
        "maxChars": {
          "description": "Return at most this many characters per video, cut on a caption boundary. A cut result has `truncated: true` and `nextFrom` (seconds): pass that as `from` to read the next page — free, since the video is then already in the library.",
          "type": "integer",
          "minimum": 1000,
          "maximum": 200000
        },
        "transcribeAudio": {
          "description": "Allow transcribing the AUDIO of videos that have no captions. Off by default because it is priced by duration — 3 AI Units per minute of video, on top of the Cloud Request — so a batch of long captionless videos can spend a large share of the account’s monthly allowance in one call. Left off, such a video is reported as having no transcript and nothing is charged for it.",
          "type": "boolean"
        },
        "source": {
          "description": "\"audio\" transcribes what is SPOKEN even when captions exist — use it when the captions are uploaded translations rather than the speech (selectionReason \"caption_fallback\", or a language_unavailable error saying none is auto-generated). Paid: 3 AI Units per minute of video plus the Cloud Request, and it is itself the consent to spend that. The result's spokenLanguage is the language detected; `lang` does not translate it.",
          "type": "string",
          "enum": [
            "captions",
            "audio"
          ]
        }
      },
      "required": [
        "videos"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": true
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "translate_transcript",
    "title": "Translate a transcript with AI",
    "description": "Translate one video’s transcript into ANY language with AI, line for line: every caption line keeps its timestamp, so the translation reads, cites and downloads like the original. Use it when the user wants the transcript in a language the video has no captions in (get_transcript then answers `language_unavailable` with `aiTranslation`), or wants an audio transcription translated. YouTube’s own caption translations stay on get_transcript’s `lang`. Price: 2 AI Units per started minute of video (a 10-minute video costs 20), plus 1 Cloud Request if the video is not in the library yet. The whole transcript is translated and charged once, and only when the translation is returned: a failure or a refusal costs no AI Units, and reading it again (another range, the next page) is free. Confirm the price with the user first unless they asked for the translation; `estimateOnly: true` returns the exact price without translating. To understand a few minutes of a long video, get_transcript with from/to is cheaper: translate that span yourself.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "video": {
          "type": "string",
          "description": "YouTube video URL or id"
        },
        "lang": {
          "type": "string",
          "maxLength": 20,
          "description": "Language to translate into, as a code: \"es\", \"pt-BR\", \"sw\", \"zh-Hant\", \"ar\"…"
        },
        "sourceLang": {
          "type": "string",
          "maxLength": 20,
          "description": "Caption track to translate FROM (a code from `availableLanguages`). Omit for the video’s own language, which is almost always right."
        },
        "from": {
          "type": "string",
          "description": "Return only the translation from this point. Seconds (\"615\"), \"m:ss\" (\"10:20\") or \"h:mm:ss\". The whole transcript is still what is translated and charged, once."
        },
        "to": {
          "type": "string",
          "description": "End of the span to return. Same formats as \"from\"."
        },
        "maxChars": {
          "type": "integer",
          "minimum": 1000,
          "maximum": 200000,
          "description": "Return at most this many characters, cut on a caption boundary. A cut result has `truncated: true` and `nextFrom`: pass that as `from` to read the next page, free."
        },
        "transcribeAudio": {
          "type": "boolean",
          "description": "Allow transcribing the AUDIO of videos that have no captions. Off by default because it is priced by duration — 3 AI Units per minute of video, on top of the Cloud Request — so a batch of long captionless videos can spend a large share of the account’s monthly allowance in one call. Left off, such a video is reported as having no transcript and nothing is charged for it."
        },
        "estimateOnly": {
          "type": "boolean",
          "description": "Return the price (`estimate.aiUnits`) and whether the account can pay it, without translating or spending AI Units. Reading the source transcript for a video not yet in the library still costs its Cloud Request, and saves it, so the translation after it does not pay that again."
        }
      },
      "required": [
        "video",
        "lang"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": true
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "list_channel_videos",
    "title": "List a channel’s recent videos",
    "description": "Resolve a YouTube channel handle, URL or id to its recent uploads. Costs 1 Cloud Request. A Free account gets the channel’s newest 25; Starter and higher, or a Bulk Pass, up to 500.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "channel": {
          "type": "string",
          "description": "Channel @handle, URL, or UC… id"
        }
      },
      "required": [
        "channel"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": true
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "list_languages",
    "title": "List a video’s caption languages",
    "description": "The caption tracks a video has — language code, name, and whether it is auto-generated — so you can pass the right `lang` to get_transcript instead of guessing. An auto-generated track transcribes the speech; an uploaded one may be a translation. Free, and answers only from a stored tracklist; a video without one reports known:false rather than costing a Cloud Request.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "videos": {
          "anyOf": [
            {
              "type": "string"
            },
            {
              "minItems": 1,
              "maxItems": 25,
              "type": "array",
              "items": {
                "type": "string"
              }
            }
          ],
          "description": "A YouTube video URL or 11-character id, or a list of them (max 25 per call)"
        }
      },
      "required": [
        "videos"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "search_library",
    "title": "Search my saved transcripts",
    "description": "Full-text search across every transcript this account has already saved, returning the matching moments with timestamps and deep links. Free — no Cloud Request, no AI Units. Try this FIRST when the user asks about something they have watched or researched before, and before fetching a video again with get_transcript or search_transcript.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "query": {
          "type": "string",
          "minLength": 2,
          "maxLength": 200,
          "description": "Words to find. Accepts quoted phrases, OR, and a leading minus to exclude a word."
        },
        "limit": {
          "default": 8,
          "description": "How many videos to return (max 20), best match first.",
          "type": "integer",
          "minimum": 1,
          "maximum": 20
        },
        "page": {
          "default": 1,
          "description": "Page of results, starting at 1.",
          "type": "integer",
          "minimum": 1,
          "maximum": 50
        }
      },
      "required": [
        "query"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "list_library",
    "title": "List my saved videos",
    "description": "The videos this account has saved, newest first, with title, channel, language and whether the transcript is searchable with search_library. Free. Use it to see what the user already has before fetching anything; page with `before` set to the last item’s `savedAtMs`. Also returns latestAnalysis with the latest finished AI Watch analysisId: call get_analysis with that ID to display the full analysis.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "limit": {
          "default": 20,
          "description": "How many videos to return (max 100).",
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "before": {
          "description": "Only videos saved before this time (milliseconds since epoch) — the `savedAtMs` of the last item on the previous page.",
          "type": "integer",
          "minimum": -9007199254740991,
          "maximum": 9007199254740991
        }
      },
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "list_watchlists",
    "title": "List Radar watchlists",
    "description": "The account’s Radar watchlists — the YouTube channels it monitors for new uploads — with how many new videos each has recorded. Free.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "watchlist_activity",
    "title": "Recent uploads on a watchlist",
    "description": "The most recent videos Radar has recorded for one watchlist, newest first. Free. Pair with search_transcript to answer questions about what those videos said.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "watchlistId": {
          "type": "integer",
          "minimum": -9007199254740991,
          "maximum": 9007199254740991,
          "description": "Watchlist id from list_watchlists"
        },
        "limit": {
          "default": 20,
          "type": "integer",
          "minimum": 1,
          "maximum": 50
        }
      },
      "required": [
        "watchlistId"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "account",
    "title": "Plan and usage balances",
    "description": "The plan, Cloud Request balance and AI Processing balance for the calling token. Free. Check this before a large batch so you can tell the user what a job will cost instead of failing partway through it. Includes the monthly reset date and browser links to top-ups and plans; supporting clients show an interactive card.",
    "inputSchema": {
      "type": "object",
      "properties": {},
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    },
    "_meta": {
      "ui": {
        "resourceUri": "ui://vidwords/account-view.html"
      },
      "ui/resourceUri": "ui://vidwords/account-view.html",
      "openai/outputTemplate": "ui://vidwords/account-view.html",
      "openai/toolInvocation/invoking": "Checking VidWords balances…",
      "openai/toolInvocation/invoked": "VidWords balances checked"
    }
  },
  {
    "name": "analyze_video",
    "title": "Analyze a video’s frames and speech",
    "description": "Start a deep visual analysis of a YouTube video: chapters, key moments, on-screen text and evidence tied to exact timestamps. Reads the picture, not just the captions, so it can answer questions about a slide, chart or demo the transcript never mentions. A fresh analysis spends 1 Cloud Request plus AI Units per minute of video — Quick 2.8, Standard 4, Deep 30 — and a captionless video is analyzed from its picture and soundtrack at no extra charge (transcribeAudio adds a word-for-word transcript for 3 more per minute). Before a long video or a Deep run, call it with estimateOnly: true — free — and tell the user the price. Returns immediately with an analysisId; analysis takes minutes, so call get_analysis with waitSeconds rather than polling in a tight loop. Starting the same analysis again on this account (same video, mode and range) returns the existing analysisId free of charge; it may still be running, so poll it the same way.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "video": {
          "type": "string",
          "description": "YouTube video URL or 11-character video id"
        },
        "mode": {
          "default": "smart",
          "description": "Detail level. \"auto\" picks one from the video’s length and visual pace. \"deep\" costs 30 AI Units per minute and runs on any plan with enough of them.",
          "type": "string",
          "enum": [
            "quick",
            "smart",
            "deep",
            "auto"
          ]
        },
        "partial": {
          "default": false,
          "description": "If the video is longer than the plan allows, analyze only the first allowed minutes and charge for those instead of refusing.",
          "type": "boolean"
        },
        "estimateOnly": {
          "default": false,
          "description": "Return what this run WOULD cost — AI Units, Cloud Requests, whether audio transcription may be added, the balance, and the refusal a start would give — without starting it or charging anything.",
          "type": "boolean"
        },
        "transcribeAudio": {
          "default": false,
          "description": "If the video has no captions, transcribe its audio first so the analysis comes with a word-for-word, timestamped transcript. Adds 3 AI Units per minute of video, so only set it when the user agreed. Without it a captionless video is still analyzed, from its picture and soundtrack directly, at no extra charge.",
          "type": "boolean"
        }
      },
      "required": [
        "video"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": true
    },
    "execution": {
      "taskSupport": "forbidden"
    },
    "_meta": {
      "openai/toolInvocation/invoking": "Starting the video analysis…",
      "openai/toolInvocation/invoked": "Video analysis started"
    }
  },
  {
    "name": "list_analyses",
    "title": "List my AI Watch analyses",
    "description": "Saved AI Watch analysis history, newest first, with analysisId, video, mode and status. Free. Use this for previous analyses; list_library lists transcripts instead. Call get_analysis with a returned analysisId to display the full result and its chat UI. For the latest finished analysis, call get_analysis with no arguments.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "limit": {
          "default": 20,
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        },
        "before": {
          "description": "Return IDs below the last analysisId on the previous page.",
          "type": "integer",
          "exclusiveMinimum": 0,
          "maximum": 9007199254740991
        },
        "video": {
          "description": "Optional YouTube URL or video ID to filter history.",
          "type": "string"
        }
      },
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    }
  },
  {
    "name": "get_analysis",
    "title": "Read a finished video analysis",
    "description": "Display a saved AI Watch analysis and its interactive chat UI. Free. Omit analysisId to open this account’s latest finished analysis, including results created on the website or through another client. Use list_analyses to find older results. If the client cannot render the UI, show the analysis in the chat with its timestamp links. Pass waitSeconds (up to 25) to have the server hold the call until the analysis finishes or the wait runs out, instead of polling repeatedly. While status is \"queued\" or \"processing\" the analysis field is absent — call again. When \"ready\" it contains the summary, chapters, key points and timestamped evidence. Every chapter, evidence item and step carries `at` (\"12:34\"), a `youtubeUrl` that opens the video AT that second, and, when YouTube publishes frames for the video, a `frameUrl` still of that moment; a contact sheet of frames is attached as an image. Cite moments to the user as [12:34](youtubeUrl) links.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "analysisId": {
          "description": "ID from analyze_video or list_analyses. Omit for the latest finished analysis.",
          "type": "integer",
          "exclusiveMinimum": 0,
          "maximum": 9007199254740991
        },
        "waitSeconds": {
          "default": 0,
          "description": "Hold the call up to this many seconds (max 25) while the analysis is still running.",
          "type": "integer",
          "minimum": 0,
          "maximum": 25
        }
      },
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": true,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    },
    "_meta": {
      "ui": {
        "resourceUri": "ui://vidwords/watch-view.html"
      },
      "ui/resourceUri": "ui://vidwords/watch-view.html",
      "openai/outputTemplate": "ui://vidwords/watch-view.html",
      "openai/toolInvocation/invoking": "Opening the video analysis…",
      "openai/toolInvocation/invoked": "Video analysis opened"
    }
  },
  {
    "name": "ask_video",
    "title": "Ask a question about an analyzed video",
    "description": "Ask a question against a finished analysis and get an answer whose citations are verified against the stored evidence: a visual claim must match a real recorded frame and a spoken one a real transcript segment, or it is dropped. When nothing survives, the answer says the evidence is insufficient rather than guessing. Each citation carries `at`, a `youtubeUrl` that opens the video at that second and, when available, a `frameUrl` still; the cited frames are attached as images. Cite them to the user as [12:34](youtubeUrl) links. Costs 6 AI Units per question.",
    "inputSchema": {
      "type": "object",
      "properties": {
        "analysisId": {
          "type": "integer",
          "exclusiveMinimum": 0,
          "maximum": 9007199254740991,
          "description": "ID from analyze_video or list_analyses."
        },
        "question": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000
        }
      },
      "required": [
        "analysisId",
        "question"
      ],
      "$schema": "http://json-schema.org/draft-07/schema#"
    },
    "annotations": {
      "readOnlyHint": false,
      "destructiveHint": false,
      "openWorldHint": false
    },
    "execution": {
      "taskSupport": "forbidden"
    },
    "_meta": {
      "ui": {
        "resourceUri": "ui://vidwords/watch-view.html"
      },
      "ui/resourceUri": "ui://vidwords/watch-view.html",
      "openai/outputTemplate": "ui://vidwords/watch-view.html",
      "openai/toolInvocation/invoking": "Checking the video for an answer…",
      "openai/toolInvocation/invoked": "Answer checked against the video"
    }
  }
];

const PROMPTS = [
  {
    "name": "summarize_video",
    "title": "Summarize a YouTube video",
    "description": "A timestamped summary of one video, reading it the cheapest way available.",
    "arguments": [
      {
        "name": "video",
        "description": "YouTube URL or 11-character video id",
        "required": true
      }
    ]
  },
  {
    "name": "research_channel",
    "title": "What does a channel say about a topic?",
    "description": "Find what a YouTube channel has said about a topic, with cited moments.",
    "arguments": [
      {
        "name": "channel",
        "description": "Channel @handle, URL or UC… id",
        "required": true
      },
      {
        "name": "topic",
        "description": "What to look for",
        "required": true
      }
    ]
  },
  {
    "name": "find_in_my_library",
    "title": "Find something in my saved videos",
    "description": "Search everything already saved to the VidWords Library — free.",
    "arguments": [
      {
        "name": "topic",
        "description": "What to look for",
        "required": true
      }
    ]
  }
];

const RESOURCES = [
  {
    "name": "watch_view",
    "title": "Video analysis view",
    "uri": "ui://vidwords/watch-view.html",
    "description": "Interactive view of a Watch analysis or answer: chapters and moments with their frames.",
    "mimeType": "text/html;profile=mcp-app"
  },
  {
    "name": "account_view",
    "title": "VidWords usage",
    "uri": "ui://vidwords/account-view.html",
    "description": "Current balances, reset date and top-up options.",
    "mimeType": "text/html;profile=mcp-app"
  }
];

/**
 * The upstream is stateless, so there is no session to keep alive; we still
 * cache one connected client so a run of calls does not re-handshake each time,
 * and drop it on any failure so the next call reconnects cleanly.
 */
let upstream = null;

async function getUpstream() {
  if (upstream) return upstream;
  const transport = new StreamableHTTPClientTransport(new URL(UPSTREAM_URL), {
    requestInit: { headers: { Authorization: `Basic ${API_TOKEN}` } },
  });
  const client = new Client({ name: 'vidwords-mcp-proxy', version: '1.2.0' }, { capabilities: {} });
  await client.connect(transport);
  upstream = client;
  return client;
}

const server = new Server({ name: 'vidwords-youtube', version: '1.2.0' }, { capabilities: { tools: {}, prompts: {}, resources: {} } });

const MISSING_TOKEN =
  'VIDWORDS_API_TOKEN is not set. Create a free account at https://vidwords.com/register, ' +
  'verify your email, then create a key at https://vidwords.com/api-keys and pass it to this server as ' +
  'the VIDWORDS_API_TOKEN environment variable.';

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: RESOURCES }));
server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (!API_TOKEN) throw new Error(MISSING_TOKEN);
  try {
    const client = await getUpstream();
    return await client.readResource(request.params);
  } catch (err) {
    upstream = null;
    throw err;
  }
});

// Listed inline like the tools; the TEXT of a prompt is upstream's, so a get is
// forwarded — the prompts name live tools and prices, which only upstream knows.
server.setRequestHandler(ListPromptsRequestSchema, async () => ({ prompts: PROMPTS }));

server.setRequestHandler(GetPromptRequestSchema, async (request) => {
  if (!API_TOKEN) throw new Error(MISSING_TOKEN);
  try {
    const client = await getUpstream();
    return await client.getPrompt({ name: request.params.name, arguments: request.params.arguments ?? {} });
  } catch (err) {
    upstream = null; // force a fresh handshake next time
    throw err;
  }
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (!API_TOKEN) {
    return {
      isError: true,
      content: [{ type: 'text', text: MISSING_TOKEN }],
    };
  }
  try {
    const client = await getUpstream();
    return await client.callTool({
      name: request.params.name,
      arguments: request.params.arguments ?? {},
    });
  } catch (err) {
    upstream = null; // force a fresh handshake next time
    return {
      isError: true,
      content: [{ type: 'text', text: `VidWords upstream error: ${err?.message ?? String(err)}` }],
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
