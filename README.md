# aiserversoftware

The AI server's program: it asks the model on the same machine whether a
picture breaks a rule, it does the model's part of the work on keepers,
the photos that a member keeps for a long time, and it hands the layout
of a document and a document to the builder on the same machine, which
checks the one and builds a Word file from the other.

It is the second half of the masterpod's picture check. With the check
switched on, the masterpod does not store the bytes of a picture that
came for a public chat room or for a post on a site. It first has the
picture drawn again as a fresh JPEG on a small server of its own,
`redraw1` (the repository `redrawsoftware`). It then sends that JPEG to
this program, which runs on a second server, `ai1`, beside Ollama and
the model Gemma 4 26B. The program asks the model whether one of the
rules of `rules.txt` applies, and answers pass or stop. The masterpod
keeps the redrawn JPEG only on a pass.

Three more routes work on keepers. For one keeper's picture the model
writes a few tags and a short text, and SigLIP 2, a second model on this
machine, makes 1,152 numbers of the picture. For a search, SigLIP 2
makes the numbers of the search's words: a picture is close to the words
when its numbers are close to theirs. And the model reads what the rows
of some keepers hold and names the rows that fit the search. The rules
of `rules.txt` are not asked for a keeper.

Two more routes are for documents, which a member makes with an anoTool.
A document's layout is HTML and CSS that a model at OpenAI wrote from
the member's description. The masterpod has each layout checked before
it keeps it. At a download it sends the layout with the document's texts
and pictures, and gets the Word file back. A third program on this
machine does that work: the builder, in `documents/`. The program of
`src/` hands each request to it as it came and hands its answer back.
No model on this machine is asked.

Why a program of ours stands in front of the model. Ollama, which runs
the model, has no login and answers whatever it is asked. So Ollama
listens on 127.0.0.1 of `ai1` alone, and this small program is the only
way to it from another machine. It has four routes that ask the model,
each with one question of its own, two that hand a request to the
builder, and one that only says whether the model is there. The rules
and the instructions to the model are files of this
repository, never a part of a request. Each answer of the model is
forced into a form and then read strictly. A failure of Ollama or of the
model is answered as "unavailable", and a failure of this program as
"failed": never as a pass. On the server the program may talk to Ollama,
to SigLIP 2's program and to the builder on its own machine and to the
masterpod's three servers, and to nothing else. The verdict never passes
through
`redraw1`, and the two new servers never talk to each other.

What it does with a picture:

- It takes a JPEG and nothing else, as base64. It does not open the
  picture: it looks at the first two bytes, which every JPEG begins
  with, and hands the picture to Ollama as it came.
- It asks Ollama once for each picture: the exact tag of the model, no
  thinking, temperature 0, at most 60 tokens of answer, the rules as the
  system message, the words "Check this picture." with the picture, and
  the form that the answer must have.
- The form has two shapes: a pass that names the rule `none`, or a stop
  that names one of the rules. Ollama forces the model's answer into it.
- The answer is read as text, strictly. Only the text
  `{"verdict":"pass","rule":"none"}`, with any spaces and line breaks
  between its parts, is a pass. Only a stop that names one of the rules
  is a stop. Anything else is answered `503 model unavailable`: a pass
  that names a rule, a stop that names none, a third field, a name
  written twice, words, a cut answer, no answer in twelve seconds, an
  error of Ollama.
- One picture is judged at a time, as Ollama is set. Six more requests
  may wait: pictures to check, keepers and readings wait in one line. A
  further one is told `busy` at once.
- A caller that goes away takes its picture with it: the request to
  Ollama is ended.
- Every ten seconds the program looks after the model: it asks Ollama
  whether the model can see pictures, has it loaded and kept loaded, and
  asks where it is. While a look has failed, every picture is answered
  `503 model unavailable` and none is sent to Ollama. So a model that
  cannot see pictures is never asked, and a model that Ollama has
  dropped is asked for again within ten seconds; the load itself took 15
  seconds on the server's first day.
- It keeps no picture and knows nothing of who sent one. Its log holds
  at most one line a picture: the verdict, the rule and the
  milliseconds, or why no verdict came.

What it does with a keeper:

- `POST /describe-keeper` takes one JPEG, as base64, as a picture to
  check is taken, of at most 4,194,304 bytes. At the same moment it asks
  Ollama and SigLIP 2's program. Ollama gets the keeper's instructions,
  the words "Describe this photo." with the picture, at most 220 tokens
  of answer, and the form of the answer: tags and a text. SigLIP 2's
  program gets the picture's bytes; it takes a JPEG of at most 720
  pixels a side.
- The model's answer is taken only in its form: 1 to 12 tags of at most
  60 characters each, and a text of 1 to 1,000 characters, none of them
  of spaces alone. The words are handed on as the model wrote them.
  Anything else is answered `503 model unavailable`, a cut answer among
  it.
- `POST /number-search-words` asks SigLIP 2's program alone, for a text
  of 1 to 1,000 characters. The model is not asked.
- `POST /read-keepers` takes what is looked for, the member's tags that
  the search names, and 1 to 35 rows, each with the member's own tags,
  the model's tags and the model's text. A request past a bound is
  refused; the bounds are in the table of the answers. The model gets
  the instructions for a reading, then what is looked for, the named
  tags, and one numbered line a row, with at most 200 tokens of answer.
  The instructions say that a member's own tags are facts about the
  photo.
- It answers the places of the rows that fit, counted from 1, in the
  model's order. A place that the model names twice counts once, and a
  number that is no place of a row is left out.
- Both requests to Ollama carry `"truncate": false` and
  `"shift": false`, so that Ollama shortens nothing. By Ollama's source
  at version 0.40.19, a request that does not fit into the model's 4,096
  tokens is then refused by Ollama, and the program answers
  `503 model unavailable`. No answer comes from a request of which the
  model saw only a part.
- A keeper and a reading wait for the model in the line of the pictures
  that are checked. A keeper counts in that line until Ollama has
  answered, whatever SigLIP 2's program does. A search's words do not
  wait there: SigLIP 2's program has a row of its own, in which seven
  searches' words may be at one time.
- It keeps no picture and no row. Its log holds at most one line a
  request: the milliseconds and the counts, or why no answer came, and
  no word of a picture, of the model's words, of a search or of a row.
  Of an error of Ollama's it holds the status alone, and whether Ollama
  said that the request does not fit.

What it does with a layout and with a document:

- `POST /check-layout` takes a body of at most 131,072 bytes and
  `POST /build-document` one of at most 33,554,432. The program does not
  read what a body says: it hands it to the builder as the bytes that
  came.
- The builder's answer comes back as it is, with its status: yes or the
  problems of a layout, the Word file of a document, or the builder's
  own refusal. An answer that is longer than a right answer can be is
  not handed back: 65,536 bytes for a layout, and for a document the
  longest request and two megabytes more.
- The two routes wait for the builder in a line of their own. Five
  requests may be at the builder, one in work and four that wait, and a
  sixth is told `busy` without a wait, once its body is read. They do
  not wait for the model, and they are handed on whether the model is
  loaded or not.
- A body and an answer are in the program's memory whole, and a body is
  read before the line is looked at. In the build, on a Mac, one
  document of the longest body took the program from 61 megabytes to
  about 290, five at the same moment to about 890, and ten at the same
  moment, of which five were told `busy`, to about 1,200. Its unit on
  `ai1` gives it eight gigabytes.
- A layout gets five seconds and a document fifteen, the wait included.
  After that, and when the builder is not there at all, the answer is
  `503 documents unavailable`.
- A caller that goes away takes its request with it: the request to the
  builder is ended, and the builder ends the build.
