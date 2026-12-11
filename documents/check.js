// check.js: the check of a layout.
//
// A layout is the description of what a document looks like: HTML and CSS
// that a model wrote from a member's description. This file holds a layout
// against the rules of what a layout may hold and gives back the problems
// it found, each as one sentence in English that names the place, so that
// the model can mend its layout. A layout with no problem is taken.
//
//   check({ html, css, names })  ->  [ a sentence, ... ]
//     names  { boxes: [name], lists: [name], fields: [{ name, kind }], pictures: [name] }
//            the tool's names: a layout may name no other box, list, field or
//            picture. With no names (null) that one rule is left out: a
//            Word file is built from a document, which has no list of the
//            tool's names, and a part that names nothing of the document is
//            filled with nothing.
//
// It reads the HTML with parse5, the reader that fill.js fills a layout
// with and that the package docx reads HTML with. It reads it twice. Tag
// by tag, with parse5's tokenizer, so that every tag that stands in the
// text is seen, also one that the reader drops when it builds its tree:
// the attributes of a <body> tag are dropped there, and a browser that
// reads the same text as a page keeps them. And as a tree, for where a
// part stands.
//
// It runs nothing and fetches nothing, and it holds no word of a layout
// longer than its own call.
import { Tokenizer, defaultTreeAdapter, parseFragment } from 'parse5';

/** The most bytes of a layout's HTML, and of its CSS. */
export const MAX_HTML_BYTES = 20_000;
export const MAX_CSS_BYTES = 20_000;
/** The most entries of one document, and the most elements of a layout that is filled with that many. */
export const MAX_ENTRIES = 100;
export const MAX_ELEMENTS = 20_000;
/** The most sentences of one answer. What is found beyond them is counted in a last sentence. */
const MAX_PROBLEMS = 20;

/** The elements that a layout may hold. */
const ELEMENT_NAMES = ['div', 'section', 'header', 'footer', 'main', 'h1', 'h2', 'h3', 'h4', 'p', 'span', 'strong', 'em', 'small', 'b', 'i', 'u', 'br', 'hr', 'ul', 'ol', 'li', 'table', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'template', 'img'];
const ELEMENTS = new Set(ELEMENT_NAMES);
/** The attributes of the parts that are filled in. */
const PART_NAMES = ['data-box', 'data-list', 'data-across', 'data-field', 'data-day', 'data-photo', 'data-sum', 'data-of', 'data-count', 'data-picture', 'data-page-top', 'data-page-bottom', 'data-page-number', 'data-page-count'];
/** The attributes that an element of a layout may carry. */
const ATTRIBUTE_NAMES = ['class', 'id', 'colspan', 'rowspan', 'scope', 'alt', 'lang', 'dir', ...PART_NAMES];
const ATTRIBUTES = new Set(ATTRIBUTE_NAMES);
/** A colspan or a rowspan: a whole number from 1 to 20. */
const SPAN = /^(?:[1-9]|1[0-9]|20)$/;
/** How many entries stand in one row of a table: a whole number from 1 to 4. */
const ACROSS = /^[1-4]$/;
/** The page's margin: one length in centimetres, from 1 to 5. */
const MARGIN = /^([0-9]{1,4}(?:\.[0-9]{1,4})?)cm$/;
const MIN_MARGIN_CM = 1;
const MAX_MARGIN_CM = 5;
/** The page of a layout whose CSS says nothing of it: A4, upright, 2 cm on every side. */
const PLAIN_PAGE = Object.freeze({ landscape: false, marginCm: 2 });

const attr = (node, name) => node.attrs.find((one) => one.name === name)?.value ?? null;
const isElement = (node) => Array.isArray(node.attrs);
const isSpace = (text) => /^[ \t\n\f\r]*$/.test(text);
const isDigit = (c) => c >= '0' && c <= '9';
/**
 * A character that can begin a name of CSS, and one that can stand inside
 * a name. A space of another kind than the keyboard's, such as the
 * no-break space, is none of them here: a browser reads it as a letter of
 * a name, and the package reads it as a space and finds the number behind
 * it.
 */
const isNameStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || (c > '\x7f' && !/\s/.test(c));
const isName = (c) => c !== undefined && (isNameStart(c) || isDigit(c) || c === '-');
const grouped = (number) => String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/**
 * A text with its capitals from A to Z made small. Every character keeps
 * its place, which toLowerCase does not promise: it makes two characters
 * of the capital I with a dot, the letter with the number 304.
 */
const lowered = (text) => text.replace(/[A-Z]+/g, (capitals) => capitals.toLowerCase());

/**
 * What a sentence never holds: a control character, a quotation mark, and the
 * two line separators of Unicode, 2028 and 2029 (written by their numbers, so
 * that no tool can turn an escape into the character itself).
 */
const UNSEEN = new RegExp(`[\\x00-\\x1f\\x7f-\\x9f${String.fromCharCode(0x2028, 0x2029)}"]`, 'g');
/**
 * The characters that the XML of a Word file cannot hold: a control
 * character other than a tab and the two line ends, one half of a pair
 * that stands alone, and the characters with the numbers 65534 and 65535.
 * The package leaves them out of a text that it writes. The last two it
 * writes as they come when they stand in a picture's alt, in lang, in the
 * CSS or in the file's title, and a Word file with one of them cannot be
 * opened. (They are written here by their numbers, as above.)
 */
const NOT_IN_XML = (() => {
  const c = String.fromCharCode;
  return `[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f${c(0xfffe)}${c(0xffff)}]|[${c(0xd800)}-${c(0xdbff)}](?![${c(0xdc00)}-${c(0xdfff)}])|(?<![${c(0xd800)}-${c(0xdbff)}])[${c(0xdc00)}-${c(0xdfff)}]`;
})();
/** The number of the first character of a text that the XML of a Word file cannot hold, or null. */
const notInXml = (text) => new RegExp(NOT_IN_XML).exec(text)?.[0].charCodeAt(0) ?? null;
/** A text without the characters that the XML of a Word file cannot hold. */
export const forXml = (text) => text.replace(new RegExp(NOT_IN_XML, 'g'), '');

/**
 * A name out of a layout or out of the tool, for a sentence: in quotes, on
 * one line, 40 characters at the most. One half of a pair that stands alone
 * becomes the character 65533: JSON writes a half with six bytes, and with
 * halves for names the answer of a check would be longer than the 65,536
 * bytes that the AI program hands back.
 */
function quoted(name) {
  const text = String(name);
  const plain = text.slice(0, 40).toWellFormed().replace(UNSEEN, '?');
  return `"${plain}${text.length > 40 ? '...' : ''}"`;
}
/** The tool's names of one kind, for a sentence: at most twenty of them. */
function listed(names) {
  const all = [...names];
  if (all.length === 0) return 'none';
  return all.length > 20 ? `${all.slice(0, 20).map(quoted).join(', ')} and ${all.length - 20} more` : all.map(quoted).join(', ');
}

/**
 * The problems of one check. A problem that comes again with the same
 * words is told once, with its first place and how often it came again.
 */
class Problems {
  constructor() {
    this.found = new Map();
  }

  /**
   * `where` is "In the HTML at line 3, column 14" or "", and `words` the
   * rest of the sentence. `tail` says what is allowed in the place of the
   * thing that is not: it is written behind the first sentence that has
   * it, and behind no later one.
   */
  add(where, words, tail = '') {
    const have = this.found.get(words);
    if (have === undefined) this.found.set(words, { where, again: 0, tail });
    else have.again += 1;
  }

  sentences() {
    const said = new Set();
    const all = [...this.found].map(([words, { where, again, tail }]) => {
      const more = again === 0 ? '' : ` (and in ${again} more ${again === 1 ? 'place' : 'places'})`;
      const end = tail === '' || said.has(tail) ? '' : `: ${tail}`;
      said.add(tail);
      if (where === '') return `${words.charAt(0).toUpperCase()}${words.slice(1)}${more}${end}.`;
      return `${where}${more}, ${words}${end}.`;
    });
    if (all.length <= MAX_PROBLEMS) return all;
    return [...all.slice(0, MAX_PROBLEMS), `There are ${all.length - MAX_PROBLEMS} more problems of these kinds.`];
  }
}

