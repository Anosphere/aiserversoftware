// aiserversoftware: asks the model on this machine whether a picture breaks a
// rule, and does the model's part of the work on keepers, the photos that a
// member keeps for a long time.
//
//   POST /check-picture   body { contentType: "image/jpeg", image }   image is base64
//   200 { verdict: "pass" }
//   200 { verdict: "stop", rule }       rule is the name of one of the rules of rules.txt
//
//   POST /describe-keeper   body { contentType: "image/jpeg", image }   a JPEG of at most 720 pixels a side and 4,194,304 bytes
//   200 { tags, text, numbers }         the model's tags and text about the picture, and SigLIP 2's numbers of it
//
//   POST /number-search-words   body { words }
//   200 { numbers }                     SigLIP 2's numbers of the words; the model is not asked
//
//   POST /read-keepers   body { words, tags, rows }   rows: 1 to 35 of { memberTags, tags, text }
//   200 { fit }                         the places of the rows that fit the words, counted from 1
//
//   numbers is the base64 of 4,608 bytes: 1,152 numbers of 32 bits each, the low byte first
//
//   503 { error: "busy" }                 too many requests wait
//   503 { error: "model unavailable" }    Ollama gave no answer that can be taken, in time
//   503 { error: "numbers unavailable" }  SigLIP 2's program gave no numbers, in time
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }
//   GET /health   200 { status: "ok", model, onCard, siglip }   or 503 { error: "model unavailable" }
//                 onCard says whether Ollama reports the whole model in the card's memory
//                 siglip says whether SigLIP 2's program answered the last look
//
// It keeps no picture and no row, and knows nothing of who sent one. It
// talks to Ollama and to SigLIP 2's program, both on 127.0.0.1, and to
// nothing else.
import http from 'node:http';
import { question, readAnswer } from './judge.js';
import { keeperQuestion, readKeeper, readingOf, readingQuestion, readReading, wordsOf } from './keepers.js';
import { settings } from './settings.js';

const MAX_BODY_BYTES = Math.ceil(settings.maxImageBytes / 3) * 4 + 1024;
/**
 * The longest picture of a keeper, in bytes: no JPEG of 720 by 720 pixels is
 * longer, and SigLIP 2's program reads no longer one. And the longest body
 * of a request that holds one.
 */
const MAX_KEEPER_BYTES = Math.min(settings.maxImageBytes, 4_194_304);
const MAX_KEEPER_BODY_BYTES = Math.ceil(MAX_KEEPER_BYTES / 3) * 4 + 1024;
/** The longest body of a request that holds no picture: a search's words, or the rows of a reading. */
const MAX_TEXT_BODY_BYTES = 1_048_576;
/** How often the model and SigLIP 2's program are looked after, in milliseconds. */
const LOOK_MS = 10_000;
/** SigLIP 2's numbers as they travel: 6,144 characters of base64, which are 4,608 bytes. */
const NUMBERS = /^[A-Za-z0-9+/]{6144}$/;
/** What a call to SigLIP 2's program returns for a picture that it does not take. */
const BAD_PICTURE = 'no picture that is taken';

let atOllama = 0;      // requests handed to Ollama and not answered yet: pictures to check, keepers and readings
let atSiglip = 0;      // searches' words handed to SigLIP 2's program and not answered yet
let ready = false;     // true while the last look found the model loaded and able to see pictures
let onCard = false;    // true while Ollama reports the whole model in the card's memory
let numbersReady = false;   // true while the last look found SigLIP 2's program answering

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