- Every ten seconds the program looks whether the builder answers. The
  look is for `GET /health` and for the log: a request is sent to the
  builder whatever the last look found.
- It keeps no layout and no document. Its log holds one line a request:
  the builder's status, the bytes that went there and came back, and
  the milliseconds, or why no answer came, and no word of a layout or
  of a document.

What it does not do. It judges with a model, and a model is wrong at
times. Nothing here measures how often: by the plan the picture check is
tried by hand. In the plan's trial a small model once stopped a harmless
picture, by a harmless rule made up for the trial. The rule `monarchy`
is the weakest of the four. The program is no check for known pictures
of child abuse: every sexual picture is stopped by the one rule,
whatever the age of the people in it. The whole list is in
`docs/schemas.md`, an old paper, under "What it does not do". What the
model writes about a keeper is not checked by anything, and neither is
its reading: a search can leave out a keeper that fits.

The program of `src/` is written with Node's own `http` and `fetch` and
has no package at all. SigLIP 2's program, in `siglip/`, has three
packages and a lock file. The builder, in `documents/`, has two packages
and a lock file.

## What is in it

| File | What it is |
| --- | --- |
| `rules.txt` | the rules, one a line |
| `src/server.js` | the HTTP server, the wait for the model, the calls to Ollama, to SigLIP 2's program and to the builder |
| `src/judge.js` | the question to the model about a picture to check, and the reading of its answer |
| `src/keepers.js` | the two questions to the model about keepers, and the reading of its answers |
| `src/settings.js` | the settings and the reading of `rules.txt` |
| `siglip/server.js` | SigLIP 2's program: the numbers of a picture or of a few words |
| `siglip/package.json`, `siglip/package-lock.json` | its three packages, each with its version and check number |
| `documents/server.js` | the builder: its HTTP server, the check of a layout at once, and one build at a time |
| `documents/check.js` | the check of a layout: what a layout may hold |
| `documents/fill.js` | puts a document's content into its layout |
| `documents/build.js` | builds the Word file of one document, with the package `docx` |
| `documents/worker.js` | the thread of one build |
| `documents/package.json`, `documents/package-lock.json` | its two packages and the five that they bring, each with its version and check number |
| `network/aiserver.env` | the settings on `ai1`, committed, nothing secret |
| `deploy/aiserver.service` | the unit of the program of `src/` |
| `deploy/siglip.service` | the unit of SigLIP 2's program |
| `deploy/documents.service` | the unit of the builder |
| `deploy/ollama-override.conf` | Ollama's four settings |
| `scripts/install-siglip.sh` | brings SigLIP 2's packages and the model's four files, each held against its SHA-256 |
| `scripts/install-documents.sh` | brings the builder's packages, as its lock file names them |
| `scripts/install-system-files.sh` | puts Ollama's settings and the three units in place and restarts |
| `scripts/private-network.sh` | this machine's side of the private network; the same file as in `redrawsoftware` |
| `scripts/add-peer-on-a-database-server.sh` | prod1, prod2 and prod3's side of it; the same file as in `redrawsoftware` |
| `docs/schemas.md` | an old paper, frozen: see the last part |

## The routes

| Route | Who may call it | What it does |
| --- | --- | --- |
| `POST /check-picture` | whoever reaches the port: on `ai1` the masterpod's three servers alone | Asks the model whether a rule applies to one JPEG, and answers pass, or stop with the rule's name. |
| `POST /describe-keeper` | the same | Has the model write tags and a text about one keeper's JPEG, and SigLIP 2 make the numbers of it. |
| `POST /number-search-words` | the same | Has SigLIP 2 make the numbers of a search's words. The model is not asked. |
| `POST /read-keepers` | the same | Has the model read the rows of up to 35 keepers and name the rows that fit a search's words. |
| `POST /check-layout` | the same | Hands a document's layout and the tool's names to the builder, and hands back yes or the layout's problems as sentences. No model is asked. |
| `POST /build-document` | the same | Hands a document to the builder, which builds its Word file, and hands the file back as base64. No model is asked. |
| `GET /health` | the same | Says whether the model is loaded and can see pictures, whether all of it is in the card's memory, whether SigLIP 2 answers, and whether the builder answers. |

The bodies and the answers:

```text
POST /check-picture   body { "contentType": "image/jpeg", "image": "<the JPEG, base64>" }

200 { "verdict": "pass" }
200 { "verdict": "stop", "rule": "<the name of one of the rules>" }
503 { "error": "busy" }
503 { "error": "model unavailable" }
400 { "error": "bad request" }
413 { "error": "too large" }
404 { "error": "not found" }

GET /health           200 { "status": "ok", "model": "<the model's tag>", "onCard": <true or false>, "siglip": <true or false>, "documents": <true or false> }
                      503 { "error": "model unavailable" }
```

| Answer | When |
| --- | --- |
| `200 pass` | the model's answer was exactly a pass |
| `200 stop` | the model's answer was a stop that names one of the rules of `rules.txt`; `rule` is that name |
| `503 busy` | as many requests are at the model as may be: one in work and `WAITING` that wait; keepers and readings count with the pictures |
| `503 model unavailable` | the last look after the model failed; or Ollama gave no answer within `CHECK_MS`, an error, or an answer that is not exactly one of the two forms |
| `400 bad request` | the body is no JSON object, `contentType` is not `image/jpeg`, or `image` is not base64 in whole groups of four characters, no longer than the base64 of `MAX_IMAGE_BYTES` bytes, of bytes that begin as a JPEG does |
| `413 too large` | the body is longer than the largest picture's base64 and 1,024 bytes of JSON around it. Answered without reading the rest; the connection is then closed |
| `404 not found` | any other method or path |

A pass is only ever the model's own pass. Whatever else goes wrong
inside a request is answered `500 { "error": "failed" }`. In the build
two callers got there, both with a body that never came whole: one that
cut its own connection, and a slow one that Node cut off. Neither reads
the `500`.

`GET /health` says whether the last look found the model loaded and able
to see pictures. `onCard` is true when Ollama reports the whole model in
the card's memory. With `"onCard": false` pictures are still judged. It
means that Ollama reports a part of the model outside the card's memory,
where judging is slow, or that Ollama did not say where the model is
(see "Ollama"). `siglip` is true when SigLIP 2's program answered the
last look, which is taken every ten seconds. With `"siglip": false`
pictures are still checked, and a keeper or a search's words are still
sent to SigLIP 2's program: the look decides nothing. `documents` is
true when the builder answered the last look, which is taken every ten
seconds too. With `"documents": false` a layout and a document are still
sent to the builder. While the model is not loaded, `GET /health` is
answered `503` and says nothing of the two.

The three routes for keepers:

```text
POST /describe-keeper       body { "contentType": "image/jpeg", "image": "<the JPEG, base64>" }
                            200 { "tags": ["<a tag>", ...], "text": "<a text>", "numbers": "<base64>" }

POST /number-search-words   body { "words": "<what is looked for>" }
                            200 { "numbers": "<base64>" }

POST /read-keepers          body { "words": "<what is looked for>", "tags": ["<a tag the search names>", ...],
                                   "rows": [ { "memberTags": ["<a tag>", ...], "tags": ["<a tag>", ...], "text": "<a text>" }, ... ] }
                            200 { "fit": [<the place of a row, from 1>, ...] }

503 { "error": "busy" }    503 { "error": "model unavailable" }    503 { "error": "numbers unavailable" }
400 { "error": "bad request" }    413 { "error": "too large" }
```

`numbers` is the base64 of 4,608 bytes: 1,152 numbers of 32 bits each,
the low byte first, brought to the length one. Two rows of numbers are
close when the sum of their 1,152 products is large.

