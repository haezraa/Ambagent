/**
 * Self-test for the @ mention caret detection used by InputBox.
 * Imports the real helper so the scan rules are verified, not a copy of them.
 */
import { findMentionContext } from '../../frontend/src/utils/mention.js';

const fails = [];
const check = (label, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' :: ' + extra : ''}`);
  if (!ok) fails.push(label);
};

const t = (input, caret, expected) => {
  const got = findMentionContext(input, caret);
  const ok = expected === null
    ? got === null
    : got !== null && got.start === expected.start && got.query === expected.query;
  check(`"${input}" caret=${caret}`, ok, got ? `start=${got.start} query="${got.query}"` : 'null');
};

// — positive cases —
t('@', 1, { start: 0, query: '' });
t('@src', 4, { start: 0, query: 'src' });
t('@src/ind', 8, { start: 0, query: 'src/ind' });
t('tolong baca @src/index.js', 25, { start: 12, query: 'src/index.js' });
t('tolong baca @src/index.js', 23, { start: 12, query: 'src/index.' });   // mid-token caret
t('a @b', 4, { start: 2, query: 'b' });
t('newline\n@x', 10, { start: 8, query: 'x' });
t('tab\t@x', 6, { start: 4, query: 'x' });

// — negative cases —
t('foo@bar', 7, null);            // email-like, @ not after whitespace
t('@src file', 9, null);          // caret after a space → no longer in the token
t('no at sign', 10, null);
t('', 0, null);
t('   ', 3, null);
t('@a @b', 3, null);              // caret sits after the space, not inside @b
t('@a @b', 5, { start: 3, query: 'b' });   // inside the second mention

// — caret at 0 —
t('@x', 0, null);

// — selecting an earlier mention with the caret inside it —
t('@abc def', 3, { start: 0, query: 'ab' });

console.log(fails.length === 0 ? '\nALL PASS' : `\nFAILURES: ${fails.join(', ')}`);
process.exit(fails.length === 0 ? 0 : 1);
