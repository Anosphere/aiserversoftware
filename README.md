# aiserversoftware

The AI server's program: it asks the model on the same machine whether a
picture breaks a rule, and it does the model's part of the work on
keepers, the photos that a member keeps for a long time.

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

Why a program of ours stands in front of the model. Ollama, which runs
the model, has no login and answers whatever it is asked. So Ollama
listens on 127.0.0.1 of `ai1` alone, and this small program is the only
way to it from another machine. It has four routes that ask, each with
one question of its own, and a fifth that only says whether the model is
there. The rules and the instructions to the model are files of this
repository, never a part of a request. Each answer of the model is
forced into a form and then read strictly. A failure of Ollama or of the
model is answered as "unavailable", and a failure of this program as
"failed": never as a pass. On the server the program may talk to Ollama
and to SigLIP 2's program on its own machine and to the masterpod's
three servers, and to nothing else. The verdict never passes through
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
packages and a lock file.

## What is in it

| File | What it is |
| --- | --- |
| `rules.txt` | the rules, one a line |
| `src/server.js` | the HTTP server, the wait for the model, the calls to Ollama and to SigLIP 2's program |
| `src/judge.js` | the question to the model about a picture to check, and the reading of its answer |
| `src/keepers.js` | the two questions to the model about keepers, and the reading of its answers |
| `src/settings.js` | the settings and the reading of `rules.txt` |
| `siglip/server.js` | SigLIP 2's program: the numbers of a picture or of a few words |
| `siglip/package.json`, `siglip/package-lock.json` | its three packages, each with its version and check number |
| `network/aiserver.env` | the settings on `ai1`, committed, nothing secret |
| `deploy/aiserver.service` | the unit of the program of `src/` |
| `deploy/siglip.service` | the unit of SigLIP 2's program |
| `deploy/ollama-override.conf` | Ollama's four settings |
| `scripts/install-siglip.sh` | brings SigLIP 2's packages and the model's four files, each held against its SHA-256 |
| `scripts/install-system-files.sh` | puts Ollama's settings and the two units in place and restarts |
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
| `GET /health` | the same | Says whether the model is loaded and can see pictures, whether all of it is in the card's memory, and whether SigLIP 2 answers. |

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

GET /health           200 { "status": "ok", "model": "<the model's tag>", "onCard": <true or false>, "siglip": <true or false> }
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
sent to SigLIP 2's program: the look decides nothing.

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
4. On `ai1`, the line of "After a pull": a pull, and the two install
   scripts, the second of which restarts the two programs. Our program
   reads the rules at its start. Right: `active` twice, and a line of
   the start that names the rules as the file now has them. Ollama is
   not restarted, and the model stays loaded.

If the file on the server cannot be read, the program ends at its start
and the unit starts it again every five seconds. The install script then
prints `activating` or `failed` in the place of the second `active`, and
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

What a restart of `ai1` does. Ollama and the two programs start by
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
the program then listens on this machine alone. Two more lines follow,
one about SigLIP 2's program and one when the model is loaded:

```text
aiserversoftware listening on 127.0.0.1:8443; Ollama at http://127.0.0.1:11434; model gemma4:12b-it-qat; rules: sexual, violence, hate, monarchy; 6 may wait, 12000 ms each; SigLIP 2 at http://127.0.0.1:8444; a keeper 8000 ms, a search's words 3000 ms, a reading 8000 ms
SigLIP 2 at http://127.0.0.1:8444 does not answer: no answer (ECONNREFUSED)
model gemma4:12b-it-qat loaded: all of it on the card
```

The line about SigLIP 2 reads so while its program does not run on this
machine: see below. A picture is checked all the same.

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

answers `{"status":"ok","model":"gemma4:12b-it-qat","onCard":true,"siglip":false}`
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
- Two units. `deploy/aiserver.service` runs
  `node --env-file=network/aiserver.env src/server.js` as the user
  `aiserver`, after the private network and after Ollama, and starts it
  again five seconds after it ends. The program may take one gigabyte of
  memory, none of the swap and 256 tasks. It sees the system's folders
  as read-only. It may talk to 127.0.0.1, which is Ollama and SigLIP 2's
  program, and to 10.11.0.11, 10.11.0.12 and 10.11.0.13, and to nothing
  else.
- `deploy/siglip.service` runs `node server.js` in the folder `siglip`
  as the same user, with no settings file, and starts it again five
  seconds after it ends. The program may take six gigabytes of memory,
  none of the swap and 256 tasks. It sees the system's folders as
  read-only and no device, so it has no graphics card. It may talk to
  127.0.0.1 and to nothing else.
