export function normalizeText(value) {
  return String(value == null ? '' : value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}
export function tokenize(value) { return normalizeText(value).split(/[^a-z0-9]+/).filter(Boolean); }