export const FORMAT_COLORS = [
  ["Forest", "#205c49"], ["Ink blue", "#214f91"], ["Burgundy", "#8f323d"],
  ["Plum", "#6e4486"], ["Ochre", "#8a531f"],
];
export const MAX_FORMAT_RANGES = 1000;
const markNames = ["bold", "italic", "underline"];
const colors = new Set(FORMAT_COLORS.map(([, color]) => color));
export const isNoteColor = value => colors.has(value);

function toMarks(format) {
  const marks = markNames.filter(name => format[name] === true).map(type => ({ type }));
  if (isNoteColor(format.color)) marks.push({ type: "noteColor", attrs: { color: format.color } });
  return marks;
}

export function noteDocument(text, ranges = []) {
  let offset = 0;
  let rangeIndex = 0;
  return {
    type: "doc",
    content: text.split("\n").map(line => {
      const end = offset + line.length;
      const content = [];
      let start = offset;
      while (start < end) {
        while (ranges[rangeIndex]?.end <= start) rangeIndex++;
        const range = ranges[rangeIndex];
        const formatted = range?.start <= start;
        const next = Math.min(end, (formatted ? range.end : range?.start) ?? end);
        const marks = formatted ? toMarks(range) : [];
        content.push({ type: "text", text: text.slice(start, next), ...(marks.length ? { marks } : {}) });
        start = next;
      }
      offset = end + 1;
      return { type: "paragraph", ...(content.length ? { content } : {}) };
    }),
  };
}

export function sameFormatting(first = [], second = []) {
  return first === second || (first.length === second.length && first.every((span, index) => {
    const other = second[index];
    return span.start === other.start && span.end === other.end &&
      span.color === other.color && markNames.every(name => span[name] === other[name]);
  }));
}

export function readNoteDocument(doc) {
  const paragraphs = [];
  const formatting = [];
  let offset = 0;
  doc.forEach(paragraph => {
    let line = "";
    paragraph.forEach(node => {
      const start = offset;
      line += node.text;
      offset += node.text.length;
      const style = {};
      for (const { type, attrs } of node.marks) {
        if (markNames.includes(type.name)) style[type.name] = true;
        if (type.name === "noteColor" && isNoteColor(attrs.color)) style.color = attrs.color;
      }
      if (!Object.keys(style).length) return;
      const previous = formatting.at(-1);
      if (previous?.end === start && previous.color === style.color &&
        markNames.every(name => previous[name] === style[name])) previous.end = offset;
      else formatting.push({ start, end: offset, ...style });
    });
    paragraphs.push(line);
    offset++;
  });
  return { content: paragraphs.join("\n"), formatting };
}

export function editorPosition(doc, offset) {
  let remaining = offset;
  let position = 1;
  for (let index = 0; index < doc.childCount; index++) {
    const paragraph = doc.child(index);
    if (remaining <= paragraph.content.size) return position + remaining;
    remaining -= paragraph.content.size + 1;
    position += paragraph.nodeSize;
  }
  return doc.content.size - 1;
}
