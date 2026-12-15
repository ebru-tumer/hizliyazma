// m5bilisim hız testindeki formüllerin aynısı. Sonuçlar sunucuda hesaplanır.
const { WORDS } = require('./words');
const WORD_SET = new Set(WORDS);
const LETTERS = new Set('abcçdefgğhıijklmnoöprsştuüvyzqwx'.split(''));

function score(words, typed, wrongChars) {
  if (!Array.isArray(words) || !Array.isArray(typed)) return null;
  if (typed.length > words.length || typed.length > 400) return null;
  let correct = 0, wrong = 0, correctKeys = 0, wrongKeys = 0;
  const correctChars = {};
  for (let i = 0; i < typed.length; i++) {
    const t = typeof typed[i] === 'string' ? typed[i].slice(0, 40) : '';
    const w = words[i];
    if (t === w) {
      correct++;
      correctKeys += w.length + 1;
      for (const c of w) correctChars[c] = (correctChars[c] || 0) + 1;
    } else {
      wrong++;
      wrongKeys += w.length;
    }
  }
  const wrongMap = {};
  if (typeof wrongChars === 'string') {
    for (const c of wrongChars.slice(0, 2000)) {
      if (LETTERS.has(c)) wrongMap[c] = (wrongMap[c] || 0) + 1;
    }
  }
  const total = correct + wrong;
  return {
    dbk: Math.round(correctKeys / 5),
    total,
    correct,
    wrong,
    errorRate: total ? +((100 * wrong) / total).toFixed(2) : 0,
    correctKeys,
    wrongKeys,
    keystrokes: correctKeys + wrongKeys,
    keyErrorRate: correctKeys ? +((100 * wrong) / correctKeys).toFixed(2) : 0,
    correctChars,
    wrongChars: wrongMap,
  };
}

function validWordList(words) {
  return (
    Array.isArray(words) &&
    words.length > 0 &&
    words.length <= WORDS.length &&
    new Set(words).size === words.length &&
    words.every((w) => WORD_SET.has(w))
  );
}

function cleanName(n) {
  if (typeof n !== 'string') return '';
  return n.replace(/[<>&"'`\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}

module.exports = { score, validWordList, cleanName };
