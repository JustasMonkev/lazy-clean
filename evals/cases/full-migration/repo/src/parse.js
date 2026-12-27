const FENCE = /^\s*(```|~~~)/;

export function parseLines(text) {
  let fence = null;
  return text.split(/\r?\n/).map((content, index) => {
    const marker = FENCE.exec(content)?.[1];
    const code = fence !== null || Boolean(marker);
    if (marker && fence === null) fence = marker;
    else if (marker === fence) fence = null;
    const heading = code ? null : /^(#{1,6})\s+(.+)$/.exec(content);
    return { number: index + 1, content, code, level: heading ? heading[1].length : 0 };
  });
}