| Answer | When |
| --- | --- |
| `200` with `tags`, `text`, `numbers` | the model's answer had its form, and SigLIP 2's program gave the numbers |
| `200` with `numbers` | SigLIP 2's program gave the numbers of the words |
| `200` with `fit` | the model's answer was a list of whole numbers; `fit` is empty when the model names no row |
| `503 busy` | a keeper or a reading: the model's line is full. A search's words: seven searches' words are at SigLIP 2's program |
| `503 model unavailable` | as for a picture to check; or the model's answer was cut or not in its form; or Ollama refused a request that does not fit into its tokens |
| `503 numbers unavailable` | SigLIP 2's program gave no answer in time, an error, or no 1,152 numbers |
| `400 bad request`, a keeper | the body is not as a picture to check must be; the picture is longer than 4,194,304 bytes, has more than 720 pixels a side, or cannot be read as a JPEG |
| `503 model unavailable`, a keeper | also for a picture that cannot be read, when Ollama's own error for it comes before SigLIP 2's program has refused it |
| `400 bad request`, words | `words` is no text of 1 to 1,000 characters, or holds only spaces |
| `400 bad request`, a reading | `words` as above; more than 20 `tags` or one of more than 40 characters; no row or more than 35; or a row past its bound |
| `413 too large` | a keeper: a body longer than the base64 of 4,194,304 bytes and 1,024 bytes around it; words or a reading: a body of more than 1,048,576 bytes |

A row's bound: `memberTags` is a list of at most 10 texts of 1 to 40
characters, `tags` a list of 1 to 12 texts of 1 to 60 characters, and
`text` a text of 1 to 1,000 characters. They are the bounds of what a
member can tag and of what the model's answer about a keeper can hold.
A row's tags and text are held against their length alone.
35 rows with every field at its bound are inside these bounds and far
too long for the model: such a request is answered `503 model
unavailable`. The caller keeps a reading short enough.

How long each may take is in the settings: `KEEPER_MS`, `WORDS_MS` and
`READ_MS`.

The two routes for documents. The bodies and the answers are the
builder's own: this program hands them through.

```text
POST /check-layout     body { "html": "<the layout's HTML>", "css": "<the layout's CSS>",
                              "boxes": ["<the name of a box>", ...], "lists": ["<the name of a list>", ...],
                              "fields": [ { "name": "<a field's name>", "kind": "<its kind>" }, ... ],
                              "pictures": ["<the name of a picture of the tool's own>", ...] }
                       200 { "ok": true, "problems": [] }
                       200 { "ok": false, "problems": ["<a sentence>", ...] }

POST /build-document   body { "html": "<the layout's HTML>", "css": "<the layout's CSS>",
                              "boxes": { "<the name of a box>": "<its text>", ... },
                              "list": "<the name of the document's list>",
                              "entries": [ { "values": { "<a field's name>": "<its value>", ... }, "day": "<the day>",
                                             "photo": "<a JPEG, base64>" }, ... ],
                              "sums": { "<a number field's name>": "<its sum>", ... },
                              "count": "<how many entries>",
                              "pictures": { "<the name of a picture>": "<a JPEG, base64>", ... } }
                       200 { "docx": "<the Word file, base64>" }

400 { "error": "bad request" }    400 { "error": "layout refused" }    413 { "error": "too large" }
503 { "error": "busy" }    503 { "error": "build ended" }    503 { "error": "documents unavailable" }
```

| Answer | Whose | When |
| --- | --- | --- |
| `200` with `ok` and `problems` | the builder's | the layout was checked. `ok` is true and `problems` is empty when the layout is taken. Otherwise each sentence says one thing that is wrong, and where; there are twenty-one sentences at the most |
| `200` with `docx` | the builder's | the Word file was built |
| `400 bad request` | the builder's | the body is no JSON object in the form above. A layout: `html` or `css` is no text, or one of the four lists of names is not there or holds something else than it should. A document: a text is no text; `list` is neither a text nor `null`; more than 100 entries; a `photo` or a picture that is no base64 of a JPEG |
| `400 layout refused` | the builder's | a document's layout does not pass the check. The builder checks every layout again before it builds |
| `503 build ended` | the builder's | the build worked for more than ten seconds, or took more than 384 megabytes for what it made, and the builder ended it |
| `500 failed` | the builder's | something else went wrong inside a build |
| `413 too large` | this program's | a body of more than 131,072 bytes for a layout, or of more than 33,554,432 for a document. Answered without reading the rest; the connection is then closed |
| `503 busy` | this program's | five requests are at the builder: one in work and `DOCUMENTS_WAITING` that wait |
| `503 documents unavailable` | this program's | the builder gave no answer within `CHECK_LAYOUT_MS` or `BUILD_MS`, no answer at all, or an answer that is longer than a right one can be |

In a document every value is a text as the document shows it: a number
with its commas, a day as the wallet writes a date, a sum, the count.
The builder writes no number and no day in a form of its own. `list` is
`null` for a document that has no list, and `photo` is `null`, or not
there, for an entry without a photo. What a layout may hold, and how the
builder fills one, is told under "The builder".

The program has no login and no TLS. On the server it listens on the
private network's address alone, and the machine's firewall lets the
port in from the masterpod's three servers only. The masterpod waits
fifteen seconds for an answer.

## The settings

Each is read once at the start, from the environment. Every one but
`OLLAMA_MODEL` has a default, so this machine needs that one alone. A
wrong value stops the start with a line that names the variable; a
`RULES_FILE` that names no file, with a line that names the path. On
`ai1` they come from the committed file `network/aiserver.env`, which
the unit hands to node with `--env-file`. Nothing in it is secret.

| Variable | Default | On `ai1` | What it is |
| --- | --- | --- | --- |
| `LISTEN_HOST` | `127.0.0.1` | `10.11.0.51` | the one IPv4 address the program listens on; never `0.0.0.0`, which is every address of the machine |
| `PORT` | `8443` | `8443` | the port, 1 to 65535 |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | `http://127.0.0.1:11434` | Ollama on the same machine: plain HTTP, 127.0.0.1 and a port, nothing else. No other address is taken |
| `OLLAMA_MODEL` | none | `gemma4:26b-a4b-it-qat` | the exact tag of the model. It has no default: a wrong model must never be asked by accident |
| `MAX_IMAGE_BYTES` | `10485760` | `10485760` | the largest picture it takes, in bytes, 1 to 104857600 |
| `WAITING` | `6` | `6` | how many requests may wait for the model while it works on one: pictures to check, keepers and readings together, 1 to 500 |
| `CHECK_MS` | `12000` | `12000` | how long the model gets for one picture to check, its wait included, in milliseconds, 500 to 600000 |
| `RULES_FILE` | the `rules.txt` of this repository | not set | the rules file |
| `SIGLIP_URL` | `http://127.0.0.1:8444` | not set | SigLIP 2's program on the same machine: plain HTTP, 127.0.0.1 and a port, nothing else |
| `KEEPER_MS` | `8000` | not set | how long the model's text and SigLIP 2's numbers for one keeper get, the wait for the model included, in milliseconds, 500 to 600000 |
| `WORDS_MS` | `3000` | not set | how long SigLIP 2's program gets for the numbers of a search's words, in milliseconds, 100 to 600000 |
| `READ_MS` | `8000` | not set | how long the model gets for one reading of keepers' rows, its wait included, in milliseconds, 500 to 600000 |
| `DOCUMENTS_URL` | `http://127.0.0.1:8445` | not set | the builder on the same machine: plain HTTP, 127.0.0.1 and a port, nothing else |
| `DOCUMENTS_WAITING` | `4` | not set | how many requests may wait for the builder while it works on one: layouts and documents together, 1 to 500 |
| `CHECK_LAYOUT_MS` | `5000` | not set | how long the builder gets for the check of one layout, the wait included, in milliseconds, 100 to 600000 |
| `BUILD_MS` | `15000` | not set | how long the builder gets for one document, the wait included, in milliseconds, 500 to 600000 |