/** Reads a request's body as bytes; null when it is longer than `max`. */
async function readBody(req, max) {
  const pieces = [];
  let size = 0;
  for await (const piece of req) {
    size += piece.length;
    if (size > max) return null;
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/**
 * Reads a request's body as a JSON object of at most `max` bytes. When the
 * body is longer or is no JSON object, it answers 413 or 400 itself and
 * returns null.
 */
async function readObject(req, res, max) {
  const raw = await readBody(req, max);
  if (raw === null) {
    // The rest of the body is not read: the answer closes the connection,
    // so that what is still on its way cannot be taken for a next request.
    res.setHeader('connection', 'close');
    res.once('finish', () => req.destroy());
    send(res, 413, { error: 'too large' });
    return null;
  }
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    body = null;
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    send(res, 400, { error: 'bad request' });
    return null;
  }
  return body;
}

/** True for base64 (standard alphabet, whole groups of four) of 1..max bytes that begin as a JPEG does. */
function isJpegBase64(text, max) {
  if (typeof text !== 'string' || text.length < 4 || text.length % 4 !== 0 || text.length > Math.ceil(max / 3) * 4) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false;
  const head = Buffer.from(text.slice(0, 4), 'base64');
  return head[0] === 0xff && head[1] === 0xd8;
}

/** What went wrong with a call to a program on this machine, in a few words: no answer in time, or no answer at all. */
function noAnswer(err, ms) {
  return err.name === 'TimeoutError' ? `no answer in ${ms} ms` : `no answer (${err.cause?.code ?? err.name})`;
}

/**
 * One call to Ollama: a POST of `body`, or a GET when `body` is null.
 * Returns the answer when it is a JSON object with status 200, otherwise a
 * string saying what went wrong. The time limit covers the whole call, the
 * reading of the answer included.
 */
async function ollama(path, body, ms, signal) {
  let response;
  let answer;
  try {
    response = await fetch(`${settings.ollamaUrl}${path}`, {
      method: body === null ? 'GET' : 'POST',
      headers: body === null ? {} : { 'content-type': 'application/json' },
      body: body === null ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms),
    });
    const text = await response.text();
    try {
      answer = JSON.parse(text);
    } catch {
      answer = undefined;
    }
  } catch (err) {
    return noAnswer(err, ms);
  }
  const isObject = answer !== null && typeof answer === 'object' && !Array.isArray(answer);
  if (response.status !== 200) {
    // Ollama's own words for an error, as plain characters on one line.
    return `status ${response.status}${isObject && typeof answer.error === 'string' ? ` ${answer.error.replace(/[^\x20-\x7e]/g, '?').slice(0, 80)}` : ''}`;
  }
  return isObject ? answer : 'an answer that is no JSON object';
}

/**
 * One call to SigLIP 2's program: a GET when `body` is null, a POST of a
 * JPEG when it is bytes, a POST of JSON otherwise. Returns the answer when
 * it is a JSON object with status 200, BAD_PICTURE when the program does
 * not take the picture, otherwise a string saying what went wrong. Its own
 * words are not handed on. The time limit covers the whole call.
 */
async function siglip(path, body, ms, signal) {
  const picture = Buffer.isBuffer(body);
  let response;
  let answer;
  try {
    response = await fetch(`${settings.siglipUrl}${path}`, {
      method: body === null ? 'GET' : 'POST',
      headers: body === null ? {} : { 'content-type': picture ? 'image/jpeg' : 'application/json' },
      body: body === null ? undefined : (picture ? body : JSON.stringify(body)),
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms),
    });
    const text = await response.text();
    try {
      answer = JSON.parse(text);
    } catch {
      answer = undefined;
    }
  } catch (err) {
    return noAnswer(err, ms);
  }
  if (picture && (response.status === 400 || response.status === 413)) return BAD_PICTURE;
  if (response.status !== 200) return `status ${response.status}`;
  return answer !== null && typeof answer === 'object' && !Array.isArray(answer) ? answer : 'an answer that is no JSON object';
}

/** SigLIP 2's numbers out of its answer, or a string saying what went wrong. */
function numbersOf(answer) {
  if (typeof answer === 'string') return answer;
  return typeof answer.numbers === 'string' && NUMBERS.test(answer.numbers) ? { numbers: answer.numbers } : 'an answer without the 1,152 numbers';
}

/**
 * One look after the model: Ollama must say that the model can see
 * pictures, the model is loaded into the card and kept there (an empty
 * request with keep_alive -1, which costs Ollama a few milliseconds when
 * the model is loaded already), and Ollama is asked where the model is.
 * Returns a few words for the log; sets ready and onCard.
 *
 * Ollama gives each loaded model a size and how much of it is in the
 * card's memory (size_vram); the two are equal when all of it is there,
 * which is what `ollama ps` prints as 100% GPU.
 */