/** "In the HTML at line 3, column 14", from the place that parse5 gives a tag; "In the HTML" for an element that the reader made itself. */
function inHtml(location) {
  return location ? `In the HTML at line ${location.startLine}, column ${location.startCol}` : 'In the HTML';
}
/** Where each line of a text begins, counted from 0. */
function lineStartsOf(text) {
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return starts;
}
/** "In the CSS at line 3, column 14", from a place in the text counted from 0 and the starts of the text's lines. */
function inCss(starts, index) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= index) low = middle;
    else high = middle - 1;
  }
  return `In the CSS at line ${low + 1}, column ${index - starts[low] + 1}`;
}

// ---------------------------------------------------------------- the HTML, tag by tag

/**
 * Every tag, comment and doctype of the text, as parse5's tokenizer reads
 * them, and every piece of text that holds a character which the XML of a
 * Word file cannot hold. The tokenizer reads the whole text as markup. The
 * reader that builds a tree reads the inside of a few elements as plain
 * text (a script, a style, a textarea among them), and none of those is an
 * element of a layout, so a layout that holds one is refused at its tag.
 */
function tagsOf(html) {
  const found = [];
  const text = (token) => {
    const code = notInXml(token.chars);
    if (code !== null) found.push({ kind: 'character', code, at: token.location });
  };
  const tokenizer = new Tokenizer({ sourceCodeLocationInfo: true }, {
    onStartTag(token) { found.push({ kind: 'start', name: token.tagName, attrs: token.attrs, at: token.location }); },
    onEndTag(token) { found.push({ kind: 'end', name: token.tagName, at: token.location }); },
    onComment(token) { found.push({ kind: 'comment', at: token.location }); },
    onDoctype(token) { found.push({ kind: 'doctype', at: token.location }); },
    onNullCharacter(token) { found.push({ kind: 'character', code: 0, at: token.location }); },
    onCharacter: text,
    onWhitespaceCharacter: text,
    onEof() {},
  });
  tokenizer.write(html, true);
  return found;
}

function checkTags(html, problems) {
  for (const tag of tagsOf(html)) {
    if (tag.kind === 'comment') problems.add(inHtml(tag.at), 'there is a comment, or something else that begins with "<!" or "<?": a layout holds elements and text alone');
    else if (tag.kind === 'doctype') problems.add(inHtml(tag.at), 'there is a doctype: a layout holds what stands inside the body, and nothing else');
    else if (tag.kind === 'character') problems.add(inHtml(tag.at), `there is a character that a Word file cannot hold, the one with the number ${tag.code}`);
    else if (!ELEMENTS.has(tag.name)) {
      // A start tag and an end tag of one name are one problem.
      problems.add(inHtml(tag.at), `the element <${quoted(tag.name).slice(1, -1)}> is not allowed in a layout`, `a layout may hold only the elements ${ELEMENT_NAMES.join(', ')}`);
    } else if (tag.kind === 'start') {
      for (const { name, value } of tag.attrs) {
        if (!ATTRIBUTES.has(name)) problems.add(inHtml(tag.at), `the attribute ${quoted(name)} of <${tag.name}> is not allowed in a layout`, `an element may carry only ${ATTRIBUTE_NAMES.join(', ')}`);
        else if ((name === 'colspan' || name === 'rowspan') && !SPAN.test(value)) problems.add(inHtml(tag.at), `${name}=${quoted(value)} of <${tag.name}> is not a whole number from 1 to 20`);
        else if (notInXml(value) !== null) problems.add(inHtml(tag.at), `the attribute ${quoted(name)} of <${tag.name}> holds a character that a Word file cannot hold, the one with the number ${notInXml(value)}`);
      }
    }
  }
}

// ---------------------------------------------------------------- the HTML, as a tree

/** The reader has made more elements than a document may hold. */
class TooManyElements extends Error {}

/**
 * parse5's own tree, with a count of the elements that the reader makes
 * for it: past `most` the reading ends. A reader of HTML opens an element
 * such as <b> that was not closed again in every paragraph that follows
 * it, so HTML of 20,000 bytes can be a tree of millions of elements, a
 * second of work and more than a gigabyte of memory. So no tree is built
 * that is larger than a document may be.
 */