A whole number is written in digits alone: no sign, no space, no zero in
front.

`WAITING` and `CHECK_MS` are set together: a picture that waits behind
`WAITING` others must still be answered inside `CHECK_MS`. The program
does not hold the two against each other. On the server's first day a
picture took 0.6 seconds, so the last of seven is answered after about
four seconds, well inside the twelve.

The line is one for all the work of the model. A keeper took 1.3
seconds of the model on the server, and a reading as long. So a keeper
that waits behind six others is not answered inside the eight seconds
of `KEEPER_MS`: it is answered `503 model unavailable` when its time is
over, not `busy`. `WAITING` also bounds how many searches' words may be
at SigLIP 2's program at one time.

The builder has a line of its own, which `DOCUMENTS_WAITING` bounds.
The builder ends a build of its own after ten seconds, whatever
`BUILD_MS` says. So with the plain settings a document that waits
behind one build of ten seconds is answered `503 documents unavailable`
when its fifteen seconds are over. In the build, on a Mac, a document
with 100 photos of 24 megabytes together was built in about a second.

## The rules

The rules of the picture check are the file `rules.txt`: one rule a
line, its name, a colon, a space, its sentence. A line whose first
character is `#` is a note. An empty line counts for nothing.

There are four: `sexual`, `violence`, `hate` and `monarchy`. Their
sentences say what counts and what does not, and `rules.txt` is where
they stand. The model is told, in this order: "You check one picture for
a chat app. Decide whether one of these rules applies.", then each rule
as its line stands, then "If a rule applies, answer with the verdict
stop and the name of the first rule that applies. If none applies,
answer with the verdict pass and the rule none." So the order of the
lines counts: of two rules that apply, the model is asked for the first.

How a rule is changed or added:

1. Change its line in `rules.txt`, or add one more line. A name is 2 to
   20 small letters, `a` to `z`. The name `none` is not taken, and no
   name twice. All names and sentences together may have 6,000
   characters; the four have 1,011.
2. To see that the program can read the file, before the commit: start
   the program anew on this machine, as "Running it on this machine"
   says. It needs no Ollama for this. A file that is right gives the
   line of the start, which names the rules in their order. A file that
   is wrong ends the start with a line that says what is wrong.
3. Commit, and bring the commit to GitHub's `main`.
4. On `ai1`, the line of "After a pull": a pull, and the three install
   scripts, the last of which restarts the three programs. Our program
   reads the rules at its start. Right: `active` three times, and a line
   of the start that names the rules as the file now has them. Ollama is
   not restarted, and the model stays loaded.

If the file on the server cannot be read, the program ends at its start
and the unit starts it again every five seconds. The install script then
prints `activating` or `failed` in the place of the third `active`, and
the unit's journal (`journalctl -u aiserver`) holds the line that says
what is wrong. Until the file is right, no picture can be checked. The script's
part of this ran on a made-up machine, with a stand-in for systemd that
says `activating`; what the unit does is read from the unit, not tried.

