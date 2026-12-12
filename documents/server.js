// documents: the builder. It checks the layout of a document, and it
// builds a document's Word file from its layout and its content. A layout
// is HTML and CSS that a model wrote; check.js says what one may hold.
//
//   POST /check-layout     body { html, css, boxes: [name], lists: [name], fields: [{ name, kind }], pictures: [name] }
//   200 { ok: true, problems: [] }                  the layout is taken
//   200 { ok: false, problems: [a sentence, ...] }  each sentence says one thing that is wrong, and where
//
//   POST /build-document   body { html, css, boxes, list, entries, sums, count, pictures }   (build.js has the form)
//   200 { docx }                     the Word file, as base64
//   400 { error: "layout refused" }  the layout does not pass the check
//   503 { error: "build ended" }     the build took too long or too much memory, and was ended
//
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }    500 { error: "failed" }
//   GET /health   200 { status: "ok" }
//
// It listens on 127.0.0.1 alone, and its only caller is the program of
// src/ on the same machine. It builds one document at a time, each in a
// thread of its own (worker.js), which it ends after ten seconds: the
// others wait. A check runs at once, in this file's own thread, so the
// program answers GET /health and a check while a build runs. It keeps no
// layout, no text and no picture, and its log gets one line a request,
// with numbers alone.
import http from 'node:http';
import { Worker } from 'node:worker_threads';
import { check, namesOf } from './check.js';

/** The longest bodies that are read: a layout with the tool's names, and a document with its pictures as base64. */
const MAX_CHECK_BODY_BYTES = 131_072;
const MAX_BUILD_BODY_BYTES = 33_554_432;
/**
 * How long one build may work, in milliseconds, and how much memory its
 * thread may take for what it makes, in megabytes. The largest layouts
 * that the check takes built in about a second and needed up to 200 MB.
 */
const BUILD_WORK_MS = 10_000;
const BUILD_HEAP_MB = 384;

/**
 * Where the program listens: 127.0.0.1 and a port, read from the setting
 * that tells the program of src/ where to ask. No other address is taken.
 * The setting moves a program only when that program is given it: on ai1
 * neither is, and both take port 8445.
 */
function port() {
  const value = (process.env.DOCUMENTS_URL ?? '').trim();
  if (value === '') return 8445;
  const found = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{1,4})$/.exec(value);
  if (found === null || Number(found[1]) > 65535) throw new Error(`DOCUMENTS_URL must be http://127.0.0.1:<port>, got "${value}"`);
  return Number(found[1]);
}

let listenPort;
try {
  listenPort = port();
} catch (err) {
  console.error(`documents cannot start: ${err.message}`);
  process.exit(1);
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

/** Reads a request's body as bytes of its own, which can be handed to a thread; null when it is longer than `max`. */
async function readBody(req, max) {
  const pieces = [];
  let size = 0;
  for await (const piece of req) {
    size += piece.length;
    if (size > max) return null;
    pieces.push(piece);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const piece of pieces) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}

/** The answer to a body that is too long. The rest of the body is not read: the answer closes the connection, so that what is still on its way cannot be taken for a next request. */
function tooLarge(req, res) {
  res.setHeader('connection', 'close');
  res.once('finish', () => req.destroy());
  return send(res, 413, { error: 'too large' });
}

/** POST /check-layout: one layout and the tool's names, and the problems of the layout. */
async function checkLayout(req, res, started) {
  const raw = await readBody(req, MAX_CHECK_BODY_BYTES);
  if (raw === null) {
    console.log(`check refused: a body of more than ${MAX_CHECK_BODY_BYTES} bytes`);
    return tooLarge(req, res);
  }
  let body;
  try {
    body = JSON.parse(Buffer.from(raw.buffer).toString('utf8'));
  } catch {
    body = null;
  }
  const names = body !== null && typeof body === 'object' && !Array.isArray(body) && typeof body.html === 'string' && typeof body.css === 'string' ? namesOf(body) : null;
  if (names === null) {
    console.log(`check refused: a request that is not in its form, ${raw.length} bytes`);
    return send(res, 400, { error: 'bad request' });
  }
  const problems = check({ html: body.html, css: body.css, names });
  console.log(`check ${problems.length === 0 ? 'yes' : `no, ${problems.length} problems`}: ${Buffer.byteLength(body.html)} bytes of HTML, ${Buffer.byteLength(body.css)} of CSS, in ${Date.now() - started} ms`);
  return send(res, 200, { ok: problems.length === 0, problems });
}

/**
 * One build in a thread of its own. It gives back what the thread handed
 * over, or why it handed nothing over: 'time', 'memory', 'gone' (the thread
 * was ended from outside) or the name of what went wrong in it. It gives
 * back only when the thread has ended, so two builds never run at once.
 */
function oneBuild(body, onStart) {
  return new Promise((resolve) => {
    const thread = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: { body },
      transferList: [body.buffer],
      resourceLimits: { maxOldGenerationSizeMb: BUILD_HEAP_MB },
    });
    onStart(thread);
    let handed = null;
    let why = 'gone';
    const timer = setTimeout(() => {
      why = 'time';
      thread.terminate();
    }, BUILD_WORK_MS);
    thread.once('message', (message) => { handed = message; });
    thread.once('error', (err) => { why = err?.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'memory' : String(err?.name).replace(/[^A-Za-z]/g, '?').slice(0, 40); });
    thread.once('exit', () => {
      clearTimeout(timer);
      resolve(handed ?? why);
    });
  });
}

