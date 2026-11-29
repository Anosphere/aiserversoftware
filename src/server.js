// aiserversoftware: asks the model on this machine whether a picture breaks a rule.
//
//   POST /check-picture   body { contentType: "image/jpeg", image }   image is base64
//   200 { verdict: "pass" }
//   200 { verdict: "stop", rule }       rule is the name of one of the rules of rules.txt
//   503 { error: "busy" }               too many pictures wait
//   503 { error: "model unavailable" }  Ollama gave no answer that can be read, in time
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }
//   GET /health   200 { status: "ok", model, onCard }   or 503 { error: "model unavailable" }
//                 onCard says whether Ollama reports the whole model in the card's memory
//
// It keeps no picture and knows nothing of who sent one. It talks to
// Ollama on 127.0.0.1 and to nothing else.
import http from 'node:http';
import { question, readAnswer } from './judge.js';
import { settings } from './settings.js';

const MAX_BODY_BYTES = Math.ceil(settings.maxImageBytes / 3) * 4 + 1024;
/** How often the model is looked after, in milliseconds. */
const LOOK_MS = 10_000;

let atOllama = 0;      // pictures handed to Ollama and not answered yet
let ready = false;     // true while the last look found the model loaded and able to see pictures
let onCard = false;    // true while Ollama reports the whole model in the card's memory

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

/** Reads a request's body as bytes; null when it is longer than the limit. */
async function readBody(req) {
  const pieces = [];
  let size = 0;
  for await (const piece of req) {
    size += piece.length;
    if (size > MAX_BODY_BYTES) return null;
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** True for base64 (standard alphabet, whole groups of four) of 1..max bytes that begin as a JPEG does. */
function isJpegBase64(text, max) {
  if (typeof text !== 'string' || text.length < 4 || text.length % 4 !== 0 || text.length > Math.ceil(max / 3) * 4) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false;
  const head = Buffer.from(text.slice(0, 4), 'base64');
  return head[0] === 0xff && head[1] === 0xd8;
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
    return err.name === 'TimeoutError' ? `no answer in ${ms} ms` : `no answer (${err.cause?.code ?? err.name})`;
  }
  const isObject = answer !== null && typeof answer === 'object' && !Array.isArray(answer);
  if (response.status !== 200) {
    // Ollama's own words for an error, as plain characters on one line.
    return `status ${response.status}${isObject && typeof answer.error === 'string' ? ` ${answer.error.replace(/[^\x20-\x7e]/g, '?').slice(0, 80)}` : ''}`;
  }
  return isObject ? answer : 'an answer that is no JSON object';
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

const server = http.createServer({ connectionsCheckingInterval: 1_000 }, async (req, res) => {
  const started = Date.now();
  try {
    if (req.method === 'GET' && req.url === '/health') {
      return ready ? send(res, 200, { status: 'ok', model: settings.model, onCard }) : send(res, 503, { error: 'model unavailable' });
    }
    if (req.method !== 'POST' || req.url !== '/check-picture') return send(res, 404, { error: 'not found' });
    const raw = await readBody(req);
    if (raw === null) {
      // The rest of the body is not read: the answer closes the connection,
      // so that what is still on its way cannot be taken for a next request.
      res.setHeader('connection', 'close');
      res.once('finish', () => req.destroy());
      return send(res, 413, { error: 'too large' });
    }
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      body = null;
    }
    if (body === null || typeof body !== 'object' || body.contentType !== 'image/jpeg' || !isJpegBase64(body.image, settings.maxImageBytes)) {
      return send(res, 400, { error: 'bad request' });
    }
    if (!ready) return send(res, 503, { error: 'model unavailable' });
    if (atOllama > settings.waiting) {
      console.log(`check busy: ${atOllama} pictures at the model`);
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
      console.log(`check failed: an answer that cannot be read (done_reason ${String(answer.done_reason).replace(/[^a-z_]/g, '?').slice(0, 20)}), in ${ms} ms`);
      return send(res, 503, { error: 'model unavailable' });
    }
    console.log(`check ${verdict.verdict}${verdict.rule ? ` ${verdict.rule}` : ''} in ${ms} ms (the model: ${Math.round((Number(answer.total_duration) || 0) / 1e6)} ms, of it load ${Math.round((Number(answer.load_duration) || 0) / 1e6)} ms)`);
    return send(res, 200, verdict);
  } catch (err) {
    console.log(`check failed: ${err.message}`);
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
  console.log(`aiserversoftware listening on ${settings.host}:${settings.port}; Ollama at ${settings.ollamaUrl}; model ${settings.model}; rules: ${settings.rules.map((rule) => rule.name).join(', ')}; ${settings.waiting} may wait, ${settings.checkMs} ms each`);
  look();
  setInterval(look, LOOK_MS).unref();
});
