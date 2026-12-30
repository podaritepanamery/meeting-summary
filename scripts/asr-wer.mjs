/**
 * Доля верных слов распознавания по эталону: 1 минус (замены + пропуски + лишние) / слов в эталоне.
 * Регистр, знаки препинания и ё/е не считаются. Числа словами и цифрами считаются разными словами.
 *
 * node scripts/asr-wer.mjs эталон.txt распознанное.txt
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function words(text) {
  return text.toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function compare(referenceText, actualText) {
  const a = words(referenceText);
  const b = words(actualText);
  const d = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = 0; i <= a.length; i += 1) d[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1)
    for (let j = 1; j <= b.length; j += 1)
      d[i][j] = Math.min(d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), d[i - 1][j] + 1, d[i][j - 1] + 1);
  const mistakes = [];
  for (let i = a.length, j = b.length; i > 0 || j > 0; ) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      if (a[i - 1] !== b[j - 1]) mistakes.unshift(`${a[i - 1]} → ${b[j - 1]}`);
      i -= 1;
      j -= 1;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      mistakes.unshift(`${a[i - 1]} → пропуск`);
      i -= 1;
    } else {
      mistakes.unshift(`лишнее: ${b[j - 1]}`);
      j -= 1;
    }
  }
  const errors = d[a.length][b.length];
  return { correct: Math.max(0, 1 - errors / a.length), errors, total: a.length, mistakes };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [reference, actual] = process.argv.slice(2).map((path) => readFileSync(path, "utf8"));
  const result = compare(reference, actual);
  console.log(`верных слов: ${(result.correct * 100).toFixed(1)} % (ошибок ${result.errors} из ${result.total})`);
  if (result.mistakes.length) console.log(result.mistakes.join("\n"));
}
