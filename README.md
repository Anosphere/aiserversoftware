# aiserversoftware

The AI server's program: it asks the model on the same machine whether a
picture breaks a rule.

It is the second half of the picture check for a public chat room's
picture. With the check switched on, when the creator of a public room
sets its picture, the masterpod does not store the bytes that came. It
first has the picture drawn again as a fresh JPEG on a small server of
its own, `redraw1` (the repository `redrawsoftware`). It then sends that
JPEG to this program, which runs on a second server, `ai1`, beside
Ollama and the model Gemma 4 26B. The program asks the model whether one
of the rules of `rules.txt` applies, and answers pass or stop. The
masterpod stores the redrawn JPEG only on a pass.

Why a program of ours stands in front of the model. Ollama, which runs
the model, has no login and answers whatever it is asked. So Ollama
listens on 127.0.0.1 of `ai1` alone, and this small program is the only
way to it from another machine. It has one route for pictures and one
question for the model; a second route only says whether the model is
there. The rules are a file of this repository, never a part of a
request. The model's answer is forced into one of two forms and then
read strictly. A failure of Ollama or of the model is answered as
"unavailable", and a failure of this program as "failed": never as a
pass. On the server the program may talk to Ollama on its own machine
and to the masterpod's three servers, and to nothing else. The verdict
never passes through `redraw1`, and the two new servers never talk to
each other.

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
- One picture is judged at a time, as Ollama is set. Six more may wait.
  A further one is told `busy` at once.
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

What it does not do. It judges with a model, and a model is wrong at
times. Nothing here measures how often: by the plan the picture check is
tried by hand. In the plan's trial a small model once stopped a harmless
picture, by a harmless rule made up for the trial. The rule `monarchy`
is the weakest of the four. The program is no check for known pictures
of child abuse: every sexual picture is stopped by the one rule,
whatever the age of the people in it. Section 8 of `docs/schemas.md` has
the whole list.

It is written with Node's own `http` and `fetch` and has no package at
all. Nothing is installed for it, and it has no lock file.

The plan it is built from is `forclaude/image-scanner-plan-1.md`, beside
the repositories (FINAL, 2026-11-28); this repository is that plan's
step 2. The record is `docs/schemas.md`: the route, the settings, the
rules, Ollama, the server's files, and the notes of the build.

The program ran on the build's Mac, on 127.0.0.1, against a stand-in for
Ollama that gives every kind of answer (`docs/schemas.md`, Notes). The
build itself started no Ollama. By the plan, the same code ran in the
planning of 2026-11-28 against a real Ollama 0.40.19 with a small model,
`gemma4:12b-it-qat`, on a Mac. Nothing in this repository has run on
`ai1`, with the server's model, with systemd, with WireGuard or behind a
firewall: the walk under "The server" is the first run of all of that.
When this repository was first committed, the redraw program was
committed, the masterpod's part and the wallet's part of the plan were
not built, and `ai1` stood with Ubuntu, the card's driver, Ollama and
the model's file, and with none of our programs.

## What is in it

| File | What it is |
| --- | --- |
| `rules.txt` | the rules, one a line |
| `src/server.js` | the HTTP server, the wait for the model, the call to Ollama |
| `src/judge.js` | the question to the model and the reading of its answer |
| `src/settings.js` | the settings and the reading of `rules.txt` |
| `network/aiserver.env` | the settings on `ai1`, committed, nothing secret |
| `deploy/aiserver.service` | the unit |
| `deploy/ollama-override.conf` | Ollama's four settings |
| `scripts/install-system-files.sh` | puts both in place and restarts |
| `scripts/private-network.sh` | this machine's side of the private network; the same file as in `redrawsoftware` |
| `scripts/add-peer-on-a-database-server.sh` | prod1, prod2 and prod3's side of it; the same file as in `redrawsoftware` |
| `docs/schemas.md` | the record |

## The route