function countingTree(most) {
  let made = 0;
  return {
    ...defaultTreeAdapter,
    createElement(...given) {
      made += 1;
      if (made > most) throw new TooManyElements();
      return defaultTreeAdapter.createElement(...given);
    },
  };
}

/**
 * The rules of where a part stands, the tool's names, and the count of the
 * elements. It walks the tree with a list of its own and never calls
 * itself, because a layout can hold some thousand elements inside each
 * other.
 */
function checkTree(html, names, problems) {
  // The reader makes three elements of its own around a layout, so the
  // reading ends a hundred elements past the bound. A tree that is past
  // the bound by fewer is read whole and counted below, as every other.
  let root;
  try {
    root = parseFragment(html, { sourceCodeLocationInfo: true, treeAdapter: countingTree(MAX_ELEMENTS + 100) });
  } catch (err) {
    if (!(err instanceof TooManyElements)) throw err;
    problems.add('', `the layout has more than ${grouped(MAX_ELEMENTS)} elements as a browser reads it, and a document has ${grouped(MAX_ELEMENTS)} at the most: an element such as <b> that is not closed is opened again in every paragraph after it`);
    return;
  }
  const known = names === null ? null : {
    boxes: new Set(names.boxes),
    lists: new Set(names.lists),
    fields: new Map(names.fields.map((one) => [one.name, one.kind])),
    pictures: new Set(names.pictures),
  };
  let outside = 0;    // elements outside every template
  let inside = 0;     // elements inside a template
  let tops = 0;
  let bottoms = 0;
  // What waits to be looked at: a node, whether it stands right inside the
  // layout, inside a template, and inside the top or the bottom of the page.
  const waiting = [];
  const put = (nodes, top, inTemplate, inEdge) => {
    for (let n = nodes.length - 1; n >= 0; n -= 1) waiting.push({ node: nodes[n], top, inTemplate, inEdge });
  };
  put(root.childNodes, true, false, false);

  while (waiting.length > 0) {
    const { node, top, inTemplate, inEdge } = waiting.pop();
    if (!isElement(node)) continue;
    if (inTemplate) inside += 1;
    else outside += 1;
    const name = node.tagName;
    const where = inHtml(node.sourceCodeLocation);
    const has = (one) => attr(node, one) !== null;

    // A picture.
    if (name === 'img') {
      if (has('data-photo') && has('data-picture')) problems.add(where, 'the <img> carries data-photo and data-picture: a picture is the one or the other');
      else if (!has('data-photo') && !has('data-picture')) problems.add(where, 'the <img> carries neither data-photo nor data-picture: a picture is <img data-photo alt=""> in the template of a list, or <img data-picture="NAME" alt="">');
    } else {
      for (const one of ['data-photo', 'data-picture']) {
        if (has(one)) problems.add(where, `${one} stands on <${name}>: it belongs on an <img>`);
      }
    }

    // The parts of one entry.
    for (const one of ['data-field', 'data-day', 'data-photo']) {
      if (has(one) && !inTemplate) problems.add(where, `${one} stands outside a template: it shows something of one entry, so it belongs inside the <template> of a list`);
    }

    // A list, and entries several in a row.
    const isList = has('data-list');
    const templates = node.childNodes.filter((child) => child.tagName === 'template');
    if (isList && templates.length !== 1) {
      problems.add(where, `the <${name}> with data-list has ${templates.length === 0 ? 'no <template>' : `${templates.length} <template> elements`} right inside it: a list has exactly one`);
    }
    const across = attr(node, 'data-across');
    if (across !== null) {
      if (name !== 'table' || !isList) problems.add(where, `data-across stands on ${isList ? `a <${name}>` : `a <${name}> without data-list`}: it belongs on a <table> that carries data-list`);
      else {
        if (!ACROSS.test(across)) problems.add(where, `data-across=${quoted(across)} is not a whole number from 1 to 4`);
        if (templates.length === 1 && !templates[0].content.childNodes.every((child) => (isElement(child) ? child.tagName === 'td' || child.tagName === 'th' : child.nodeName !== '#text' || isSpace(child.value)))) {
          problems.add(where, 'the <template> of the <table> with data-across holds something else than cells: right inside it stand <td> or <th> elements alone');
        }
      }
    }

    // The top and the bottom of every page, and the page's number.
    const isTop = has('data-page-top');
    const isBottom = has('data-page-bottom');
    if (isTop && isBottom) problems.add(where, `the <${name}> carries data-page-top and data-page-bottom: the top and the bottom of the page are two elements`);
    if (isTop) {
      tops += 1;
      if (tops > 1) problems.add(where, 'there is one more element with data-page-top: a layout has one top of the page at the most');
    }
    if (isBottom) {
      bottoms += 1;
      if (bottoms > 1) problems.add(where, 'there is one more element with data-page-bottom: a layout has one bottom of the page at the most');
    }
    if ((isTop || isBottom) && !top) problems.add(where, `the <${name}> with ${isTop ? 'data-page-top' : 'data-page-bottom'} stands inside another element: it stands right inside the layout, with no element around it`);
    if (isList && (inEdge || isTop || isBottom)) problems.add(where, 'a list (data-list) stands in the top or the bottom of the page: neither holds a list');
    for (const one of ['data-page-number', 'data-page-count']) {
      if (has(one) && !inEdge) problems.add(where, `${one} stands outside the top and the bottom of the page: it belongs on an element inside the one with data-page-top or data-page-bottom`);
    }

    // The tool's names.
    if (known !== null) {
      const box = attr(node, 'data-box');
      if (box !== null && !known.boxes.has(box)) problems.add(where, `data-box names ${quoted(box)}, and the app has no box of that name: its boxes are ${listed(known.boxes)}`);
      for (const one of ['data-list', 'data-of', 'data-count']) {
        const list = attr(node, one);
        if (list !== null && !known.lists.has(list)) problems.add(where, `${one} names ${quoted(list)}, and the app has no list of that name: its lists are ${listed(known.lists)}`);
      }
      for (const one of ['data-field', 'data-sum']) {
        const field = attr(node, one);
        if (field === null) continue;
        if (!known.fields.has(field)) problems.add(where, `${one} names ${quoted(field)}, and the app has no field of that name: its fields are ${listed(known.fields.keys())}`);
        else if (one === 'data-sum' && known.fields.get(field) !== 'number') problems.add(where, `data-sum names ${quoted(field)}, which is no number field: only a number field can be added up`);
      }
      if (has('data-sum') && !has('data-of')) problems.add(where, 'the element with data-sum has no data-of: data-of names the list whose entries are added up');
      const picture = attr(node, 'data-picture');
      if (picture !== null && !known.pictures.has(picture)) problems.add(where, `data-picture names ${quoted(picture)}, and the app has no picture of that name: its pictures are ${listed(known.pictures)}`);
    }

    if (name === 'template') put(node.content.childNodes, false, true, inEdge);
    else put(node.childNodes, false, inTemplate, inEdge || isTop || isBottom);
  }

  const filled = outside + MAX_ENTRIES * inside;
  if (filled > MAX_ELEMENTS) {
    problems.add('', `the layout would have ${grouped(filled)} elements once it is filled with ${MAX_ENTRIES} entries, and a document has ${grouped(MAX_ELEMENTS)} at the most: every element inside a <template> counts ${MAX_ENTRIES} times`);
  }
}

