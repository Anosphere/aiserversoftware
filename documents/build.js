// build.js: builds the Word file of one document.
//
// It holds the layout against the check, fills it with the document's
// content, and hands the HTML and the CSS to the package docx (its part
// docx/html), which writes the Word file:
//
//   the check                 the layout is held against every rule but the
//                             one on the tool's names (check.js): a document
//                             comes without a list of them
//   the filling               fill.js
//   the top and the bottom    the two elements that fill.js took out of the
//   of every page             body become the Word file's header and footer
//   the page                  A4, upright, 2 cm on every side, unless the CSS
//                             holds an @page rule (check.js, pageOf)
//   the page's number         a mark in the text, and once the file is built
//                             the package's own patcher puts Word's own page
//                             number, or number of pages, in the mark's place
//
// It runs in a worker of its own (worker.js), which server.js ends after a
// time: how long the package takes for a layout cannot be told from the
// layout. It keeps nothing, fetches nothing and writes no file.
import { randomBytes } from 'node:crypto';
import { Document, Footer, Header, Packer, PageNumber, PageOrientation, PatchType, TextRun, patchDocument } from 'docx';
import { htmlToContent } from 'docx/html';
import { MAX_ENTRIES, check, forXml, pageOf } from './check.js';
import { fill } from './fill.js';

/** Twentieths of a point in one centimetre, and a browser's pixels in one. */
const CM = 566.93;
const PX_PER_CM = 37.795;
/** A4, in twentieths of a point and in centimetres. */
const A4 = { width: 11906, height: 16838, widthCm: 21, heightCm: 29.7 };
/**
 * A browser's own rules for headings and paragraphs, said as CSS. They
 * stand in front of a layout's CSS, because the package does not copy a
 * browser's own margins. The wallet puts the same rules in front of a
 * layout on the screen.
 */
export const BASE_CSS = 'h1{font-size:2em;font-weight:bold;margin:0.67em 0}h2{font-size:1.5em;font-weight:bold;margin:0.83em 0}h3{font-size:1.17em;font-weight:bold;margin:1em 0}h4{font-weight:bold;margin:1.33em 0}p{margin:1em 0}th{font-weight:bold}';
/**
 * The Word file's own styles: letters of 12 points unless the CSS says
 * otherwise, and heading styles with no colour of their own, because the
 * package's are blue.
 */
const HEADING = { run: { color: 'auto' } };
const STYLES = { default: { document: { run: { size: 24 } }, heading1: HEADING, heading2: HEADING, heading3: HEADING, heading4: HEADING, heading5: HEADING, heading6: HEADING } };

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
/** A Map of an object's own names and texts, or null when a value is no text. */
function textsOf(value) {
  if (!isObject(value)) return null;
  const found = new Map(Object.entries(value));
  return [...found.values()].every((one) => typeof one === 'string') ? found : null;
}
/** The bytes of a JPEG that came as base64 (standard alphabet, whole groups of four), or null. */
function jpegOf(text) {
  if (typeof text !== 'string' || text.length < 4 || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64');
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}

/**
 * A request to build a document, out of the bytes of its body: null when
 * it is not in its form.
 *
 *   { html, css,
 *     boxes:    { a box's name: its text },
 *     list:     the name of the document's list, or null,
 *     entries:  [{ values: { a field's name: its text }, day: its text, photo: a JPEG as base64, or null }],  at most 100
 *     sums:     { a number field's name: its sum, as text },
 *     count:    how many entries the document has, as text,
 *     pictures: { a picture's name: a JPEG as base64 } }
 */
export function requestOf(bytes) {
  let body;
  try {
    body = JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8'));
  } catch {
    return null;
  }
  if (!isObject(body) || typeof body.html !== 'string' || typeof body.css !== 'string' || typeof body.count !== 'string') return null;
  if (body.list !== null && typeof body.list !== 'string') return null;
  const boxes = textsOf(body.boxes);
  const sums = textsOf(body.sums);
  if (boxes === null || sums === null || !isObject(body.pictures)) return null;
  if (!Array.isArray(body.entries) || body.entries.length > MAX_ENTRIES) return null;
  const entries = [];
  for (const one of body.entries) {
    if (!isObject(one) || typeof one.day !== 'string') return null;
    const values = textsOf(one.values);
    const photo = one.photo === null || one.photo === undefined ? null : jpegOf(one.photo);
    if (values === null || (photo === null && one.photo !== null && one.photo !== undefined)) return null;
    entries.push({ values, day: one.day, photo });
  }
  const pictures = new Map();
  for (const [name, text] of Object.entries(body.pictures)) {
    const picture = jpegOf(text);
    if (picture === null) return null;
    pictures.set(name, picture);
  }
  return { html: body.html, css: body.css, boxes, list: body.list, entries, sums, count: body.count, pictures };
}

/**
 * Builds the Word file of a request that requestOf read.
 *
 *   ->  { refused: how many problems the check found }         the layout does not pass the check
 *   ->  { docx: the file's bytes, leftOut: how many things the package said it left out }
 */
export async function build(request) {
  const problems = check({ html: request.html, css: request.css, names: null });
  if (problems.length > 0) return { refused: problems.length };

  // The two marks are new with every build, so that no text of a document
  // can be taken for one.
  const pageKey = `page${randomBytes(12).toString('hex')}`;
  const pagesKey = `pages${randomBytes(12).toString('hex')}`;
  const filled = fill({ ...request, marks: { page: `{{${pageKey}}}`, pages: `{{${pagesKey}}}` } });

  const { landscape, marginCm } = pageOf(request.css).page;
  const margin = Math.round(marginCm * CM);
  let leftOut = 0;
  const options = {
    stylesheet: `${BASE_CSS}\n${request.css}`,
    images: filled.images,
    // No picture is wider than the text on the page.
    maxImageWidth: Math.round(((landscape ? A4.heightCm : A4.widthCm) - 2 * marginCm) * PX_PER_CM),
    onWarning: () => { leftOut += 1; },
  };
  const section = {
    properties: { page: { size: { width: A4.width, height: A4.height, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: margin, right: margin, bottom: margin, left: margin } } },
    children: htmlToContent(filled.body, options),
  };
  if (filled.top !== '') section.headers = { default: new Header({ children: htmlToContent(filled.top, options) }) };
  if (filled.bottom !== '') section.footers = { default: new Footer({ children: htmlToContent(filled.bottom, options) }) };
  // The Word file's own title is the box title, without the characters
  // that the file's XML cannot hold: the package writes a title as it comes.
  const title = forXml(request.boxes.get('title') ?? '');
  const document = new Document({ ...(title === '' ? {} : { title }), styles: STYLES, sections: [section] });
  let docx = await Packer.toBuffer(document);
  if (filled.numbered) {
    docx = await patchDocument({
      outputType: 'nodebuffer',
      data: docx,
      keepOriginalStyles: true,
      patches: {
        [pageKey]: { type: PatchType.PARAGRAPH, children: [new TextRun({ children: [PageNumber.CURRENT] })] },
        [pagesKey]: { type: PatchType.PARAGRAPH, children: [new TextRun({ children: [PageNumber.TOTAL_PAGES] })] },
      },
    });
  }
  return { docx, leftOut };
}
