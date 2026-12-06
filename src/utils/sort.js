// A-Z sorting helpers.
//
// Plain localeCompare can put lower-case names after capital letters and ignores
// numbers ("Class 10" before "Class 2"), so lists use this instead: it ignores
// capitals and stray spaces and sorts digit runs as numbers.

function chunks(value) {
  return String(value === null || value === undefined ? '' : value)
    .trim()
    .toLowerCase()
    .match(/\d+|\D+/g) || [];
}

// Compare two pieces of text for an A-Z list; returns -1, 0 or 1.
export function compareText(a, b) {
  const x = chunks(a);
  const y = chunks(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const p = x[i];
    const q = y[i];
    const bothNumbers = /^\d/.test(p) && /^\d/.test(q);
    if (bothNumbers) {
      const diff = Number(p) - Number(q);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  if (x.length !== y.length) return x.length < y.length ? -1 : 1;
  return 0;
}

// A new array sorted by several text fields in turn: sortByFields(list, [(r) => r.school, (r) => r.class]).
export function sortByFields(list, getters) {
  return [...(list || [])].sort((a, b) => {
    for (const get of getters) {
      const c = compareText(get(a), get(b));
      if (c !== 0) return c;
    }
    return compareText(a.id, b.id);
  });
}
