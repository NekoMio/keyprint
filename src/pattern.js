// Each comparison is [fingerprint nibble, literal 0..15 or 16 + earlier position].
export function parsePattern(input) {
  const parts = input.trim().split('|');
  if (input.length > 256 || parts.length > 16) throw Error('最多 256 个字符、16 条规则');
  return parts.map(part => {
    if (!part || /[^a-z0-9(){}]/i.test(part)) throw Error('请输入规则，多个规则用 | 分隔，不要加空格');
    const text = part.toUpperCase();
    let i = 0;
    let expanded = '';
    while (i < text.length) {
      const token = /^(?:([A-Z0-9])|\(([A-Z0-9]+)\))(?:\{([0-9]+)\})?/.exec(text.slice(i));
      if (!token) throw Error('分组和重复格式有误，例如 (XY){3} 或 A{4}');
      const unit = token[1] ?? token[2];
      const count = Number(token[3] ?? 1);
      if (!count || expanded.length + unit.length * count > 40) throw Error('每条规则展开后须为 1–40 位，重复次数须为正整数');
      expanded += unit.repeat(count);
      i += token[0].length;
    }
    const tests = [];
    const start = 40 - expanded.length;
    for (let j = 0; j < expanded.length; j++) {
      const digit = parseInt(expanded[j], 16);
      const first = expanded.indexOf(expanded[j]);
      if (!Number.isNaN(digit)) tests.push([start + j, digit]);
      else if (first !== j) tests.push([start + j, 16 + start + first]);
    }
    return { text, tests, length: expanded.length, expanded };
  });
}

function nibble(words, i) {
  return (words[i >> 3] >>> (28 - (i & 7) * 4)) & 15;
}

export function match(words, rules) {
  outer: for (const rule of rules) {
    for (const [i, value] of rule.tests) {
      if (nibble(words, i) !== (value < 16 ? value : nibble(words, value - 16))) continue outer;
    }
    return rule;
  }
}
