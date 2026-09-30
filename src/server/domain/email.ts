export function normalizeEmail(e: string) {
  return e.trim().toLowerCase();
}

export function isValidEmail(e: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
}