async function lookAfterTheModel() {
  const shown = await ollama('/api/show', { model: settings.model }, 10_000);
  if (typeof shown === 'string') return fail(`not loaded: ${shown}`);
  if (!Array.isArray(shown.capabilities) || !shown.capabilities.includes('vision')) return fail('NOT USED: Ollama does not say that it can see pictures');
  const loaded = await ollama('/api/generate', { model: settings.model, keep_alive: -1 }, 300_000);
  if (typeof loaded === 'string') return fail(`not loaded: ${loaded}`);
  const listed = await ollama('/api/ps', null, 5_000);
  const models = typeof listed === 'string' ? [] : listed.models;
  const model = Array.isArray(models) ? models.find((one) => one !== null && typeof one === 'object' && (one.name === settings.model || one.model === settings.model)) : undefined;
  ready = true;
  if (!model || !(model.size > 0)) {
    onCard = false;
    return 'loaded: Ollama does not say where';
  }
  onCard = model.size === model.size_vram;
  return onCard ? 'loaded: all of it on the card' : 'loaded: NOT all of it on the card';
}

function fail(words) {
  ready = false;
  onCard = false;
  return words;
}

let looking = false;
let lastWords = '';

/** Runs one look, never two at once, and logs its words when they differ from the look before. */
async function look() {
  if (looking) return;
  looking = true;
  try {
    const words = await lookAfterTheModel();
    if (words !== lastWords) console.log(`model ${settings.model} ${words}`);
    lastWords = words;
  } finally {
    looking = false;
  }
}

let lookingAtSiglip = false;
let lastSiglipWords = '';

/**
 * One look at SigLIP 2's program, never two at once: does it answer? Sets
 * numbersReady and logs the look's words when they differ from the look
 * before. It runs apart from the model's look, which can take as long as a
 * load of the model. SigLIP 2's program answers nothing while it works on a
 * picture, about a second, so the look waits five seconds. The look is for
 * GET /health and for the log: a request is sent to SigLIP 2's program
 * whatever the last look found, so that a program that has just come back
 * is used at once.
 */
async function lookAtSiglip() {
  if (lookingAtSiglip) return;
  lookingAtSiglip = true;
  try {
    const answer = await siglip('/health', null, 5_000);
    numbersReady = typeof answer !== 'string' && answer.status === 'ok';
    const words = numbersReady ? 'answers' : `does not answer: ${typeof answer === 'string' ? answer : 'an answer that does not say ok'}`;
    if (words !== lastSiglipWords) console.log(`SigLIP 2 at ${settings.siglipUrl} ${words}`);
    lastSiglipWords = words;
  } finally {
    lookingAtSiglip = false;
  }
}

/** The model's own time for an answer and the part of it that was a load, for a log line. */
function modelTimes(answer) {
  return `the model: ${Math.round((Number(answer.total_duration) || 0) / 1e6)} ms, of it load ${Math.round((Number(answer.load_duration) || 0) / 1e6)} ms`;
}

/**
 * What went wrong with a call to Ollama about a keeper or a reading, for a
 * log line. Ollama's own words for an error are left out: an error of its
 * could hold a word of the model's answer or of a row. Only the status
 * stays, and whether Ollama said that the request does not fit.
 */
function withoutWords(failure) {
  const status = /^status \d+/.exec(failure);
  if (status === null) return failure;
  return /context (length|size)|available context/i.test(failure) ? `${status[0]}, the request does not fit into the model's tokens` : status[0];
}

/** Why an answer of Ollama's ended, as plain letters for a log line. */
function doneReason(answer) {
  return String(answer.done_reason).replace(/[^a-z_]/g, '?').slice(0, 20);
}