```text
POST /check-picture   body { "contentType": "image/jpeg", "image": "<the JPEG, base64>" }

200 { "verdict": "pass" }
200 { "verdict": "stop", "rule": "<the name of one of the rules>" }
503 { "error": "busy" }
503 { "error": "model unavailable" }
400 { "error": "bad request" }
413 { "error": "too large" }
404 { "error": "not found" }

GET /health           200 { "status": "ok", "model": "<the model's tag>", "onCard": <true or false> }
                      503 { "error": "model unavailable" }
```

| Answer | When |
| --- | --- |
| `200 pass` | the model's answer was exactly a pass |
| `200 stop` | the model's answer was a stop that names one of the rules of `rules.txt`; `rule` is that name |
| `503 busy` | as many pictures are at the model as may be: one that is judged and `WAITING` that wait |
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
(see "Ollama").

The program has no login and no TLS. On the server it listens on the
private network's address alone, and the machine's firewall lets the
port in from the masterpod's three servers only. By the plan the
masterpod waits fifteen seconds for an answer.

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
| `WAITING` | `6` | `6` | how many pictures may wait for the model while one is judged, 1 to 500 |
| `CHECK_MS` | `12000` | `12000` | how long the model gets for one picture, its wait included, in milliseconds, 500 to 600000 |
| `RULES_FILE` | the `rules.txt` of this repository | not set | the rules file |

A whole number is written in digits alone: no sign, no space, no zero in
front.

`WAITING` and `CHECK_MS` are set together: a picture that waits behind
`WAITING` others must still be answered inside `CHECK_MS`. The program
does not hold the two against each other. On the server's first day a
picture took 0.6 seconds, so the last of seven is answered after about
four seconds, well inside the twelve.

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
   characters; the four of the first commit have 1,011.
2. To see that the program can read the file, before the commit: start
   the program anew on this machine, as "Running it on this machine"
   says. It needs no Ollama for this. A file that is right gives the
   line of the start, which names the rules in their order. A file that
   is wrong ends the start with a line that says what is wrong.
3. Commit, and bring the commit to GitHub's `main`.
4. On `ai1`, the line of "After a pull": a pull, and the install script,
   which restarts the program. The program reads the rules at its start.
   Right: `active`, and a line of the start that names the rules as the
   file now has them. Ollama is not restarted, and the model stays
   loaded.

If the file on the server cannot be read, the program ends at its start
and the unit starts it again every five seconds. The install script then
prints `activating` or `failed` in the place of `active`, and the unit's
journal (`journalctl -u aiserver`) holds the line that says what is
wrong. Until the file is right, no picture can be checked. The script's
part of this ran on a made-up machine, with a stand-in for systemd that
says `activating`; what the unit does is read from the unit, not tried.