- SigLIP 2's packages lie in `siglip/node_modules`, and the model's four
  files in `/opt/aiserver/siglip-model`, outside the repository; both
  belong to the user `aiserver`. `scripts/install-siglip.sh`, run as
  root, brings them. It installs the packages anew only when the lock
  file has changed, and it fetches a file of the model only when the
  file is not there with its right SHA-256, which it works out at every
  run. It restarts nothing.
- Ollama's four settings, `deploy/ollama-override.conf` (see "Ollama").
- The program listens on 10.11.0.51, port 8443, plain HTTP. The firewall
  lets that port in on `wg0` from those three addresses only. From
  outside, the machine answers SSH, by key, and the private network's
  own port, 51820. Ollama listens on 127.0.0.1 alone, and so does
  SigLIP 2's program, on port 8444.
- `ai1` is a peer of prod1, prod2 and prod3 and of nobody else.
  `scripts/private-network.sh` is this machine's side of that.
  `scripts/add-peer-on-a-database-server.sh` runs on each of the three:
  it adds this machine to the running network and restarts nothing.
- `scripts/install-system-files.sh`, run as root, puts Ollama's settings
  and the two units in place and restarts the two programs: SigLIP 2's
  first, and ours when SigLIP 2's answers, or after a minute with a line
  that says that it does not. It restarts Ollama only when its settings
  changed, because a restart unloads the model. It stops when SigLIP 2
  is not installed. It runs at the set-up and again after every pull,
  after `scripts/install-siglip.sh`.
- The machine keeps the two models' files and no picture. Neither
  program writes a file. The log holds at most one line a request, with
  no picture, no word of a search or of a row, and nothing of who sent
  it. What Ollama's own journal holds on the server was not looked at;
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
SigLIP 2 afterwards, which comes to `ai1` by the line of "After a pull".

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

8. SigLIP 2, Ollama's settings and the two programs. The first time it installs
   SigLIP 2's packages, fetches the model's four files, 4.5 GB, and says that
   Ollama was restarted. Right: `SigLIP 2 is installed`, then `active` twice, a
   line that begins `siglip listening on 127.0.0.1:8444`, a line that begins
   `aiserversoftware listening on 10.11.0.51:8443`, the line `SigLIP 2 at
   http://127.0.0.1:8444 answers`, and after the wait a line that begins `model
   gemma4:26b-a4b-it-qat loaded: all of it on the card`. The wait is 75 seconds:
   on the first day a load took 15 seconds, and the very first one 48.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/install-siglip.sh && sh scripts/install-system-files.sh && sleep 75 && journalctl -u aiserver -n 3 --no-pager -o cat
```

9. The Mac's own window. The look from prod1, and the look from outside. Right:
   `{"status":"ok","model":"gemma4:26b-a4b-it-qat","onCard":true,"siglip":true}`,
   then `closed`.

```text
ssh prod1 'curl -s -m 5 http://10.11.0.51:8443/health; echo'; nc -z -G 3 ADDRESS 8443 && echo OPEN || echo closed
```

10. A restart, to see that all of it comes back by itself: `reboot` in the window
    of `ai1`, three minutes, then the line of step 9 once more. Right: the same.

## After a pull

On `ai1`, as root. The line pulls as the user `aiserver` and runs the
two install scripts again. The first leaves SigLIP 2's packages alone
unless the pull changed the lock file, works out the SHA-256 of the
model's four files, which takes some seconds, and fetches none that is
right. The second restarts the two programs. Right at its end: `SigLIP 2
is installed`; `Ollama's settings are as they were`, unless the pull
changed them; then `active` twice, a line that begins `siglip listening
on 127.0.0.1:8444`, a line that begins `aiserversoftware listening on
10.11.0.51:8443` and names the rules, and the line `SigLIP 2 at
http://127.0.0.1:8444 answers`. Ollama is not restarted then and keeps
the model loaded, so the program's first look finds it. While our
program restarts, a few seconds, a picture to check is refused.

```text
runuser -l aiserver -s /bin/bash -c 'cd /opt/aiserver/aiserversoftware && git pull --ff-only' && cd /opt/aiserver/aiserversoftware && sh scripts/install-siglip.sh && sh scripts/install-system-files.sh
```

## Old papers

`docs/schemas.md` was the record until December 2026: the route, the
settings, the rules, Ollama, the server's files, and the notes of the
build. It is frozen: nothing is added to it, and where it and the code
differ, the code is right. The plan that this repository was built from
is `forclaude/image-scanner-plan-1.md`, beside the repositories: it
tells why the picture check is built the way it is. The plan of the
three routes for keepers and of SigLIP 2's program is
`forclaude/keepers-plan-1.md`, in the same place.
