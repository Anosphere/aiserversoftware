// worker.js: one build, in a thread of its own.
//
// server.js starts this file once for each document, hands it the bytes of
// the request's body, and ends it when it takes too long or too much
// memory. It reads the request, builds the Word file (build.js), and hands
// back the answer as the bytes that go to the caller, with the numbers for
// the log's line. It writes nothing to the log itself.
//
//   workerData  { body: the bytes of the request's body }
//   message     { status, answer: the bytes of the answer's JSON,
//                 entries, pictures, bytes, leftOut, refused }
import { parentPort, workerData } from 'node:worker_threads';
import { build, requestOf } from './build.js';

/** How many bytes of the file are written as base64 at a time: a multiple of three, so that each piece's base64 stands by itself. */
const PIECE = 3 * 1_048_576;

function hand(status, body, numbers = {}) {
  const answer = new Uint8Array(Buffer.from(JSON.stringify(body), 'utf8'));
  parentPort.postMessage({ status, answer, ...numbers }, [answer.buffer]);
}

const request = requestOf(workerData.body);
// The body's bytes are let go: what the request says stands in `request`.
workerData.body = null;
if (request === null) hand(400, { error: 'bad request' });
else {
  const numbers = { entries: request.entries.length, pictures: request.pictures.size + request.entries.filter((one) => one.photo !== null).length };
  const built = await build(request);
  if (built.refused !== undefined) hand(400, { error: 'layout refused' }, { ...numbers, refused: built.refused });
  else {
    // The file as base64, inside the answer's JSON. It is written piece by
    // piece into the bytes that go to the caller, so that no text of the
    // file's whole length is made.
    const docx = Buffer.from(built.docx.buffer, built.docx.byteOffset, built.docx.byteLength);
    const answer = new Uint8Array(9 + Math.ceil(docx.length / 3) * 4 + 2);
    const out = Buffer.from(answer.buffer);
    let at = out.write('{"docx":"', 0, 'latin1');
    for (let from = 0; from < docx.length; from += PIECE) at += out.write(docx.toString('base64', from, Math.min(from + PIECE, docx.length)), at, 'latin1');
    out.write('"}', at, 'latin1');
    parentPort.postMessage({ status: 200, answer, ...numbers, bytes: docx.length, leftOut: built.leftOut }, [answer.buffer]);
  }
}