// ---------------------------------------------------------------- the CSS

/** The index after the string that begins at `start`: after its closing quote, or after the end of a line that it does not close. */
function endOfString(css, start) {
  const quote = css[start];
  let at = start + 1;
  while (at < css.length && css[at] !== quote && css[at] !== '\n') at += 1;
  return Math.min(at + 1, css.length);
}

/** The CSS with every comment written over with spaces, so that every other character keeps its place. A comment in a string is part of the string. */
function withoutComments(css) {
  let out = '';
  let at = 0;
  while (at < css.length) {
    const c = css[at];
    if (c === '/' && css[at + 1] === '*') {
      const close = css.indexOf('*/', at + 2);
      const end = close === -1 ? css.length : close + 2;
      out += css.slice(at, end).replace(/[^\n]/g, ' ');
      at = end;
    } else if (c === '"' || c === "'") {
      const end = endOfString(css, at);
      out += css.slice(at, end);
      at = end;
    } else {
      out += c;
      at += 1;
    }
  }
  return out;
}

/**
 * The page that the CSS asks for, and what is wrong with how it asks.
 *
 * The page is A4, upright, with 2 cm on every side, unless the CSS holds
 * one rule `@page { size: A4 landscape; margin: 1.5cm; }`. The size is A4,
 * A4 portrait or A4 landscape, and the margin is one length in cm, from 1
 * to 5. The characters "@page" stand in the CSS once at the most, as that
 * rule, outside every other rule: so every reader of the CSS finds the same
 * page, also one that looks for the characters alone.
 *
 *   pageOf(css)  ->  { page: { landscape, marginCm }, problems: [{ index, words }] }
 */
