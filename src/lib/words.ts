/** Words joined as in a sentence: "a", "a and b", "a, b and c". */
export const andList = (items: string[]) =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
