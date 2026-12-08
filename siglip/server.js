// siglip: SigLIP 2 (the model siglip2-so400m-patch14-384) on this machine's
// processor. It makes the numbers of one picture or of a few words: 1,152
// numbers, brought to the length one. A picture is close to a few words when
// the sum of the 1,152 products of their numbers is large.
//
//   POST /picture   body: the bytes of one JPEG of at most 720 pixels a side
//   POST /words     body { words }   a text of 1 to 1,000 characters
//   200 { numbers }                  the base64 of 4,608 bytes: the 1,152 numbers, 32 bits each, the low byte first
//   400 { error: "bad picture" }     no JPEG that can be read, or more than 720 pixels a side
//   400 { error: "bad request" }    404 { error: "not found" }    413 { error: "too large" }
//   GET /health     200 { status: "ok" }
//
// It listens on 127.0.0.1 alone, and its only caller is the program of src/
// on the same machine. It works on one picture or one text at a time. It
// keeps no picture and no words, and no word of either goes into its log.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';

/** The model's picture: 384 by 384 pixels. */
const SIDE = 384;
/** The model's text: 64 tokens, filled up with the token 0. */
const TOKENS = 64;
/** How many numbers the model makes of a picture or of a text. */
const NUMBERS = 1152;
/** The most pixels a side of a picture that is taken. */
const MAX_SIDE = 720;
/** The longest text that is taken, in characters. The model reads its first 64 tokens. */
const MAX_WORDS_CHARS = 1000;
/**
 * The longest bodies that are read: no JPEG of 720 by 720 pixels is longer,
 * and no text of 1,000 characters. The program of src/ sends no longer
 * picture: it holds a keeper's picture against the same number.
 */
const MAX_PICTURE_BYTES = 4_194_304;
const MAX_WORDS_BYTES = 16_384;

/**
 * Where the program listens: 127.0.0.1 and a port, read from the setting
 * that tells the program of src/ where to ask. No other address is taken.
 * The setting moves a program only when that program is given it: on ai1
 * neither is, and both take port 8444.
 */
function port() {
  const value = (process.env.SIGLIP_URL ?? '').trim();
  if (value === '') return 8444;
  const found = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{1,4})$/.exec(value);
  if (found === null || Number(found[1]) > 65535) throw new Error(`SIGLIP_URL must be http://127.0.0.1:<port>, got "${value}"`);
  return Number(found[1]);
}

/** The folder with the model's four files, which scripts/install-siglip.sh fetches and checks. */
const MODEL_DIR = process.env.SIGLIP_MODEL_DIR || '/opt/aiserver/siglip-model';

// The one decoder that may be used: a JPEG from memory. Every other decoder
// of the library stays blocked, and nothing of a picture is kept for the next.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpegBuffer'] });
sharp.cache(false);

let listenPort;
let tokenizer;
let pictureHalf;
let textHalf;
const loading = Date.now();
try {
  listenPort = port();
  // The library takes the tokenizer's own settings file as its second
  // argument. For this model it reads none of those settings when it cuts a
  // text into tokens, so the file is not fetched and the settings are empty.
  tokenizer = new Tokenizer(JSON.parse(readFileSync(`${MODEL_DIR}/tokenizer.json`, 'utf8')), {});
  if (typeof tokenizer.model?.clear_cache !== 'function') throw new Error('the library that cuts a text into tokens has no way to throw away what it kept');
  // The model runs on the processor, with as many threads as the library picks.
  const how = { executionProviders: ['cpu'], graphOptimizationLevel: 'all' };
  pictureHalf = await ort.InferenceSession.create(`${MODEL_DIR}/onnx/vision_model.onnx`, how);
  // The text half reads its numbers from the file text_model.onnx_data beside it.
  textHalf = await ort.InferenceSession.create(`${MODEL_DIR}/onnx/text_model.onnx`, how);
  if (!pictureHalf.inputNames.includes('pixel_values') || !pictureHalf.outputNames.includes('pooler_output')) throw new Error('the picture half of the model has other names than pixel_values and pooler_output');
  if (!textHalf.inputNames.includes('input_ids') || !textHalf.outputNames.includes('pooler_output')) throw new Error('the text half of the model has other names than input_ids and pooler_output');
} catch (err) {
  console.error(`siglip cannot start: ${err.message}`);
  process.exit(1);
}

/** The model's numbers brought to the length one, as base64 of their bytes, the low byte first. */
function pack(values) {
  if (values.length !== NUMBERS) throw new Error(`the model gave ${values.length} numbers`);
  let sum = 0;
  for (let i = 0; i < NUMBERS; i += 1) sum += values[i] * values[i];
  if (!(sum > 0) || !Number.isFinite(sum)) throw new Error('the model gave no numbers that can be used');
  const k = 1 / Math.sqrt(sum);
  const out = Buffer.alloc(NUMBERS * 4);
  for (let i = 0; i < NUMBERS; i += 1) out.writeFloatLE(values[i] * k, i * 4);
  return out.toString('base64');
}

/**
 * A JPEG as the model's picture: scaled to 384 by 384 with no regard to its
 * shape, each colour from -1 to 1, the three colours one after the other.
 * Returns null for bytes that are no JPEG that can be read, and for a
 * picture of more than 720 pixels a side.
 */
