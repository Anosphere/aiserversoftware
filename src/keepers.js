// Keepers: the two questions to the model and the reading of its answers.
//
// A keeper is a photo that a member keeps for a long time. When one is
// stored, the model writes a few tags and a short text about it. At a
// search, the model reads what the rows of some keepers hold (the member's
// own tags, the model's tags, the model's text) and names the rows that fit
// what is looked for. The rules of rules.txt are not asked here.
import { settings } from './settings.js';

/** The form in which the model's words about a keeper are taken: 1 to 12 tags of 1 to 60 characters, a text of 1 to 1,000. */
const TAGS_MAX = 12;
const TAG_MAX_CHARS = 60;
const TEXT_MAX_CHARS = 1000;
/** The bounds of a reading: what is looked for, the tags the search names, the rows, and a member's own tags in a row. */
const ROWS_MAX = 35;
const WORDS_MAX_CHARS = 1000;
const NAMED_TAGS_MAX = 20;
const MEMBER_TAGS_MAX = 10;
const MEMBER_TAG_MAX_CHARS = 40;
/** The most tokens of an answer: a keeper's tags and text, and a reading's list of 35 numbers. */
const KEEPER_TOKENS = 220;
const READ_TOKENS = 200;

/** What the model is asked about one keeper's picture. */
export const KEEPER_SYSTEM = `You describe one photo that a person keeps in their own photo archive, so that they can find it again later with a search. Answer in English.

"tags": 3 to 8 short lower-case words or two-word phrases for what is in the photo: the main things, the kind of place, what is happening, and for a paper the kind of paper.

"text": one or two sentences that say what the photo shows. If the photo shows writing that matters, as on a receipt, a ticket, a sign, a menu, a label or a document, say what kind of paper it is and copy its important words and numbers as they are written: the name of the shop or office, the date, the total.

Say only what can be seen. Do not guess who a person is.`;

/** The form Ollama forces a keeper's answer into. */
export const KEEPER_FORMAT = {
  type: 'object',
  properties: {
    tags: { type: 'array', items: { type: 'string' } },
    text: { type: 'string' },
  },
  required: ['tags', 'text'],
  additionalProperties: false,
};

/**
 * What the model is asked when it reads the rows of some keepers. A member's
 * own tags count as facts: a keeper whose own tag says what is looked for
 * fits also when the model's own text about it does not say the thing.
 */
export const READ_SYSTEM = `A person searches their own photo archive. You get what they are looking for and a numbered list of their photos. For each photo you get the person's own tags, and the tags and the description that were written when the photo was stored.

Name the photos that fit what the person is looking for, the best first, by their numbers. A photo fits when its tags or its description show that it has what is looked for. The person's own tags are facts about the photo: a photo whose own tag says what is looked for fits, whatever the description says. Leave out every photo that does not fit. If none fits, answer with an empty list.`;

/** The form Ollama forces a reading's answer into. */
export const READ_FORMAT = {
  type: 'object',
  properties: { fit: { type: 'array', items: { type: 'integer' } } },
  required: ['fit'],
  additionalProperties: false,
};

/** True for a text of 1 to `max` characters. */
function isText(value, max) {
  return typeof value === 'string' && value.length >= 1 && value.length <= max * 2 && [...value].length <= max;
}

/** True for a text of 1 to `max` characters that holds more than spaces. */
function saysSomething(value, max) {
  return isText(value, max) && value.trim() !== '';
}

/** True for a list of `min` to `max` things, each of which `fits`. */
function isList(value, min, max, fits) {
  return Array.isArray(value) && value.length >= min && value.length <= max && value.every(fits);
}

/** True for an object that holds exactly the fields `names`. */
function hasOnly(value, names) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === names.length && names.every((name) => keys.includes(name));
}

/**
 * What both requests to Ollama share. truncate and shift, both false, tell
 * Ollama not to shorten a request: one that does not fit into the model's
 * tokens is then refused by Ollama, and an answer that would run past them
 * ends as a cut answer. So no answer ever comes from a request of which the
 * model saw only a part. Neither field makes Ollama load the model anew. A
 * request never names num_ctx, which would.
 */
function request(tokens, format, messages) {
  return {
    model: settings.model,
    stream: false,
    think: false,
    keep_alive: -1,
    truncate: false,
    shift: false,
    options: { temperature: 0, num_predict: tokens },
    format,
    messages,
  };
}

