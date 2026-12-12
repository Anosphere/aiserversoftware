// fill.js: puts a document's content into its layout.
//
// A layout is HTML with parts that are filled in. This file reads the HTML
// with parse5, the reader that the package docx reads HTML with, fills the
// parts, takes the top and the bottom of the page out of the document's
// body, and writes HTML again. The wallet fills the same layout for the
// screen by the same rules.
//
//   data-box="NAME"                   what the member typed into the box NAME. In a
//                                     div: one <p> for each paragraph, where an empty
//                                     line ends a paragraph and a line break inside
//                                     one is a <br>. In any other element: the text,
//                                     with a <br> for each line break.
//   data-list="NAME" with a template  what stands in the template, once for each
//                                     entry of the document, behind what else the
//                                     element holds. The template itself is taken out.
//     with data-across="N"            the entries' cells in rows of N: a new <tr>
//                                     after every Nth entry, and the last row filled
//                                     up with empty cells
//     data-field="FIELD"              the entry's value, with a <br> for each line break
//     data-day                        the entry's day
//     <img data-photo>                the entry's photo; taken out for an entry
//                                     without one
//   data-sum="FIELD" data-of="NAME"   the sum of a number field over the entries
//   data-count="NAME"                 how many entries the document has
//   <img data-picture="NAME">         a picture of the tool's own, inside a template
//                                     too; taken out when the tool has none of that name
//   data-page-top, data-page-bottom   the element is taken out of the body and
//                                     handed back by itself
//   data-page-number, data-page-count inside either: the mark for the page's number,
//                                     or for the number of pages
//   a template of no list             taken out: a screen shows nothing of it
//
// A part that names something the document does not have gets nothing: a
// box, a field or a sum of another name is left empty, and a list of
// another name than the document's gets no entry, no sum and no count.
// data-field, data-day and data-photo are filled inside a list's template,
// and the other parts outside every template.
//
// Every value goes in as text, never as HTML. A value arrives as the text
// that the document shows: this file writes no number and no day in a form
// of its own. A picture is named by an address of this file's own making
// ("photo:3", "picture:1"), and its bytes are handed back beside the HTML.
//
//   fill({ html, boxes, list, entries, sums, count, pictures, marks })
//     ->  { body, top, bottom, images, numbered }
//     boxes     Map of a box's name and its text
//     list      the name of the document's list, or null
//     entries   [{ values: Map of a field's name and its text, day, photo: bytes or null }]
//     sums      Map of a number field's name and its sum, as text
//     count     how many entries the document has, as text
//     pictures  Map of a picture's name and its bytes
//     marks     { page, pages }: the two texts that are written in the place
//               of the page's number and of the number of pages
//     top and bottom are '' when the layout has none; numbered says whether
//     a mark was written.
//
// It walks the tree with lists of its own and never calls itself, because
// a layout can hold some thousand elements inside each other.
import { defaultTreeAdapter as tree, html as HTML, parseFragment, serialize, serializeOuter } from 'parse5';

const attr = (node, name) => node.attrs.find((one) => one.name === name)?.value ?? null;
const isElement = (node) => Array.isArray(node.attrs);
const element = (tagName) => tree.createElement(tagName, HTML.NS.HTML, []);

/** Every element under the nodes given, in the order of the HTML, without what stands in a template. */
function elementsUnder(nodes) {
  const found = [];
  const waiting = [];
  for (let n = nodes.length - 1; n >= 0; n -= 1) waiting.push(nodes[n]);
  while (waiting.length > 0) {
    const node = waiting.pop();
    if (!isElement(node)) continue;
    found.push(node);
    if (node.tagName === 'template') continue;
    for (let n = node.childNodes.length - 1; n >= 0; n -= 1) waiting.push(node.childNodes[n]);
  }
  return found;
}

/** A copy of a node with everything in it, a template's own content too. */
function copyOf(source) {
  const shallow = (node) => {
    if (!isElement(node)) return { ...node, parentNode: null };
    const made = tree.createElement(node.tagName, node.namespaceURI, node.attrs.map((one) => ({ ...one })));
    if (node.tagName === 'template') tree.setTemplateContent(made, tree.createDocumentFragment());
    return made;
  };
  const top = shallow(source);
  const waiting = [[source, top]];
  while (waiting.length > 0) {
    const [from, to] = waiting.pop();
    if (!isElement(from)) continue;
    const pairs = from.tagName === 'template' ? [[from.content, to.content]] : [[from, to]];
    for (const [holder, target] of pairs) {
      for (const child of holder.childNodes) {
        const made = shallow(child);
        tree.appendChild(target, made);
        waiting.push([child, made]);
      }
    }
  }
  return top;
}

/** Puts new children into an element, in the place of what it held. */
function put(node, children) {
  for (const child of [...node.childNodes]) tree.detachNode(child);
  for (const child of children) tree.appendChild(node, child);
}