export function pageOf(css) {
  const problems = [];
  const text = withoutComments(css);
  const lower = lowered(css);
  const first = lower.indexOf('@page');
  if (first === -1) return { page: PLAIN_PAGE, problems };
  const wrong = (index, words) => {
    problems.push({ index, words });
    return { page: PLAIN_PAGE, problems };
  };
  if (lower.indexOf('@page', first + 1) !== -1) return wrong(lower.indexOf('@page', first + 1), 'there is a second @page: the CSS holds one @page rule at the most, and the characters @page nowhere else');

  // Is it a rule of its own, outside every block, string and comment?
  let depth = 0;
  for (let at = 0; at < first;) {
    const c = text[at];
    if (c === '"' || c === "'") {
      at = endOfString(text, at);
      if (at > first) return wrong(first, 'the characters @page stand inside a string: the CSS holds them only as the rule @page { size: A4 landscape; margin: 1.5cm; }');
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') depth = Math.max(0, depth - 1);
    at += 1;
  }
  if (text.slice(first, first + 5).toLowerCase() !== '@page') return wrong(first, 'the characters @page stand inside a comment: the CSS holds them only as the rule @page { size: A4 landscape; margin: 1.5cm; }');
  if (depth > 0) return wrong(first, 'the @page rule stands inside another rule: it stands by itself, outside every other rule');
  const open = text.indexOf('{', first);
  const close = text.indexOf('}', first);
  if (open === -1 || close === -1 || close < open || text.slice(first + 5, open).trim() !== '') {
    return wrong(first, 'the @page rule is not written as @page { size: A4 landscape; margin: 1.5cm; }');
  }

  const said = new Map();
  for (const piece of text.slice(open + 1, close).split(';')) {
    if (piece.trim() === '') continue;
    const colon = piece.indexOf(':');
    const property = (colon === -1 ? piece : piece.slice(0, colon)).trim().toLowerCase();
    const value = colon === -1 ? '' : piece.slice(colon + 1).trim().toLowerCase().replace(/[ \t\n\f\r]+/g, ' ');
    if (property !== 'size' && property !== 'margin') return wrong(first, `the @page rule holds ${quoted(property)}: it holds size and margin alone`);
    if (said.has(property)) return wrong(first, `the @page rule holds ${property} twice`);
    said.set(property, value);
  }
  let landscape = false;
  if (said.has('size')) {
    const size = said.get('size');
    if (size !== 'a4' && size !== 'a4 portrait' && size !== 'a4 landscape') return wrong(first, `the size of the @page rule is ${quoted(size)}: it is A4 portrait or A4 landscape`);
    landscape = size === 'a4 landscape';
  }
  let marginCm = PLAIN_PAGE.marginCm;
  if (said.has('margin')) {
    const found = MARGIN.exec(said.get('margin'));
    const number = found === null ? NaN : Number(found[1]);
    if (!(number >= MIN_MARGIN_CM && number <= MAX_MARGIN_CM)) return wrong(first, `the margin of the @page rule is ${quoted(said.get('margin'))}: it is one length in cm, from ${MIN_MARGIN_CM}cm to ${MAX_MARGIN_CM}cm`);
    marginCm = number;
  }
  return { page: Object.freeze({ landscape, marginCm }), problems };
}

function checkCss(css, problems) {
  const lower = lowered(css);
  const starts = lineStartsOf(css);
  const told = (needle, words) => {
    for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + 1)) problems.add(inCss(starts, at), words);
  };
  told('url(', 'there is url(: a layout holds no address of any kind');
  told('@import', 'there is @import: the CSS of a layout brings in nothing from elsewhere');
  told('@font-face', 'there is @font-face: the CSS of a layout brings in no font');
  told('\\', 'there is a backslash: the CSS of a layout holds none');
  told('<', 'there is the character <: the CSS of a layout holds none');
  for (const found of css.matchAll(new RegExp(NOT_IN_XML, 'g'))) problems.add(inCss(starts, found.index), `there is a character that a Word file cannot hold, the one with the number ${found[0].charCodeAt(0)}`);

  // Every number: at most four digits before its point, and no exponent.
  // The text is read as it stands, with what is in a comment or in a
  // string, so that no reader of the CSS finds a number that was not seen
  // here. A name is passed over whole: h1, a class such as .col-12345, and
  // a colour such as #17365d hold digits and are no numbers.
  for (let at = 0; at < css.length;) {
    const c = css[at];
    if (c === '#' || isNameStart(c) || (c === '-' && (css[at + 1] === '-' || (css[at + 1] !== undefined && isNameStart(css[at + 1]))))) {
      at += 1;
      while (isName(css[at])) at += 1;
      continue;
    }
    if (!isDigit(c) && !(c === '.' && css[at + 1] !== undefined && isDigit(css[at + 1]))) {
      at += 1;
      continue;
    }
    const start = at;
    while (at < css.length && isDigit(css[at])) at += 1;
    const whole = at - start;
    if (css[at] === '.') {
      at += 1;
      while (at < css.length && isDigit(css[at])) at += 1;
    }
    const next = css[at + 1];
    const exponent = (css[at] === 'e' || css[at] === 'E') && next !== undefined && (isDigit(next) || ((next === '+' || next === '-') && css[at + 2] !== undefined && isDigit(css[at + 2])));
    // The unit, or whatever else is written onto the number.
    while (at < css.length && (css[at] === '%' || (isName(css[at]) && css[at] !== '-'))) at += 1;
    if (exponent) problems.add(inCss(starts, start), 'a number is written with an exponent: a number of a layout is written out, with at most four digits before its point');
    else if (whole > 4) problems.add(inCss(starts, start), `a number has ${whole} digits before its point: a number of a layout has four at the most`);
  }

  for (const one of pageOf(css).problems) problems.add(inCss(starts, one.index), one.words);
}

