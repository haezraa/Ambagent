/**
 * Caret-position helper for the `@` file mention popover in the chat input.
 *
 * An `@` starts a mention only at the beginning of the text or right after
 * whitespace, which keeps email-like text (`foo@bar`) from opening the picker.
 */

/**
 * Find the `@token` the caret currently sits in.
 *
 * @param {string} text   full textarea value
 * @param {number|null} caret  selectionStart
 * @returns {{ start: number, query: string } | null}
 *          start = index of the `@`, query = text typed after it so far
 */
export function findMentionContext(text, caret) {
  if (caret == null) return null;

  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === '@') {
      const before = i === 0 ? ' ' : text[i - 1];
      if (!/\s/.test(before)) return null;      // e.g. an email address
      return { start: i, query: text.slice(i + 1, caret) };
    }
    if (/\s/.test(ch)) return null;             // hit whitespace before any '@'
  }
  return null;
}

/**
 * Append `@path` to the draft, for the `@ Mention` button in the file viewer.
 *
 * @param {string} text  current textarea value
 * @param {string} filePath  workspace-relative path
 */
export function appendMention(text, filePath) {
  const token = `@${filePath}`;
  const base = String(text ?? '').replace(/\s+$/, '');
  return base ? `${base} ${token} ` : `${token} `;
}