/** POST /check-picture: one picture, the rules, and the model's pass or stop. */
async function checkPicture(req, res, started) {
  const body = await readObject(req, res, MAX_BODY_BYTES);
  if (body === null) return undefined;
  if (body.contentType !== 'image/jpeg' || !isJpegBase64(body.image, settings.maxImageBytes)) {
    return send(res, 400, { error: 'bad request' });
  }
  if (!ready) return send(res, 503, { error: 'model unavailable' });
  if (atOllama > settings.waiting) {
    console.log(`check busy: ${atOllama} requests at the model`);
    return send(res, 503, { error: 'busy' });
  }

  // A caller that goes away takes its picture with it: the request to Ollama is ended.
  const gone = new AbortController();
  res.once('close', () => { if (!res.writableEnded) gone.abort(); });
  atOllama += 1;
  let answer;
  try {
    answer = await ollama('/api/chat', question(body.image), settings.checkMs, gone.signal);
  } finally {
    atOllama -= 1;
  }
  const ms = Date.now() - started;
  if (gone.signal.aborted) {
    console.log(`check dropped: the caller went away after ${ms} ms`);
    return undefined;
  }
  if (typeof answer === 'string') {
    console.log(`check failed: ${answer}, in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  const verdict = readAnswer(answer);
  if (verdict === null) {
    console.log(`check failed: an answer that cannot be read (done_reason ${doneReason(answer)}), in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  console.log(`check ${verdict.verdict}${verdict.rule ? ` ${verdict.rule}` : ''} in ${ms} ms (${modelTimes(answer)})`);
  return send(res, 200, verdict);
}

/**
 * POST /describe-keeper: one keeper's picture, the model's tags and text
 * about it, and SigLIP 2's numbers of it. The model and SigLIP 2 work at
 * the same moment. The request waits for the model in the line of the
 * pictures that are checked. The rules of rules.txt are not asked.
 */
async function describeKeeper(req, res, started) {
  const body = await readObject(req, res, MAX_KEEPER_BODY_BYTES);
  if (body === null) return undefined;
  if (body.contentType !== 'image/jpeg' || !isJpegBase64(body.image, MAX_KEEPER_BYTES)) {
    return send(res, 400, { error: 'bad request' });
  }
  const picture = Buffer.from(body.image, 'base64');
  if (picture.length > MAX_KEEPER_BYTES) return send(res, 400, { error: 'bad request' });
  if (!ready) return send(res, 503, { error: 'model unavailable' });
  if (atOllama > settings.waiting) {
    console.log(`keeper busy: ${atOllama} requests at the model`);
    return send(res, 503, { error: 'busy' });
  }

  // A caller that goes away takes its picture with it. And when one of the
  // two calls fails, the other is not waited for. Either way both requests
  // are ended.
  const gone = new AbortController();
  const useless = new AbortController();
  const ended = AbortSignal.any([gone.signal, useless.signal]);
  res.once('close', () => { if (!res.writableEnded) gone.abort(); });
  let failedFirst = '';   // which of the two failed by itself: 'model' or 'numbers'
  const taken = (which, found) => {
    if (typeof found === 'string' && failedFirst === '') {
      failedFirst = which;
      useless.abort();
    }
    return found;
  };
  // The keeper counts as one of the requests at the model until Ollama has
  // answered, not until SigLIP 2's program has: a SigLIP 2 that is slow or
  // silent must not fill the line of the pictures that are checked.
  atOllama += 1;
  let numbersMs;
  const [answer, numbers] = await Promise.all([
    ollama('/api/chat', keeperQuestion(body.image), settings.keeperMs, ended)
      .finally(() => { atOllama -= 1; })
      .then((found) => taken('model', found)),
    siglip('/picture', picture, settings.keeperMs, ended).then((found) => {
      numbersMs = Date.now() - started;
      return taken('numbers', numbersOf(found));
    }),
  ]);
  const ms = Date.now() - started;
  if (gone.signal.aborted) {
    console.log(`keeper dropped: the caller went away after ${ms} ms`);
    return undefined;
  }
  if (numbers === BAD_PICTURE) {
    console.log(`keeper refused: no JPEG of at most 720 pixels a side that can be read, in ${ms} ms`);
    return send(res, 400, { error: 'bad request' });
  }
  if (failedFirst === 'numbers') {
    console.log(`keeper failed: SigLIP 2: ${numbers}, in ${ms} ms`);
    return send(res, 503, { error: 'numbers unavailable' });
  }
  if (failedFirst === 'model') {
    console.log(`keeper failed: ${withoutWords(answer)}, in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  const words = readKeeper(answer);
  if (words === null) {
    console.log(`keeper failed: an answer that is not in the form (done_reason ${doneReason(answer)}), in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  console.log(`keeper described in ${ms} ms (${modelTimes(answer)}; SigLIP 2: ${numbersMs} ms)`);
  return send(res, 200, { tags: words.tags, text: words.text, numbers: numbers.numbers });
}

/** POST /number-search-words: SigLIP 2's numbers of a search's words. The model is not asked. */
async function numberSearchWords(req, res, started) {
  const body = await readObject(req, res, MAX_TEXT_BODY_BYTES);
  if (body === null) return undefined;
  const words = wordsOf(body);
  if (words === null) return send(res, 400, { error: 'bad request' });
  if (atSiglip > settings.waiting) {
    console.log(`words busy: ${atSiglip} searches at SigLIP 2`);
    return send(res, 503, { error: 'busy' });
  }

  const gone = new AbortController();
  res.once('close', () => { if (!res.writableEnded) gone.abort(); });
  atSiglip += 1;
  let numbers;
  try {
    numbers = numbersOf(await siglip('/words', { words }, settings.wordsMs, gone.signal));
  } finally {
    atSiglip -= 1;
  }
  const ms = Date.now() - started;
  if (gone.signal.aborted) {
    console.log(`words dropped: the caller went away after ${ms} ms`);
    return undefined;
  }
  if (typeof numbers === 'string') {
    console.log(`words failed: SigLIP 2: ${numbers}, in ${ms} ms`);
    return send(res, 503, { error: 'numbers unavailable' });
  }
  console.log(`words numbered in ${ms} ms`);
  return send(res, 200, numbers);
}

/**
 * POST /read-keepers: the model reads what the rows of some keepers hold
 * and names the rows that fit a search's words. The request waits for the
 * model in the line of the pictures that are checked.
 */
async function readKeepers(req, res, started) {
  const body = await readObject(req, res, MAX_TEXT_BODY_BYTES);
  if (body === null) return undefined;
  const reading = readingOf(body);
  if (reading === null) return send(res, 400, { error: 'bad request' });
  if (!ready) return send(res, 503, { error: 'model unavailable' });
  if (atOllama > settings.waiting) {
    console.log(`reading busy: ${atOllama} requests at the model`);
    return send(res, 503, { error: 'busy' });
  }

  // A caller that goes away takes its rows with it: the request to Ollama is ended.
  const gone = new AbortController();
  res.once('close', () => { if (!res.writableEnded) gone.abort(); });
  atOllama += 1;
  let answer;
  try {
    answer = await ollama('/api/chat', readingQuestion(reading), settings.readMs, gone.signal);
  } finally {
    atOllama -= 1;
  }
  const ms = Date.now() - started;
  if (gone.signal.aborted) {
    console.log(`reading dropped: the caller went away after ${ms} ms`);
    return undefined;
  }
  if (typeof answer === 'string') {
    console.log(`reading failed: ${withoutWords(answer)}, in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  const fit = readReading(answer, reading.rows.length);
  if (fit === null) {
    console.log(`reading failed: an answer that is not in the form (done_reason ${doneReason(answer)}), in ${ms} ms`);
    return send(res, 503, { error: 'model unavailable' });
  }
  console.log(`reading of ${reading.rows.length} rows in ${ms} ms: ${fit.length} fit (${modelTimes(answer)})`);
  return send(res, 200, { fit });
}

/** The first word of a log line about a failure, by the route. */
const NAMES = { '/describe-keeper': 'keeper', '/number-search-words': 'words', '/read-keepers': 'reading' };

const server = http.createServer({ connectionsCheckingInterval: 1_000 }, async (req, res) => {
  const started = Date.now();
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return ready ? send(res, 200, { status: 'ok', model: settings.model, onCard, siglip: numbersReady }) : send(res, 503, { error: 'model unavailable' });
    }
    if (req.method === 'POST' && req.url === '/check-picture') return await checkPicture(req, res, started);
    if (req.method === 'POST' && req.url === '/describe-keeper') return await describeKeeper(req, res, started);
    if (req.method === 'POST' && req.url === '/number-search-words') return await numberSearchWords(req, res, started);
    if (req.method === 'POST' && req.url === '/read-keepers') return await readKeepers(req, res, started);
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    console.log(`${NAMES[req.url] ?? 'check'} failed: ${err.message}`);
    if (!res.headersSent) send(res, 500, { error: 'failed' });
    return undefined;
  }
});

// A caller that sends its request too slowly is cut off. Node looks at these
// two limits only as often as connectionsCheckingInterval says, which is set
// to a second above.
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.listen(settings.port, settings.host, () => {
  console.log(`aiserversoftware listening on ${settings.host}:${settings.port}; Ollama at ${settings.ollamaUrl}; model ${settings.model}; rules: ${settings.rules.map((rule) => rule.name).join(', ')}; ${settings.waiting} may wait, ${settings.checkMs} ms each; SigLIP 2 at ${settings.siglipUrl}; a keeper ${settings.keeperMs} ms, a search's words ${settings.wordsMs} ms, a reading ${settings.readMs} ms`);
  look();
  lookAtSiglip();
  setInterval(look, LOOK_MS).unref();
  setInterval(lookAtSiglip, LOOK_MS).unref();
});