The masterpod is not touched by a change of the rules. The four names
are the words that the masterpod and the wallet know. What that means is
the plan's; when this was written, the masterpod's part and the wallet's
part were not built. The masterpod hands the name of the rule that
stopped a picture on to the phone (`422 picture stopped: <name>`), and
it takes any name of 2 to 20 small letters. The wallet has a sentence of
its own for `sexual`, for `violence` and for `hate`. For `monarchy`, and
for any name it does not know, it shows its general sentence ("The
picture check stopped this picture. Please pick another picture."), so
that the wallet accuses nobody of an insult to the monarchy. So a new
rule works at once, with the general sentence. A sentence of its own for
it is a change of the wallet. A rule that gets another name loses the
wallet's own sentence the same way.

This repository is public, so the rules' sentences are public too.

## Ollama

Ollama runs the model. It is not installed by this repository: it stands
on `ai1` since the server's first day, 2026-11-28.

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
| `OLLAMA_CONTEXT_LENGTH=4096` | 4,096 tokens of context: the rules are about 330 and a picture under 500 |
| `OLLAMA_NUM_PARALLEL=1` | one picture at a time |
| `OLLAMA_MAX_LOADED_MODELS=1` | one model in the card's memory |

What the program asks of Ollama, and nothing else:

| Call | When | What for |
| --- | --- | --- |
| `POST /api/show` | every ten seconds | Ollama must say that the model can see pictures |
| `POST /api/generate`, with no words and `keep_alive: -1` | every ten seconds | loads the model, or keeps it loaded |
| `GET /api/ps` | every ten seconds | where the model is: all of it in the card's memory, or not |
| `POST /api/chat` | for each picture | the question |

On the first day, on the server itself: a picture was judged in 0.57 to
0.59 seconds once the model was loaded. After a restart of the server a
load took 15 seconds, and the first picture after it 0.8 seconds. The
very first load on the server took 48 seconds and the very first picture
42 seconds more; neither came back after the restart, and why the first
use was slow is not known.

What a restart of `ai1` does. Ollama and the program start by
themselves, and the program loads the model again. Until the model is
loaded, a picture is refused as unavailable. Should `GET /health` ever
say `"onCard":false` after a restart, Ollama started before the card's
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

## Running it on this machine

Node.js 24. Nothing is installed: the program has no package.

The program needs an Ollama on this machine, on 127.0.0.1 port 11434,
that holds a model which can see pictures. `OLLAMA_MODEL` names that
model's exact tag. The plan's trials on a Mac ran with the small model
`gemma4:12b-it-qat`. From this folder:

```bash
OLLAMA_MODEL=gemma4:12b-it-qat npm start
```

After two lines of npm's own, the window prints the program's line, and
the program then listens on this machine alone. A second line follows
when the model is loaded:

```text
aiserversoftware listening on 127.0.0.1:8443; Ollama at http://127.0.0.1:11434; model gemma4:12b-it-qat; rules: sexual, violence, hate, monarchy; 6 may wait, 12000 ms each
model gemma4:12b-it-qat loaded: all of it on the card
```

With no Ollama on this machine the second line reads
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

answers `{"status":"ok","model":"gemma4:12b-it-qat","onCard":true}` once
the model is loaded, and `{"error":"model unavailable"}` before.

## The server

The program is made for the AI server, `ai1`: the server from Hetzner's
auction with an NVIDIA RTX 4000 SFF Ada. Since its first day it runs
Ubuntu 24.04 on a mirror of its two disks, with the card's driver,
Ollama and the model's file; none of that is made by this repository.
The walk below adds the rest. The server gets the base that `monitor1`
got: logins by key alone, and a firewall. It joins the private WireGuard
network `wg0` of the masterpod's three servers, prod1, prod2 and prod3,
with the address 10.11.0.51. On the server:

- The code is the clone of this repository at
  `/opt/aiserver/aiserversoftware`, owned by the system user `aiserver`,
  whose home is `/opt/aiserver` and who cannot log in.
- The settings are the committed file `network/aiserver.env`. Nothing in
  it is secret, and no `.env` exists on the server.
- One unit, `deploy/aiserver.service`. It runs
  `node --env-file=network/aiserver.env src/server.js` as the user
  `aiserver`, after the private network and after Ollama, and starts it
  again five seconds after it ends. The program may take one gigabyte of
  memory, none of the swap and 256 tasks. It sees the system's folders
  as read-only. It may talk to 127.0.0.1, which is Ollama, and to
  10.11.0.11, 10.11.0.12 and 10.11.0.13, and to nothing else.
- Ollama's four settings, `deploy/ollama-override.conf` (see "Ollama").
- The program listens on 10.11.0.51, port 8443, plain HTTP. The firewall
  lets that port in on `wg0` from those three addresses only. From
  outside, the machine answers SSH, by key, and the private network's
  own port, 51820. Ollama listens on 127.0.0.1 alone.
- `ai1` is a peer of prod1, prod2 and prod3 and of nobody else.
  `scripts/private-network.sh` is this machine's side of that.
  `scripts/add-peer-on-a-database-server.sh` runs on each of the three:
  it adds this machine to the running network and restarts nothing.
- `scripts/install-system-files.sh`, run as root, puts Ollama's settings
  and the unit in place and restarts the program. It restarts Ollama
  only when its settings changed, because a restart unloads the model.
  It runs at the set-up and again after every pull.
- The machine keeps the model's file and no picture. This program writes
  no file, and its log holds at most one line a picture, with no picture
  and nothing of who sent it. What Ollama's own journal holds on the
  server was not looked at; on the planning's Mac its log held times and
  counts for each request, and no word of the rules, of an answer or of
  a picture.

The set-up is ten steps, from the server as its first day left it to the
look from prod1 and a restart. It is the plan's appendix E.2, line for
line. The user runs every line, from a Terminal window on the Mac that
holds the SSH key, and reads what it prints before the next one. Nothing
runs against a server from a chat. No line holds a dollar sign.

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

Not tried on a real machine: every line of this walk. The three scripts
that the lines call ran on a made-up machine on the build's Mac, with
stand-ins for WireGuard, the firewall and systemd; every line passes
`bash -n` and `dash -n`.

Five steps of the walk name a step of "E.1". That is the walk of the
other new server, `redraw1`: the plan's appendix E.1, which the README
of `redrawsoftware` holds under "The server", with the same step
numbers. What those steps bring to this walk:

- Step 1 here, "the line of E.1, step 1". The login, with `ai1`'s public
  address in the place of `ADDRESS`. It asks whether to trust the server
  only on a Mac that has not logged in to it before: type yes.

```text
ssh -o ServerAliveInterval=20 -i ~/.ssh/estate-bootstrap root@ADDRESS
```

- Step 2 here, "Right: as E.1, step 4". Right: `passwordauthentication
  no`, `kbdinteractiveauthentication no`, a line `permitrootlogin` that
  ends in `without-password` or `prohibit-password` (the same thing);
  then `Status: active` and four rules, port 22 and port 51820, each for
  IPv4 and IPv6. Keep this window open and log in from a second window
  before you close it. On `ai1` the lines of `apt-get` come first.
- Step 3 here, "the line of E.1, step 5". Right: `nodejs set on hold.`
  and a version that begins `v24.`.
- Step 6 here, "after the look of E.1, step 8". The Mac's own window. A
  look at the set of the three database servers, before the first of the
  three lines of step 6. Right: one `Leader`, and the two others
  running. The plan's section 6 has this look once more after the last
  of the three lines.

```text
ssh -t prod2 'sudo patronictl -c /etc/patroni/patroni.yml list'
```

- Step 6 here, "as E.1, step 9". The line runs three times: as it stands
  for prod1, then with `prod2` in the place of `prod1`, then with
  `prod3`. The first printed line is that server's public address, the
  second its public key: keep both for step 7. Right after them:
  `/tmp/add-peer.sh: OK`, and then what step 6 names. Right is a second
  number that is one higher than the first: `7` and `8` when `ai1` is
  the first of the two new machines (seven is what prod3 had on
  2026-11-21). A line that begins `STOP:` means nothing was changed:
  paste it.
- Step 7 here, "Right: as E.1, step 10". Right: its settings, with no
  private key among them; then `prod1: reached`, `prod2: reached`,
  `prod3: reached` and `reached 3 of 3`.

Before the first line: this repository is on GitHub's `main`, at
`https://github.com/Anosphere/aiserversoftware.git`, and the server's
first day is done: the server runs Ubuntu 24.04 with the NVIDIA driver
and Ollama 0.40.19, and the model's file is on its disk. The first day's
own list is kept with the plan's tools,
`forclaude/image-scanner-plan-1-tools/first-day/ai1-first-day-list.txt`.
It was run on 2026-11-28.

1. Log in, with the line of E.1, step 1, and `ai1`'s address.

2. Logins by key alone, the firewall, git. Right: as E.1, step 4.

```text
apt-get install -y ufw git && { echo 'PasswordAuthentication no'; echo 'KbdInteractiveAuthentication no'; echo 'PermitRootLogin prohibit-password'; } > /etc/ssh/sshd_config.d/10-key-only.conf && sshd -t && systemctl reload ssh && sshd -T | grep -E '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) ' && ufw default deny incoming && ufw default allow outgoing && ufw allow 22/tcp && ufw allow 51820/udp && ufw --force enable && ufw status
```

3. Node.js 24: the line of E.1, step 5, without `git`.

```text
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource-setup.sh && bash /tmp/nodesource-setup.sh && apt-get install -y nodejs && apt-mark hold nodejs && node -v
```

4. The program's user and the code. It has no package. Right: `Cloning into` and
   the commit of `main`.

```text
useradd --system --create-home --home-dir /opt/aiserver --shell /usr/sbin/nologin aiserver && chmod 755 /opt/aiserver && runuser -l aiserver -s /bin/bash -c 'git clone https://github.com/Anosphere/aiserversoftware.git /opt/aiserver/aiserversoftware && cd /opt/aiserver/aiserversoftware && git log --oneline -1'
```

5. This machine's key for the private network. Right: `ai1 public key:` and 44
   characters.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/private-network.sh key
```

6. The Mac's own window, three times, as E.1, step 9, after the look of E.1, step
   8. Right: `peers before: 8, now: 9` when `redraw1` was first, a line with `KEY`
   and `10.11.0.51/32`, and `added: ai1 as 10.11.0.51`.

```text
ssh -G prod1 | grep -i '^hostname '; ssh -t prod1 'sudo wg show wg0 public-key; curl -fsSL -o /tmp/add-peer.sh https://raw.githubusercontent.com/Anosphere/aiserversoftware/main/scripts/add-peer-on-a-database-server.sh && echo "SHA256  /tmp/add-peer.sh" | sha256sum -c && sudo sh /tmp/add-peer.sh ai1 10.11.0.51 ADDRESS KEY'
```

7. The window of `ai1`. It joins the network. Right: as E.1, step 10.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/private-network.sh join 10.11.0.51 PROD1ADDRESS PROD1KEY PROD2ADDRESS PROD2KEY PROD3ADDRESS PROD3KEY
```

8. Ollama's settings and the program. The first time it says that Ollama was
   restarted. Right: `active`, a line that begins `aiserversoftware listening on
   10.11.0.51:8443`, and after the wait a line that begins `model
   gemma4:26b-a4b-it-qat loaded: all of it on the card`. The wait is 75 seconds:
   on the first day a load took 15 seconds, and the very first one 48.

```text
cd /opt/aiserver/aiserversoftware && sh scripts/install-system-files.sh && sleep 75 && journalctl -u aiserver -n 3 --no-pager -o cat
```

9. The Mac's own window. The look from prod1, and the look from outside. Right:
   `{"status":"ok","model":"gemma4:26b-a4b-it-qat","onCard":true}`, then `closed`.

```text
ssh prod1 'curl -s -m 5 http://10.11.0.51:8443/health; echo'; nc -z -G 3 ADDRESS 8443 && echo OPEN || echo closed
```

10. A restart, to see that all of it comes back by itself: `reboot` in the window
    of `ai1`, three minutes, then the line of step 9 once more. Right: the same.

## After a pull

On `ai1`, as root. The line pulls as the user `aiserver` and runs the
install script again, which restarts the program. There is no package to
install. Right at its end: `Ollama's settings are as they were`, unless
the pull changed them; then `active`, and a line that begins
`aiserversoftware listening on 10.11.0.51:8443` and names the rules.
Ollama is not restarted then and keeps the model loaded, so the
program's first look finds it.

```text
runuser -l aiserver -s /bin/bash -c 'cd /opt/aiserver/aiserversoftware && git pull --ff-only' && cd /opt/aiserver/aiserversoftware && sh scripts/install-system-files.sh
```