/** The text of an answer that Ollama ended by itself, parsed; undefined for a cut answer and for one that is no JSON. */
function parsed(answer) {
  if (answer === null || typeof answer !== 'object' || answer.done !== true || answer.done_reason !== 'stop') return undefined;
  if (typeof answer.message?.content !== 'string') return undefined;
  try {
    return JSON.parse(answer.message.content);
  } catch {
    return undefined;
  }
}

/** The body of the one request to Ollama for one keeper's picture (base64 of a JPEG). */
export function keeperQuestion(imageBase64) {
  return request(KEEPER_TOKENS, KEEPER_FORMAT, [
    { role: 'system', content: KEEPER_SYSTEM },
    { role: 'user', content: 'Describe this photo.', images: [imageBase64] },
  ]);
}

/**
 * Reads Ollama's answer about one keeper. Returns { tags, text }, or null
 * when the answer cannot be taken: a cut answer, no JSON, a third field, no
 * tag or more than 12, a tag of more than 60 characters or of spaces alone,
 * no text, a text of more than 1,000 characters or of spaces alone. The
 * words themselves are taken as they are.
 */
export function readKeeper(answer) {
  const found = parsed(answer);
  if (!hasOnly(found, ['tags', 'text']) || !isList(found.tags, 1, TAGS_MAX, (tag) => saysSomething(tag, TAG_MAX_CHARS)) || !saysSomething(found.text, TEXT_MAX_CHARS)) return null;
  return { tags: found.tags, text: found.text };
}

/** The words of a search, from a request's body; null when the body holds no text of 1 to 1,000 characters, or one of spaces alone. */
export function wordsOf(body) {
  return saysSomething(body.words, WORDS_MAX_CHARS) ? body.words : null;
}

/**
 * A reading, from a request's body: { words, tags, rows }, or null when the
 * body is past a bound. words is what is looked for. tags are the member's
 * tags that the search names, 20 at the most. rows are 1 to 35 keepers, each
 * { memberTags, tags, text }: the member's own tags (10 at the most, of 1 to
 * 40 characters), the model's tags (1 to 12, of 1 to 60 characters) and the
 * model's text (1 to 1,000 characters). A tag and a text of a row are held
 * against their length alone: a member's tag may be any 1 to 40 characters.
 */
export function readingOf(body) {
  const memberTag = (tag) => isText(tag, MEMBER_TAG_MAX_CHARS);
  if (!saysSomething(body.words, WORDS_MAX_CHARS) || !isList(body.tags, 0, NAMED_TAGS_MAX, memberTag)) return null;
  if (!Array.isArray(body.rows) || body.rows.length < 1 || body.rows.length > ROWS_MAX) return null;
  for (const row of body.rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return null;
    if (!isList(row.memberTags, 0, MEMBER_TAGS_MAX, memberTag) || !isList(row.tags, 1, TAGS_MAX, (tag) => isText(tag, TAG_MAX_CHARS)) || !isText(row.text, TEXT_MAX_CHARS)) return null;
  }
  return { words: body.words, tags: body.tags, rows: body.rows };
}

/** A text as part of one line: line ends and other control characters become one space. */
function oneLine(text) {
  return text.replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim();
}

function listed(tags) {
  return tags.length === 0 ? 'none' : tags.map(oneLine).join(', ');
}

/** The body of the one request to Ollama for a reading: what is looked for, then one line a row, numbered from 1. */
export function readingQuestion(reading) {
  const rows = reading.rows.map((row, i) => `${i + 1}. person's tags: ${listed(row.memberTags)} | tags: ${listed(row.tags)} | description: ${oneLine(row.text)}`);
  return request(READ_TOKENS, READ_FORMAT, [
    { role: 'system', content: READ_SYSTEM },
    { role: 'user', content: `Looking for: ${oneLine(reading.words)}\nTags of the person that the search names: ${listed(reading.tags)}\n\n${rows.join('\n')}` },
  ]);
}

/**
 * Reads Ollama's answer to a reading of `rows` rows. Returns the places of
 * the rows that fit, counted from 1, in the model's order, or null when the
 * answer cannot be taken: a cut answer, no JSON, a second field, a list that
 * holds anything but whole numbers. A place that the model names twice
 * counts once, and a number that is no place of a row is left out, so the
 * list never names a row that was not sent.
 */
export function readReading(answer, rows) {
  const found = parsed(answer);
  if (!hasOnly(found, ['fit']) || !Array.isArray(found.fit) || !found.fit.every((place) => Number.isInteger(place))) return null;
  const fit = [];
  for (const place of found.fit) {
    if (place >= 1 && place <= rows && !fit.includes(place)) fit.push(place);
  }
  return fit;
}
