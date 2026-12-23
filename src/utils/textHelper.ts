/**
 * Helper utility for text case transformations
 */

/**
 * Converts a string to uppercase (Caps Lock).
 * Example: "po-12345" -> "PO-12345", "hafsah" -> "HAFSAH"
 */
export function toUpperCase(str: string | null | undefined): string {
  if (!str) return '';
  return String(str).trim().toUpperCase();
}

/**
 * Converts a string to Sentence case (first letter capitalized, rest lowercase).
 * Example: "JACKET HOODIE" -> "Jacket hoodie", "PT. FARRASI GLOBAL" -> "Pt. farrasi global"
 */
export function toSentenceCase(str: string | null | undefined): string {
  if (!str) return '';
  const trimmed = String(str).trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