/** The build that runs or waits last: the next one starts when it has ended. */
let last = Promise.resolve();

/** POST /build-document: one document, and its Word file. */
async function buildDocument(req, res, started) {
  const body = await readBody(req, MAX_BUILD_BODY_BYTES);
  if (body === null) {
    console.log(`build refused: a body of more than ${MAX_BUILD_BODY_BYTES} bytes`);
    return tooLarge(req, res);
  }
  const bodyBytes = body.length;
  // A caller that goes away is not built for: its build does not start, or is ended.
  let gone = false;
  let goneMs = 0;
  let thread = null;
  res.once('close', () => {
    if (res.writableEnded) return;
    gone = true;
    goneMs = Date.now() - started;
    if (thread !== null) thread.terminate();
  });
  const before = last;
  let ended;
  last = new Promise((resolve) => { ended = resolve; });
  await before;
  let outcome;
  try {
    outcome = gone ? 'gone' : await oneBuild(body, (one) => { thread = one; });
  } finally {
    ended();
  }
  const ms = Date.now() - started;
  if (gone) {
    console.log(`build dropped: the caller went away after ${goneMs} ms`);
    return undefined;
  }
  if (typeof outcome === 'string') {
    if (outcome === 'time' || outcome === 'memory') {
      console.log(`build ended: more than ${outcome === 'time' ? `${BUILD_WORK_MS} ms of work` : `${BUILD_HEAP_MB} MB of memory`}, a request of ${bodyBytes} bytes, in ${ms} ms`);
      return send(res, 503, { error: 'build ended' });
    }
    console.log(`build failed: ${outcome}, a request of ${bodyBytes} bytes, in ${ms} ms`);
    return send(res, 500, { error: 'failed' });
  }
  if (outcome.status === 200) console.log(`built: ${outcome.entries} entries, ${outcome.pictures} pictures, ${outcome.bytes} bytes, in ${ms} ms${outcome.leftOut > 0 ? `; the package left out ${outcome.leftOut}` : ''}`);
  else if (outcome.refused !== undefined) console.log(`build refused: the layout does not pass the check (${outcome.refused} problems), ${outcome.entries} entries, ${outcome.pictures} pictures, in ${ms} ms`);
  else console.log(`build refused: a request that is not in its form, ${bodyBytes} bytes, in ${ms} ms`);
  res.writeHead(outcome.status, { 'content-type': 'application/json', 'content-length': outcome.answer.length });
  res.end(outcome.answer);
  return undefined;
}

const server = http.createServer({ connectionsCheckingInterval: 1_000 }, async (req, res) => {
  const started = Date.now();
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok' });
    if (req.method === 'POST' && req.url === '/check-layout') return await checkLayout(req, res, started);
    if (req.method === 'POST' && req.url === '/build-document') return await buildDocument(req, res, started);
    return send(res, 404, { error: 'not found' });
  } catch (err) {
    // The line names the kind of failure alone: a failure's own words could hold a word of a layout or of a document.
    console.log(`${req.url === '/build-document' ? 'build' : 'check'} failed: ${String(err?.name).replace(/[^A-Za-z]/g, '?').slice(0, 40)}`);
    if (!res.headersSent) send(res, 500, { error: 'failed' });
    return undefined;
  }
});

// A caller that sends its request too slowly is cut off. Node looks at these
// two limits only as often as connectionsCheckingInterval says, which is set
// to a second above.
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.listen(listenPort, '127.0.0.1', () => {
  console.log(`documents listening on 127.0.0.1:${listenPort}; a build ${BUILD_WORK_MS} ms and ${BUILD_HEAP_MB} MB at the most`);
});