// ---------------------------------------------------------------- the check

/**
 * The problems of a layout, as sentences; none when the layout is taken.
 * `html` and `css` are texts. `names` holds the tool's names, or is null.
 */
export function check({ html, css, names = null }) {
  const problems = new Problems();
  const htmlBytes = Buffer.byteLength(html);
  const cssBytes = Buffer.byteLength(css);
  if (htmlBytes === 0) problems.add('', 'the HTML is empty: a layout has HTML');
  if (htmlBytes > MAX_HTML_BYTES) problems.add('', `the HTML is ${grouped(htmlBytes)} bytes long, and the HTML of a layout has ${grouped(MAX_HTML_BYTES)} bytes at the most`);
  if (cssBytes > MAX_CSS_BYTES) problems.add('', `the CSS is ${grouped(cssBytes)} bytes long, and the CSS of a layout has ${grouped(MAX_CSS_BYTES)} bytes at the most`);
  // A text that is too long is not read any further: its length is its problem.
  if (htmlBytes > 0 && htmlBytes <= MAX_HTML_BYTES) {
    checkTags(html, problems);
    checkTree(html, names, problems);
  }
  if (cssBytes <= MAX_CSS_BYTES) checkCss(css, problems);
  return problems.sentences();
}

/**
 * The tool's names out of a request, or null when they are not in their
 * form: four lists, of texts for the boxes, the lists and the pictures,
 * and of { name, kind } for the fields.
 */
export function namesOf(body) {
  const texts = (list) => Array.isArray(list) && list.every((one) => typeof one === 'string');
  if (!texts(body.boxes) || !texts(body.lists) || !texts(body.pictures)) return null;
  if (!Array.isArray(body.fields) || !body.fields.every((one) => one !== null && typeof one === 'object' && typeof one.name === 'string' && typeof one.kind === 'string')) return null;
  return { boxes: body.boxes, lists: body.lists, fields: body.fields.map((one) => ({ name: one.name, kind: one.kind })), pictures: body.pictures };
}