async function pixels(jpeg) {
  let data;
  try {
    // failOn 'warning' refuses a file that is damaged in any way.
    // limitInputPixels stops a file whose header names a huge picture before
    // a pixel is decoded.
    const picture = sharp(jpeg, { failOn: 'warning', limitInputPixels: MAX_SIDE * MAX_SIDE, pages: 1, animated: false, sequentialRead: true });
    const about = await picture.metadata();
    if (about.format !== 'jpeg' || !(about.width >= 1 && about.width <= MAX_SIDE && about.height >= 1 && about.height <= MAX_SIDE)) return null;
    const drawn = await picture
      .resize(SIDE, SIDE, { fit: 'fill', kernel: 'linear' })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (drawn.info.width !== SIDE || drawn.info.height !== SIDE || drawn.info.channels !== 3) return null;
    data = drawn.data;
  } catch {
    // The decoder's own words are not handed on: they can hold text from the file.
    return null;
  }
  const plane = SIDE * SIDE;
  const out = new Float32Array(3 * plane);
  for (let p = 0; p < plane; p += 1) {
    out[p] = data[p * 3] / 127.5 - 1;
    out[plane + p] = data[p * 3 + 1] / 127.5 - 1;
    out[2 * plane + p] = data[p * 3 + 2] / 127.5 - 1;
  }
  return out;
}

/** The numbers of one picture, or null when the bytes are no picture that is taken. */
async function pictureNumbers(jpeg) {
  const input = await pixels(jpeg);
  if (input === null) return null;
  const result = await pictureHalf.run({ pixel_values: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) });
  return pack(result.pooler_output.data);
}

/**
 * The numbers of a text. The text is made lower case here, because the
 * library does not do it; its tokens end with the end token, and a text of
 * more than 64 tokens keeps its first 63 and the end token.
 *
 * The library keeps every piece of text that it has cut, to cut it faster
 * the next time, and for this model a whole text is one piece. So what it
 * kept is thrown away after each text: no words stay in this program.
 */
async function wordsNumbers(words) {
  let ids;
  try {
    ids = [...tokenizer.encode(words.toLowerCase()).ids];
  } finally {
    tokenizer.model.clear_cache();
  }
  const cut = ids.length > TOKENS ? [...ids.slice(0, TOKENS - 1), ids[ids.length - 1]] : ids;
  const input = new BigInt64Array(TOKENS);
  for (let i = 0; i < cut.length; i += 1) input[i] = BigInt(cut[i]);
  const result = await textHalf.run({ input_ids: new ort.Tensor('int64', input, [1, TOKENS]) });
  return pack(result.pooler_output.data);
}

// The model works on one thing at a time. The library runs the model on
// this program's own thread, so while it works on a picture, about a second,
// the program answers nothing, not even GET /health. What came in the
// meantime waits in two rows, and a text is taken before a waiting picture:
// a search's words take a tenth of a second, and a person waits for them.
const waitingWords = [];
const waitingPictures = [];
let working = false;

/** Puts a job into a row and returns what it gives, once its turn has come and it has run. */
function inRow(row, job) {
  return new Promise((resolve, reject) => {
    row.push({ job, resolve, reject });
    takeNext();
  });
}

async function takeNext() {
  if (working) return;
  working = true;
  // A request that came while the model worked has not been read yet: the
  // program's thread was busy. Three turns of the program's loop pass
  // before the next job is picked: a new connection is taken in the first,
  // and its request is read in the second. So a text that came in that
  // time is taken before the pictures that wait.
  for (let turn = 0; turn < 3; turn += 1) await new Promise((done) => { setImmediate(done); });
  const one = waitingWords.shift() ?? waitingPictures.shift();
  if (one === undefined) {
    working = false;
    return;
  }
  try {
    one.resolve(await one.job());
  } catch (err) {
    one.reject(err);
  } finally {
    working = false;
    takeNext();
  }
}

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

/** The text of a /words request, or null when the body does not hold one of 1 to 1,000 characters. */
function wordsOf(raw) {
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return null;
  }
  if (body === null || typeof body !== 'object' || typeof body.words !== 'string') return null;
  const { words } = body;
  if (words.trim() === '' || words.length > MAX_WORDS_CHARS * 2 || [...words].length > MAX_WORDS_CHARS) return null;
  return words;
}

const server = http.createServer({ connectionsCheckingInterval: 1_000 }, async (req, res) => {
  const picture = req.url === '/picture';
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok' });
    if (req.method !== 'POST' || (!picture && req.url !== '/words')) return send(res, 404, { error: 'not found' });
    const raw = await readBody(req, picture ? MAX_PICTURE_BYTES : MAX_WORDS_BYTES);
    if (raw === null) {
      // The rest of the body is not read: the answer closes the connection,
      // so that what is still on its way cannot be taken for a next request.
      res.setHeader('connection', 'close');
      res.once('finish', () => req.destroy());
      return send(res, 413, { error: 'too large' });
    }
    // A caller that goes away while its request waits in its row is not worked for.
    let gone = false;
    res.once('close', () => { if (!res.writableEnded) gone = true; });
    let numbers;
    if (picture) {
      numbers = await inRow(waitingPictures, () => (gone ? undefined : pictureNumbers(raw)));
      if (numbers === null) return send(res, 400, { error: 'bad picture' });
    } else {
      const words = wordsOf(raw);
      if (words === null) return send(res, 400, { error: 'bad request' });
      numbers = await inRow(waitingWords, () => (gone ? undefined : wordsNumbers(words)));
    }
    if (numbers === undefined || gone) return undefined;
    return send(res, 200, { numbers });
  } catch (err) {
    // The line names the kind of failure. For a picture the model's own
    // words are added, which hold nothing of the picture; for a text only
    // the failure's name, because a tokenizer's words could hold the text.
    console.log(picture ? `picture failed: ${String(err.message).replace(/[^\x20-\x7e]/g, '?').slice(0, 160)}` : `words failed: ${err.name}`);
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
  console.log(`siglip listening on 127.0.0.1:${listenPort}; the model of ${MODEL_DIR} loaded in ${Date.now() - loading} ms`);
});