/** A text as nodes: its lines, with a <br> between them. */
function lines(value) {
  const nodes = [];
  String(value).replace(/\r\n?/g, '\n').split('\n').forEach((line, n) => {
    if (n > 0) nodes.push(element('br'));
    if (line !== '') nodes.push(tree.createTextNode(line));
  });
  return nodes;
}

/** A text as paragraphs: an empty line ends one, and a paragraph's own line breaks stay. */
function paragraphs(value) {
  return String(value).replace(/\r\n?/g, '\n').split(/\n\s*\n/)
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '')
    .map((piece) => {
      const p = element('p');
      put(p, lines(piece));
      return p;
    });
}

export function fill({ html, boxes, list, entries, sums, count, pictures, marks }) {
  const root = parseFragment(html);
  const images = {};
  const pictureNumbers = new Map([...pictures.keys()].map((name, n) => [name, n + 1]));

  /** A picture of the tool's own: its address and its bytes, or out of the tree when the tool has none of that name. */
  const putPicture = (node) => {
    const name = attr(node, 'data-picture');
    if (!pictures.has(name)) {
      tree.detachNode(node);
      return;
    }
    const address = `picture:${pictureNumbers.get(name)}`;
    images[address] = pictures.get(name);
    node.attrs.push({ name: 'src', value: address });
  };

  /** What stands in a template, once more, with one entry's values in its places. */
  const entryNodes = (template, entry, number) => {
    const made = template.content.childNodes.map(copyOf);
    for (const node of elementsUnder(made)) {
      // An element that stood inside one that was filled a moment ago is out
      // of the copy by now: what is put into it then is seen nowhere.
      const field = attr(node, 'data-field');
      if (field !== null) put(node, lines(entry.values.get(field) ?? ''));
      if (attr(node, 'data-day') !== null) put(node, lines(entry.day));
      if (node.tagName !== 'img') continue;
      if (attr(node, 'data-photo') !== null) {
        if (entry.photo === null) {
          if (made.includes(node)) made.splice(made.indexOf(node), 1);
          else tree.detachNode(node);
        } else {
          const address = `photo:${number}`;
          images[address] = entry.photo;
          node.attrs.push({ name: 'src', value: address });
        }
      } else if (attr(node, 'data-picture') !== null) {
        if (!pictures.has(attr(node, 'data-picture')) && made.includes(node)) made.splice(made.indexOf(node), 1);
        else putPicture(node);
      }
    }
    return made;
  };

  for (const node of elementsUnder(root.childNodes)) {
    const listName = attr(node, 'data-list');
    if (listName !== null) {
      const template = node.childNodes.find((child) => child.tagName === 'template');
      if (template === undefined) continue;
      const made = (list !== null && listName === list ? entries : []).map((entry, n) => entryNodes(template, entry, n + 1));
      tree.detachNode(template);
      const across = Number(attr(node, 'data-across') ?? 0);
      if (across >= 1) {
        // Rows of `across` entries; the last row is filled up with empty cells.
        for (let from = 0; from < made.length; from += across) {
          const row = element('tr');
          for (let n = from; n < from + across; n += 1) {
            for (const cell of made[n] ?? [element('td')]) if (isElement(cell)) tree.appendChild(row, cell);
          }
          tree.appendChild(node, row);
        }
      } else {
        for (const nodes of made) for (const one of nodes) tree.appendChild(node, one);
      }
      continue;
    }
    const box = attr(node, 'data-box');
    if (box !== null) put(node, node.tagName === 'div' ? paragraphs(boxes.get(box) ?? '') : lines(boxes.get(box) ?? ''));
    const sum = attr(node, 'data-sum');
    if (sum !== null) put(node, lines(list !== null && attr(node, 'data-of') === list ? sums.get(sum) ?? '' : ''));
    const counted = attr(node, 'data-count');
    if (counted !== null) put(node, lines(list !== null && counted === list ? count : ''));
    if (node.tagName === 'img' && attr(node, 'data-picture') !== null) putPicture(node);
  }

  // A template that is still there is no list's own, or it is that of a
  // list inside an entry, which is not filled. A screen shows nothing of
  // a template, and the package throws on one that the CSS gives a display.
  for (const node of elementsUnder(root.childNodes)) if (node.tagName === 'template') tree.detachNode(node);

  // The top and the bottom of every page: each stands right inside the
  // layout. In them, the marks for the page's number and the number of pages.
  let numbered = false;
  const takeOut = (name) => {
    const found = root.childNodes.find((child) => isElement(child) && attr(child, name) !== null);
    if (found === undefined) return '';
    for (const node of elementsUnder(found.childNodes)) {
      const mark = attr(node, 'data-page-number') !== null ? marks.page : attr(node, 'data-page-count') !== null ? marks.pages : null;
      if (mark === null) continue;
      put(node, [tree.createTextNode(mark)]);
      numbered = true;
    }
    tree.detachNode(found);
    return serializeOuter(found);
  };
  const top = takeOut('data-page-top');
  const bottom = takeOut('data-page-bottom');
  return { body: serialize(root), top, bottom, images, numbered };
}