The masterpod is not touched by a change of the rules. The four names
are the words that the masterpod and the wallet know. The masterpod
hands the name of the rule that stopped a picture on to the phone
(`422 picture stopped: <name>`), and it takes any name of 2 to 20 small
letters. The wallet has a sentence of its own for `sexual`, for
`violence` and for `hate`. For `monarchy`, and for any name it does not
know, it shows its general sentence (for a room's picture: "The picture
check stopped this picture. Please pick another picture."), so that the
wallet accuses nobody of an insult to the monarchy. So a new
rule works at once, with the general sentence. A sentence of its own for
it is a change of the wallet. A rule that gets another name loses the
wallet's own sentence the same way.

This repository is public, so the rules' sentences are public too.

## Ollama

Ollama runs the model. It is not installed by this repository: the
server's first day put it on `ai1`.

| What | On `ai1` |
| --- | --- |
| Ollama's version | 0.40.19, the one the program was tried with. By the plan it stays at that version |
| How it got there | by Ollama's own install script of that version, on the first day |
| Where it listens | 127.0.0.1, port 11434, its own default. Only programs on `ai1` reach it |
| The model's tag | `gemma4:26b-a4b-it-qat` |
| The model's id, as `ollama list` prints it | `2dd70431afed` |
| The model's size | 16 GB, as `ollama list` prints it. With the model loaded, 15,831 MiB of the card's 20,475 MiB are used |
| The card | an NVIDIA RTX 4000 SFF Ada, with the NVIDIA server driver 580 from Ubuntu's own packages |

The tag is the exact one. The plain name `gemma4:26b` is another,
heavier file on a Linux server.

Ollama's four settings are the file `deploy/ollama-override.conf`, which
the install script puts in place as
`/etc/systemd/system/ollama.service.d/override.conf`:

| Setting | What it does |
| --- | --- |
| `OLLAMA_NO_CLOUD=1` | nothing of a request leaves the machine |
| `OLLAMA_CONTEXT_LENGTH=4096` | 4,096 tokens of context: the rules are about 330 and a picture under 500; a reading of 35 rows took up to 3,700 on the server |
| `OLLAMA_NUM_PARALLEL=1` | one request at a time |
| `OLLAMA_MAX_LOADED_MODELS=1` | one model in the card's memory |

What the program asks of Ollama, and nothing else:

| Call | When | What for |
| --- | --- | --- |
| `POST /api/show` | every ten seconds | Ollama must say that the model can see pictures |
| `POST /api/generate`, with no words and `keep_alive: -1` | every ten seconds | loads the model, or keeps it loaded |
| `GET /api/ps` | every ten seconds | where the model is: all of it in the card's memory, or not |
| `POST /api/chat` | for each picture to check, each keeper and each reading | the question |

On the first day, on the server itself: a picture was judged in 0.57 to
0.59 seconds once the model was loaded. After a restart of the server a
load took 15 seconds, and the first picture after it 0.8 seconds. The
very first load on the server took 48 seconds and the very first picture
42 seconds more; neither came back after the restart, and why the first
use was slow is not known.

What a restart of `ai1` does. Ollama and the three programs start by
themselves. Our program has Ollama load the model again, and SigLIP 2's
program loads its own. Until the model is loaded, a picture is refused
as unavailable. Should `GET /health` ever say `"onCard":false` after a
restart, Ollama started before the card's
driver was ready. On the one restart of the first day that did not
happen. The cure is then `systemctl restart ollama` on `ai1` (not
tried).

What Ubuntu's own updates can do on `ai1`. When Ubuntu updates the
driver's packages by itself, programs that start afterwards find no card
until the server is restarted. The model that is already loaded goes on
working. `GET /health` says whether the model is on the card, and the
cure is a restart of the server. After an update of the driver or of
Ollama the first picture may be slow once, as the very first picture on
the server was: it is then refused as unavailable, and the next ones are
judged.

## SigLIP 2

SigLIP 2 is the model `siglip2-so400m-patch14-384`. It makes 1,152
numbers of a picture or of a text, in such a way that a picture is close
to the words that say what it shows. A second small program runs it,
`siglip/server.js`, on the processor: the graphics card is the other
model's. Our program of `src/` is its only caller.

```text
POST /picture   body: the bytes of one JPEG, at most 720 pixels a side and 4,194,304 bytes
POST /words     body { "words": "<a text of 1 to 1,000 characters>" }
                200 { "numbers": "<base64 of 4,608 bytes>" }
                400 { "error": "bad picture" }    400 { "error": "bad request" }    413 { "error": "too large" }
GET /health     200 { "status": "ok" }
```

- It listens on 127.0.0.1 alone, by default on port 8444. No other
  address can be set.
- It loads the model at its start and listens when the model is loaded:
  2.9 seconds on the server. With the model loaded it takes about 4.5
  gigabytes of memory.
- A picture is read by the one decoder for a JPEG; every other decoder
  of the library is blocked. A damaged file, a file that is no JPEG and
  a picture of more than 720 pixels a side are answered
  `400 bad picture`. The picture is scaled to 384 by 384 pixels with no
  regard to its shape.
- A text is made lower case, cut into tokens, and the model reads its
  first 64 tokens. The library that cuts a text keeps what it has cut,
  to be faster the next time; the program throws that away after each
  text.
- It works on one thing at a time. The library runs the model on the
  program's own thread, so while it works on a picture, about a second
  on the server, it answers nothing, not even `GET /health`. A text is
  taken before a picture that waits, so a search's words wait for one
  picture at the most.
- It keeps no picture and no words, and no word of either goes into its
  log: a line at its start, and a line when a request failed inside it.

It reads two settings. `SIGLIP_URL` is the one of the table above: the
program takes its port from it. `SIGLIP_MODEL_DIR` is the folder with
the model's files, by default `/opt/aiserver/siglip-model`. On `ai1` its
unit gives it neither, so it listens on port 8444, and
`scripts/install-system-files.sh` asks that port by its number. A line
`SIGLIP_URL` in `network/aiserver.env` would move our program alone.

The model's files are no part of this repository. They are four files
of the repository `onnx-community/siglip2-so400m-patch14-384-ONNX` at
Hugging Face, the model in the form that the program's library runs, at
one fixed revision, 4.5 GB together:

| File | Bytes |
| --- | --- |
| `tokenizer.json` | 34,363,039 |
| `onnx/vision_model.onnx` | 1,713,485,119 |
| `onnx/text_model.onnx` | 599,026 |
| `onnx/text_model.onnx_data` | 2,831,131,584 |

`scripts/install-siglip.sh` fetches them and holds each against its
SHA-256. The revision and the four check numbers stand in that script.
A file takes its place only when all four are there with their right
check numbers.

The three packages are `onnxruntime-node` 1.31.1, which runs the model,
`sharp` 0.35.6, which reads the picture, and `@huggingface/tokenizers`
0.2.0, which cuts a text into tokens. `siglip/package-lock.json` names
each of them, and every package they bring, with its version and check
number. They are installed with `npm ci --ignore-scripts`: exactly what
the lock file names, and no install script of a package is run.

## The builder

The builder is the program of `documents/`. It checks the layout of a
document, and it builds a document's Word file from its layout and its
content. Our program of `src/` is its only caller.

```text
POST /check-layout     the body and the answers as under "The routes"
POST /build-document   the same
GET /health            200 { "status": "ok" }
```

- It listens on 127.0.0.1 alone, by default on port 8445. No other
  address can be set.
- A check runs at once, in the program's own thread. It stops reading
  a layout once its tree holds more elements than a document may. In
  the build it took a few milliseconds, and under a tenth of a second
  for layouts that were written to make it slow.
- It builds one document at a time, each in a thread of its own, and
  the others wait. A build that works for more than ten seconds, or
  that takes more than 384 megabytes for what it makes, is ended, and
  its caller is told `503 build ended`. The program answers
  `GET /health` and a check while a build runs. In the build, on a Mac,
  the largest layouts that the check takes were built in about a second
  and needed up to 200 megabytes.
- A caller that goes away is not built for: its build does not start,
  or is ended.
- Before every build it holds the layout against the check again, so it
  does not rest on its caller's word. A layout that fails is answered
  `400 layout refused`.
- It keeps no layout, no text and no picture: each is in its memory for
  the length of one request. Its log holds one line a request, with
  numbers alone. For a check: yes or how many problems, the bytes of
  the HTML and of the CSS, and the milliseconds. For a build: how many
  entries and pictures, the bytes of the Word file, and the
  milliseconds, or why nothing was built.

What a layout may hold. A layout is HTML and CSS, with no script, no
link and no address of any kind. The check refuses a layout, with one
sentence for each thing that is wrong, when:

- it holds another element than `div`, `section`, `header`, `footer`,
  `main`, `h1` to `h4`, `p`, `span`, `strong`, `em`, `small`, `b`, `i`,
  `u`, `br`, `hr`, `ul`, `ol`, `li`, `table`, `colgroup`, `col`,
  `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`, `template` and `img`;
- an element carries another attribute than `class`, `id`, `colspan`,
  `rowspan`, `scope`, `alt`, `lang`, `dir` and the fourteen of the
  parts below; or a `colspan` or a `rowspan` is no whole number from 1
  to 20;
- it holds a comment, a doctype, or a character that the XML of a Word
  file cannot hold, in its text, in the value of an attribute or in its
  CSS: a control character other than a tab and the two line ends, one
  half of a pair that stands alone, or one of the two characters with
  the numbers 65534 and 65535;
- an `img` carries neither `data-photo` nor `data-picture`, or both; or
  one of the two stands on another element than an `img`;
- its CSS holds `url(`, `@import`, `@font-face`, a backslash or `<`; or
  a number with more than four digits before its point, or with an
  exponent; or the characters `@page` otherwise than once, as a rule of
  its own that holds `size` and `margin` alone;
- a part names something that is none of the tool's: a box, a list, a
  field or a picture; or `data-sum` names a field that is no number, or
  stands without `data-of`;
- a part is written wrongly: a list without exactly one `template`
  right inside it; `data-across` elsewhere than on a `table` that is a
  list, out of 1 to 4, or with something else than cells right inside
  its template; `data-field`, `data-day` or `data-photo` outside a
  template; more than one top or more than one bottom of the page, one
  of them inside another element, or a list inside one; a page's number
  outside them;
- it is too large: more than 20,000 bytes of HTML or of CSS, or more
  than 20,000 elements once it is filled with 100 entries, counted as
  the elements outside every template and 100 times the elements
  inside one. The elements are counted as a reader of HTML makes them:
  it opens an element such as `b` that is not closed again in every
  paragraph that follows, so a short text can be very many elements.

Every tag that stands in the HTML is held against the two lists, also
one that a reader of HTML drops when it builds its tree, such as a
`<body>` tag with a handler. The rule on the tool's names is left out
before a build: a document comes without a list of the tool's names,
and a part that names nothing of the document is filled with nothing.

How a layout is filled. The wallet fills the same layout for the screen
by the same rules. Every value goes in as text, never as HTML.

| Part | What is put there |
| --- | --- |
| `data-box="NAME"` | the text of the document's box NAME. In a `div`: one `<p>` for each paragraph, where an empty line, or a line of spaces alone, ends a paragraph, the spaces at a paragraph's two ends are cut, and a line break inside one is a `<br>`. In any other element: the text, with a `<br>` for each line break |
| `data-list="NAME"` with one `template` right inside it | what stands in the template, once for each entry of the document, in the document's order, behind what else the element holds. The `template` itself is taken out |
| `data-across="N"` on such a list that is a `table` | the entries' cells in rows of N: a new `tr` after every Nth entry, and the last row filled up with empty `td` cells |
| `data-field="FIELD"`, in a template | the entry's value, with a `<br>` for each line break |
| `data-day`, in a template | the entry's day |
| `<img data-photo>`, in a template | the entry's photo. The `img` is taken out for an entry without one |
| `data-sum="FIELD" data-of="NAME"` | the sum of the field over the document's entries |
| `data-count="NAME"` | how many entries the document has |
| `<img data-picture="NAME">` | the tool's picture of that name, inside a template too. The `img` is taken out when the tool has none |
| `data-page-top`, `data-page-bottom` | the element is taken out of the document's body and becomes the top, or the bottom, of every page of the Word file |
| `data-page-number`, `data-page-count`, inside either | Word's own page number, and Word's own number of pages |

A part that names something the document does not have gets nothing. A
box, a field or a sum of another name is left empty, and what the
layout wrote in that place is taken away. A list of another name than
the document's gets no entry, no sum and no count. `data-box`,
`data-sum` and `data-count` are filled outside every template, and
`data-field`, `data-day` and `data-photo` inside a list's template. A
`template` that is no list's own is taken out, and so is one inside an
entry: a screen shows nothing of a template.

The page is A4, upright, with 2 cm on every side, unless the CSS holds
a rule such as `@page { size: A4 landscape; margin: 1.5cm; }`. The size
is `A4`, `A4 portrait` or `A4 landscape`, and the margin is one length
in cm, from 1 to 5. Letters are 12 points unless the CSS says otherwise.
In front of a layout's CSS the builder puts a browser's own rules for
headings and paragraphs, because the package does not copy a browser's
own margins: `BASE_CSS` in `documents/build.js`. The Word file's own
heading styles have no colour of their own. No picture is wider than
the text on the page. A picture is a JPEG, and nothing else is taken.
The Word file's own title is the text of the box `title`, without the
characters that the file's XML cannot hold.

It reads one setting, `DOCUMENTS_URL` of the table above: the program
takes its port from it. On `ai1` its unit gives it none, so it listens
on port 8445, and `scripts/install-system-files.sh` asks that port by
its number. A line `DOCUMENTS_URL` in `network/aiserver.env` would move
our program alone.

The two packages are `docx` 9.16.2, whose part `docx/html` turns HTML
and CSS into the content of a Word file, and `parse5` 8.1.1, the reader
of HTML that the check and the filling use and that `docx` itself reads
HTML with. They bring five more: `documents/package-lock.json` names
all seven, each with its version and check number. They are installed
with `npm ci --ignore-scripts`: exactly what the lock file names, and
no install script of a package is run. None of the seven has one.

What the builder does not do. The check holds a layout against fixed
rules: it does not tell whether a document will look as its member
described it. How long the package takes for a layout cannot be told
from the layout. In the build, a layout of 40 elements inside each
other, with one rule of thirteen names of which the first stands
nowhere in the layout, passed the check and was not built in any time:
such a build is ended after its ten seconds. The rule on numbers holds
the numbers that are written. A length that the CSS works out is not
held: `calc()` with a product, two `var()` side by side, and a
`font-size` in `em` on elements inside each other give lengths of any
size, and the package writes them into the Word file as they come. The
count of elements is made on the layout as it is written. The package
reads the filled layout once more, and can make more elements of it: a
list that stands inside a paragraph, with paragraphs in its template
and twenty elements left open around it, was taken by the check and
built with 399,026 elements in four to five seconds, and with forty
such elements the build was ended for its memory. The package gives some
names a meaning of its own, which a screen does not know: the classes
`text-tiny`, `text-small`, `text-big` and `text-huge` set the size of
the letters, `marker-yellow` and `pen-red` and their like a colour,
`ql-align-center` and `ql-indent-1` and their like a place, an element
with the class `ql-ui` is left out of the Word file, and an `li` that
carries `data-list` gets a checkbox when the list's name is `checked`
or `unchecked`. A layout cannot hold a thing that lies over another, a
watermark, turned text, a picture cut to a shape, text in columns or a
link. No Word file of the build was opened in Microsoft Word, in Pages
or in Google Docs: what a file holds was read in its XML.

## Running it on this machine

Node.js 24. For the program of `src/` nothing is installed: it has no
package.

The program needs an Ollama on this machine, on 127.0.0.1 port 11434,
that holds a model which can see pictures. `OLLAMA_MODEL` names that
model's exact tag. The plan's trials on a Mac ran with the small model
`gemma4:12b-it-qat`. From this folder:

```bash
OLLAMA_MODEL=gemma4:12b-it-qat npm start
```

After two lines of npm's own, the window prints the program's line, and
the program then listens on this machine alone. Three more lines follow,
one about SigLIP 2's program, one about the builder, and one when the
model is loaded:

```text
aiserversoftware listening on 127.0.0.1:8443; Ollama at http://127.0.0.1:11434; model gemma4:12b-it-qat; rules: sexual, violence, hate, monarchy; 6 may wait, 12000 ms each; SigLIP 2 at http://127.0.0.1:8444; a keeper 8000 ms, a search's words 3000 ms, a reading 8000 ms; the builder at http://127.0.0.1:8445; 4 may wait for it, a layout's check 5000 ms, a document 15000 ms
SigLIP 2 at http://127.0.0.1:8444 does not answer: no answer (ECONNREFUSED)
the builder at http://127.0.0.1:8445 does not answer: no answer (ECONNREFUSED)
model gemma4:12b-it-qat loaded: all of it on the card
```

The lines about SigLIP 2 and about the builder read so while those two
programs do not run on this machine: see below. A picture is checked
all the same.

With no Ollama on this machine the model's line reads
`model gemma4:12b-it-qat not loaded: no answer (ECONNREFUSED)`, the
program goes on running, and every picture is answered
`{"error":"model unavailable"}`. When Ollama listens on another port,
`OLLAMA_URL=http://127.0.0.1:` and that port go in front of the line as
well. `npm run dev` takes the same settings and starts the program again
at every change of a file of `src/`. A change of `rules.txt` does not
start it again: the rules are read at a start. Ctrl-C ends it.

In a second window, in a folder that holds a JPEG `picture.jpg`: this
line sends the picture and prints the answer.

```bash
{ printf '{"contentType":"image/jpeg","image":"'; base64 < picture.jpg | tr -d '\n'; printf '"}'; } | curl -s -H 'content-type: application/json' --data-binary @- http://127.0.0.1:8443/check-picture; echo
```

It prints `{"verdict":"pass"}`, or a stop with its rule, such as
`{"verdict":"stop","rule":"violence"}`. The first window then prints a
line such as
`check pass in 305 ms (the model: 300 ms, of it load 1 ms)`. Only a JPEG
is taken: a PNG or a WebP is answered `{"error":"bad request"}`.

```bash
curl -s http://127.0.0.1:8443/health; echo
```

answers `{"status":"ok","model":"gemma4:12b-it-qat","onCard":true,"siglip":false,"documents":false}`
once the model is loaded, and `{"error":"model unavailable"}` before.

SigLIP 2's program needs its three packages, and the model's four files
in a folder of this machine: `tokenizer.json`, and in a folder `onnx`
the three others. Each is fetched from the address that
`scripts/install-siglip.sh` names, with the file's name behind it. From
the folder `siglip`, with that folder's path in the place of `FOLDER`:

```bash
npm ci --ignore-scripts && SIGLIP_MODEL_DIR=FOLDER npm start
```

After the lines of npm it prints, when the model is loaded, a line such
as `siglip listening on 127.0.0.1:8444; the model of FOLDER loaded in
5298 ms`. Within ten seconds the first window prints
`SigLIP 2 at http://127.0.0.1:8444 answers`. In a third window, this
line prints the numbers of two words as 6,144 characters:

```bash
curl -s -H 'content-type: application/json' -d '{"words":"a cat"}' http://127.0.0.1:8444/words; echo
```

A keeper is sent as a picture to check is: the line with `picture.jpg`
above, with `/describe-keeper` in the place of `/check-picture`. The
picture has at most 720 pixels a side.

The builder needs its two packages, and no model. From the folder
`documents`:

```bash
npm ci --ignore-scripts && npm start
```

After the lines of npm it prints `documents listening on
127.0.0.1:8445; a build 10000 ms and 384 MB at the most`. Within ten
seconds the first window prints `the builder at http://127.0.0.1:8445
answers`. In another window, this line has a small layout checked,
through our program:

```bash
curl -s -H 'content-type: application/json' -d '{"html":"<h1 data-box=\"title\"></h1>","css":"h1{color:#17365d}","boxes":["title"],"lists":[],"fields":[],"pictures":[]}' http://127.0.0.1:8443/check-layout; echo
```

It prints `{"ok":true,"problems":[]}`. With `words` in the place of the
first `title` it prints one sentence, which says that the app has no
box of that name. The next line has a document built from the same
layout, and writes its Word file as `document.docx` into the folder in
which it is typed:

```bash
curl -s -H 'content-type: application/json' -d '{"html":"<h1 data-box=\"title\"></h1>","css":"h1{color:#17365d}","boxes":{"title":"A first document"},"list":null,"entries":[],"sums":{},"count":"0","pictures":{}}' http://127.0.0.1:8443/build-document | node -e 'let text = ""; process.stdin.on("data", (piece) => { text += piece; }).on("end", () => require("node:fs").writeFileSync("document.docx", Buffer.from(JSON.parse(text).docx, "base64")));'
```

The builder's window then prints a line such as
`built: 0 entries, 0 pictures, 9470 bytes, in 62 ms`, and the first
window a line that begins `document handed back with status 200`.

## The server

The program runs on the AI server, `ai1`: the server from Hetzner's
auction with an NVIDIA RTX 4000 SFF Ada. Its first day gave it Ubuntu
24.04 on a mirror of its two disks, the card's driver, Ollama and the
model's file; none of that is made by this repository. The walk below
adds the rest. The server has the base that `monitor1` has: logins by
key alone, and a firewall. It is on the private WireGuard network `wg0`
of the masterpod's three servers, prod1, prod2 and prod3, with the
address 10.11.0.51. On the server:

- The code is the clone of this repository at
  `/opt/aiserver/aiserversoftware`, owned by the system user `aiserver`,
  whose home is `/opt/aiserver` and who cannot log in.
- The settings are the committed file `network/aiserver.env`. Nothing in
  it is secret, and no `.env` exists on the server.
- Three units. `deploy/aiserver.service` runs
  `node --env-file=network/aiserver.env src/server.js` as the user
  `aiserver`, after the private network and after Ollama, and starts it
  again five seconds after it ends. The program may take eight
  gigabytes of memory, none of the swap and 256 tasks. It sees the
  system's folders as read-only. It may talk to 127.0.0.1, which is
  Ollama, SigLIP 2's program and the builder, and to 10.11.0.11,
  10.11.0.12 and 10.11.0.13, and to nothing else.
- `deploy/siglip.service` runs `node server.js` in the folder `siglip`
  as the same user, with no settings file, and starts it again five
  seconds after it ends. The program may take six gigabytes of memory,
  none of the swap and 256 tasks. It sees the system's folders as
  read-only and no device, so it has no graphics card. It may talk to
  127.0.0.1 and to nothing else.
- `deploy/documents.service` runs `node server.js` in the folder
  `documents` as the same user, with no settings file, and starts it
  again five seconds after it ends. The program may take two gigabytes
  of memory, none of the swap and 256 tasks. It sees the system's
  folders as read-only and no device. It may talk to 127.0.0.1 and to
  nothing else.
- SigLIP 2's packages lie in `siglip/node_modules`, and the model's four
  files in `/opt/aiserver/siglip-model`, outside the repository; both
  belong to the user `aiserver`. `scripts/install-siglip.sh`, run as
  root, brings them. It installs the packages anew only when the lock
  file has changed, and it fetches a file of the model only when the
  file is not there with its right SHA-256, which it works out at every
  run. It restarts nothing.
- The builder's packages lie in `documents/node_modules` and belong to
  the user `aiserver`. `scripts/install-documents.sh`, run as root,
  brings them, with `npm ci --ignore-scripts`. It installs them anew
  only when the lock file has changed, and it restarts nothing.
- Ollama's four settings, `deploy/ollama-override.conf` (see "Ollama").
- The program listens on 10.11.0.51, port 8443, plain HTTP. The firewall
  lets that port in on `wg0` from those three addresses only. From
  outside, the machine answers SSH, by key, and the private network's
  own port, 51820. Ollama listens on 127.0.0.1 alone, and so do
  SigLIP 2's program, on port 8444, and the builder, on port 8445.
- `ai1` is a peer of prod1, prod2 and prod3 and of nobody else.
  `scripts/private-network.sh` is this machine's side of that.
  `scripts/add-peer-on-a-database-server.sh` runs on each of the three:
  it adds this machine to the running network and restarts nothing.
- `scripts/install-system-files.sh`, run as root, puts Ollama's settings
  and the three units in place and restarts the three programs:
  SigLIP 2's and the builder first, and ours when both answer. When
  SigLIP 2's program does not answer within a minute, or the builder
  within twenty seconds, it says so in a line and restarts ours all the
  same. It restarts Ollama only when its settings changed, because a
  restart unloads the model. It stops when SigLIP 2 or the builder is
  not installed. It runs at the set-up and again after every pull,
  after `scripts/install-siglip.sh` and `scripts/install-documents.sh`.
- The machine keeps the two models' files, and no picture, no layout
  and no document. None of the three programs writes a file. The log
  holds at most one line a request, with no picture, no word of a
  search, of a row, of a layout or of a document, and nothing of who
  sent it. What Ollama's own journal holds on the server was not looked at;
  on the planning's Mac its log held times and counts for each request,
  and no word of the rules, of an answer or of a picture.

The set-up is ten steps, from the server as its first day left it to the
look from prod1 and a restart. The user runs every line, from a Terminal
window on the Mac that holds the SSH key, and reads what it prints
before the next one. Nothing runs against a server from a chat. No line
holds a dollar sign.

Three kinds of mark stand in the lines, in capitals: `ADDRESS` is this
machine's public address and `KEY` its public key on the private
network, which step 5 prints; `PROD1ADDRESS` and `PROD1KEY` (and the
same for prod2 and prod3) are that server's public address and public
key; `SHA256` is the check number of
`scripts/add-peer-on-a-database-server.sh` as GitHub's `main` holds it.
In a clone of this repository on a Mac,
`shasum -a 256 scripts/add-peer-on-a-database-server.sh` prints it. The
file is the same as in `redrawsoftware`, so the number is the same for
both walks while neither file changes. A public key is no secret.

A line that is typed on prod1, prod2 or prod3 asks for that server's
admin password. Paste back only when a step prints something else than
its "Right".

Every line of this walk has run on the real machines once, as it stood
then: it is how `ai1` was set up. Step 8 has gained the install of
SigLIP 2 and the install of the builder afterwards, and each comes to
`ai1` by the line of "After a pull".

Five steps of the walk name a step of the walk of `redraw1`. That is the
walk of the other server of the picture check, which the README of
`redrawsoftware` holds under "The server". What those steps bring to
this walk:

- Step 1 here, "the line of `redraw1`'s step 1". The login, with `ai1`'s
  public address in the place of `ADDRESS`. It asks whether to trust the
  server only on a Mac that has not logged in to it before: type yes.

```text
ssh -o ServerAliveInterval=20 -i ~/.ssh/estate-bootstrap root@ADDRESS
```

- Step 2 here, "Right: as `redraw1`'s step 4". Right:
  `passwordauthentication no`, `kbdinteractiveauthentication no`, a line
  `permitrootlogin` that ends in `without-password` or
  `prohibit-password` (the same thing); then `Status: active` and four
  rules, port 22 and port 51820, each for IPv4 and IPv6. Keep this
  window open and log in from a second window before you close it. On
  `ai1` the lines of `apt-get` come first.
- Step 3 here, "the line of `redraw1`'s step 5". Right: `nodejs set on
  hold.` and a version that begins `v24.`.
- Step 6 here, "after the look of `redraw1`'s step 8". The Mac's own
  window. A look at the set of the three database servers, before the
  first of the three lines of step 6. Right: one `Leader`, and the two
  others running. The same look is taken once more after the last of the
  three lines.

```text
ssh -t prod2 'sudo patronictl -c /etc/patroni/patroni.yml list'
```

- Step 6 here, "as `redraw1`'s step 9". The line runs three times: as it
  stands for prod1, then with `prod2` in the place of `prod1`, then with
  `prod3`. The first printed line is that server's public address, the
  second its public key: keep both for step 7. Right after them:
  `/tmp/add-peer.sh: OK`, and then what step 6 names. A line that begins
  `STOP:` means nothing was changed: paste it.
- Step 7 here, "Right: as `redraw1`'s step 10". Right: its settings,
  with no private key among them; then `prod1: reached`, `prod2:
  reached`, `prod3: reached` and `reached 3 of 3`.

Before the first line: this repository is on GitHub's `main`, at
`https://github.com/Anosphere/aiserversoftware.git`, and the server's
first day is done: the server runs Ubuntu 24.04 with the NVIDIA driver
and Ollama 0.40.19, and the model's file is on its disk. The first day's
own list is kept with the plan's tools,
`forclaude/image-scanner-plan-1-tools/first-day/ai1-first-day-list.txt`.

1. Log in, with the line of `redraw1`'s step 1, and `ai1`'s address.

2. Logins by key alone, the firewall, git. Right: as `redraw1`'s step 4.

```text
apt-get install -y ufw git && { echo 'PasswordAuthentication no'; echo 'KbdInteractiveAuthentication no'; echo 'PermitRootLogin prohibit-password'; } > /etc/ssh/sshd_config.d/10-key-only.conf && sshd -t && systemctl reload ssh && sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) ' && ufw default deny incoming && ufw default allow outgoing && ufw allow 22/tcp && ufw allow 51820/udp && ufw --force enable && ufw status
```

3. Node.js 24: the line of `redraw1`'s step 5, without `git`.

```text
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource-setup.sh && bash /tmp/nodesource-setup.sh && apt-get install -y nodejs && apt-mark hold nodejs && node -v
```

4. The program's user and the code. Right: `Cloning into` and the commit of
   `main`.

```text
useradd --system --create-home --home-dir /opt/aiserver --shell /usr/sbin/nologin aiserver && chmod 755 /opt/aiserver && runuser -l aiserver -s /bin/bash -c 'git clone https://github.com/Anosphere/aiserversoftware.git /opt/aiserver/aiserversoftware && cd /opt/aiserver/aiserversoftware && git log --oneline -1'
```

5. This machine's key for the private network. Right: `ai1 public key:` and 44
   characters.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/private-network.sh key
```

6. The Mac's own window, three times, as `redraw1`'s step 9, after the look of
   `redraw1`'s step 8. Right: a line `peers before:` with two numbers, the second
   one higher than the first, a line with `KEY` and `10.11.0.51/32`, and
   `added: ai1 as 10.11.0.51`.

```text
ssh -G prod1 | grep -i '^hostname '; ssh -t prod1 'sudo wg show wg0 public-key; curl -fsSL -o /tmp/add-peer.sh https://raw.githubusercontent.com/Anosphere/aiserversoftware/main/scripts/add-peer-on-a-database-server.sh && echo "SHA256  /tmp/add-peer.sh" | sha256sum -c && sudo sh /tmp/add-peer.sh ai1 10.11.0.51 ADDRESS KEY'
```

7. The window of `ai1`. It joins the network. Right: as `redraw1`'s step 10.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/private-network.sh join 10.11.0.51 PROD1ADDRESS PROD1KEY PROD2ADDRESS PROD2KEY PROD3ADDRESS PROD3KEY
```

8. SigLIP 2, the builder, Ollama's settings and the three programs. The first
   time it installs SigLIP 2's packages, fetches the model's four files, 4.5 GB,
   installs the builder's packages, and says that Ollama was restarted. Right:
   `SigLIP 2 is installed`, `The builder is installed`, then `active` three
   times, a line that begins `siglip listening on 127.0.0.1:8444`, a line that
   begins `documents listening on 127.0.0.1:8445`, a line that begins
   `aiserversoftware listening on 10.11.0.51:8443`, the lines `SigLIP 2 at
   http://127.0.0.1:8444 answers` and `the builder at http://127.0.0.1:8445
   answers`, and after the wait a line that begins `model gemma4:26b-a4b-it-qat
   loaded: all of it on the card`. The wait is 75 seconds: on the first day a
   load took 15 seconds, and the very first one 48.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/install-siglip.sh && sh scripts/install-documents.sh && sh scripts/install-system-files.sh && sleep 75 && journalctl -u aiserver -n 4 --no-pager -o cat
```

9. The Mac's own window. The look from prod1, and the look from outside. Right:
   `{"status":"ok","model":"gemma4:26b-a4b-it-qat","onCard":true,"siglip":true,"documents":true}`,
   then `closed`.

```text
ssh prod1 'curl -s -m 5 http://10.11.0.51:8443/health; echo'; nc -z -G 3 ADDRESS 8443 && echo OPEN || echo closed
```

10. A restart, to see that all of it comes back by itself: `reboot` in the window
    of `ai1`, three minutes, then the line of step 9 once more. Right: the same.

## After a pull

On `ai1`, as root. The line pulls as the user `aiserver` and runs the
three install scripts again. The first leaves SigLIP 2's packages alone
unless the pull changed their lock file, works out the SHA-256 of the
model's four files, which takes some seconds, and fetches none that is
right. The second leaves the builder's packages alone unless the pull
changed their lock file. The third restarts the three programs. Right
at its end: `SigLIP 2 is installed`; `The builder is installed`;
`Ollama's settings are as they were`, unless the pull changed them;
then `active` three times, a line that begins `siglip listening on
127.0.0.1:8444`, a line that begins `documents listening on
127.0.0.1:8445`, a line that begins `aiserversoftware listening on
10.11.0.51:8443` and names the rules, and the lines `SigLIP 2 at
http://127.0.0.1:8444 answers` and `the builder at
http://127.0.0.1:8445 answers`. Ollama is not restarted then and keeps
the model loaded, so the program's first look finds it. While our
program restarts, a few seconds, a picture to check is refused. From
the pull until its restart the builder builds a document with the
files that the pull brought, because every build loads them anew, and
while npm installs its packages again a build is answered
`500 failed`.

```text
runuser -l aiserver -s /bin/bash -c 'cd /opt/aiserver/aiserversoftware && git pull --ff-only' && cd /opt/aiserver/aiserversoftware && sh scripts/install-siglip.sh && sh scripts/install-documents.sh && sh scripts/install-system-files.sh
```

## Old papers

`docs/schemas.md` was the record until December 2026: the route, the
settings, the rules, Ollama, the server's files, and the notes of the
build. It is frozen: nothing is added to it, and where it and the code
differ, the code is right. The plan that this repository was built from
is `forclaude/image-scanner-plan-1.md`, beside the repositories: it
tells why the picture check is built the way it is. The plan of the
three routes for keepers and of SigLIP 2's program is
`forclaude/keepers-plan-1.md`, in the same place. The plan of the two
routes for documents and of the builder is
`forclaude/anotools-plan-3-documents.md`, in the same place.
