// The settings, read once at the start. A wrong one stops the start.
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

function integer(name, fallback, min, max) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${value}"`);
  }
  return Number(value);
}

/** An IPv4 address to listen on. Never 0.0.0.0, which is every address of the machine. */
function address(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  if (!net.isIPv4(value) || value === '0.0.0.0') throw new Error(`${name} must be one IPv4 address of this machine, got "${value}"`);
  return value;
}

/** The address of a program on this same machine, Ollama, SigLIP 2's or the builder: plain HTTP on 127.0.0.1 and a port, nothing else. */
function localUrl(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') return fallback;
  const found = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{1,4})$/.exec(value.trim());
  if (found === null || Number(found[1]) > 65535) throw new Error(`${name} must be http://127.0.0.1:<port>, got "${value}"`);
  return value.trim();
}

/** The exact tag of the model. It has no default: a wrong model must never be asked by accident. */
function model(name) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') throw new Error(`Missing required setting: ${name}`);
  if (!/^[a-z0-9][a-z0-9._:-]{1,80}$/.test(value.trim())) throw new Error(`${name} is not a model's tag, got "${value}"`);
  return value.trim();
}

/** The most characters the rules' sentences may have together: about a third of the model's 4,096 tokens. */
const RULES_MAX_CHARS = 6000;

/** Every kind of line end: CR LF, LF, CR, and the two separators of Unicode, 2028 and 2029 (written by their numbers, so that no tool can turn an escape into the character itself). */
const LINE_ENDS = new RegExp(`\\r\\n|[\\n\\r${String.fromCharCode(0x2028, 0x2029)}]`);

/**
 * The rules file: one rule a line, `name: sentence`. Returns
 * [{ name, sentence }], at least one. A line that begins with # is a note.
 * Lines are told apart at every kind of line end, so that a note cannot
 * swallow the rule after it.
 */
export function readRules(path) {
  const rules = [];
  for (const line of readFileSync(path, 'utf8').split(LINE_ENDS)) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    const found = /^([a-z]{2,20}): (\S.*)$/.exec(line.trim());
    if (found === null) throw new Error(`a line of the rules file is not "name: sentence": "${line.slice(0, 40)}"`);
    if (found[1] === 'none' || rules.some((rule) => rule.name === found[1])) throw new Error(`the rules file names "${found[1]}" twice or uses the name none`);
    rules.push({ name: found[1], sentence: found[2] });
  }
  if (rules.length === 0) throw new Error('the rules file holds no rule');
  const chars = rules.reduce((sum, rule) => sum + rule.name.length + rule.sentence.length, 0);
  if (chars > RULES_MAX_CHARS) throw new Error(`the rules are ${chars} characters long, more than ${RULES_MAX_CHARS}`);
  return Object.freeze(rules);
}

export const settings = Object.freeze({
  // Where the program listens: on the server its private address.
  host: address('LISTEN_HOST', '127.0.0.1'),
  port: integer('PORT', 8443, 1, 65535),
  // Ollama on this same machine, and the exact tag of the model.
  ollamaUrl: localUrl('OLLAMA_URL', 'http://127.0.0.1:11434'),
  model: model('OLLAMA_MODEL'),
  // SigLIP 2's program on this same machine, which makes the numbers of a
  // keeper's picture and of a search's words.
  siglipUrl: localUrl('SIGLIP_URL', 'http://127.0.0.1:8444'),
  // The largest picture it takes, how many requests may wait for the model
  // (pictures to check, keepers and readings wait in one line), and how
  // long the model gets for one picture to check, its wait included, in
  // milliseconds. A picture that waits behind WAITING others must still be
  // answered inside CHECK_MS, so the two are set together.
  maxImageBytes: integer('MAX_IMAGE_BYTES', 10_485_760, 1, 104_857_600),
  waiting: integer('WAITING', 6, 1, 500),
  checkMs: integer('CHECK_MS', 12_000, 500, 600_000),
  // How long the three kinds of work on keepers get, in milliseconds: the
  // model's text and SigLIP 2's numbers for one keeper, SigLIP 2's numbers
  // for a search's words, and the model's reading of keepers' rows. A
  // keeper and a reading wait for the model in the line of the pictures
  // that are checked, and that wait is inside their time.
  keeperMs: integer('KEEPER_MS', 8_000, 500, 600_000),
  wordsMs: integer('WORDS_MS', 3_000, 100, 600_000),
  readMs: integer('READ_MS', 8_000, 500, 600_000),
  // The builder on this same machine (documents/), which checks the layout
  // of a document and builds a document's Word file. How many requests may
  // wait for it while it works on one, and how long it gets for a check
  // and for a build, the wait included, in milliseconds. The builder ends
  // a build of its own after ten seconds, so BUILD_MS leaves the rest for
  // the wait.
  documentsUrl: localUrl('DOCUMENTS_URL', 'http://127.0.0.1:8445'),
  documentsWaiting: integer('DOCUMENTS_WAITING', 4, 1, 500),
  checkLayoutMs: integer('CHECK_LAYOUT_MS', 5_000, 100, 600_000),
  buildMs: integer('BUILD_MS', 15_000, 500, 600_000),
  rules: readRules(process.env.RULES_FILE || fileURLToPath(new URL('../rules.txt', import.meta.url))),
});
