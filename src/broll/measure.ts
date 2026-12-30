// Text fitting for the cards. Advance widths of Geist at the card weight,
// in thousandths of the type size, for the characters from space to tilde. Fixed
// numbers keep every render identical and need no measuring in the browser.
const ADVANCE = [
  230, 254, 387, 582, 667, 824, 700, 202, 319, 319, 422, 569, 234, 417, 234, 519, 691, 444, 651, 647, 654, 668, 624, 543, 660,
  628, 310, 310, 550, 551, 550, 589, 959, 726, 701, 732, 714, 620, 603, 736, 721, 298, 625, 685, 588, 912, 750, 773, 670, 767,
  696, 679, 596, 702, 726, 1010, 682, 628, 590, 387, 498, 387, 459, 561, 276, 591, 631, 594, 631, 602, 443, 631, 609, 279, 327,
  643, 310, 898, 609, 615, 631, 631, 422, 566, 441, 605, 604, 847, 645, 583, 580, 406, 292, 406, 523,
];
export const TRACKING = -0.045;

// Width of one line in ems.
export const emWidth = (text: string) =>
  [...text.normalize("NFD").replace(/\p{M}/gu, "")].reduce((sum, char) => sum + (ADVANCE[char.codePointAt(0)! - 32] ?? 700) / 1000 + TRACKING, 0);

export function wrapLines(text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && emWidth(joined) * size <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

// One size for every part of a card: the target, reduced until the longest word
// fits the width and no part runs past maxLines.
export function fitParts(parts: string[], target: number, width: number, maxLines = 3): number {
  const words = parts.flatMap(part => part.split(/\s+/).filter(Boolean));
  let size = Math.min(target, ...words.map(word => width / emWidth(word)));
  while (size > target * 0.3 && parts.some(part => wrapLines(part, size, width).length > maxLines)) size *= 0.96;
  return size;
}
