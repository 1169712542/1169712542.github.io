// Continue a list only at the end of an item. An empty item ends the list.
export function continueList(text, cursor) {
  if (cursor < text.length && text[cursor] !== '\n') return null;
  const start = text.lastIndexOf('\n', cursor - 1) + 1;
  const match = text.slice(start, cursor).match(/^([ \t]*)([-+*]|(\d{1,9})\.) (\[[ xX]\] )?(.*)$/);
  if (!match) return null;
  let fence = '';
  for (const [, run] of text.slice(0, start).matchAll(/^ {0,3}(`{3,}|~{3,})/gm)) {
    if (!fence) fence = run;
    else if (run.startsWith(fence)) fence = '';
  }
  if (fence) return null;
  const [, indent, bullet, number, task, content] = match;
  const next = number ? Number(number) + 1 + '.' : bullet;
  const from = content.trim() ? cursor : start;
  const insert = from === cursor ? '\n' + indent + next + ' ' + (task ? '[ ] ' : '') : '\n';
  return { from, to: cursor, insert, start: from + insert.length, end: from + insert.length };
}

// Compute the smallest replacement so the browser can undo a toolbar action in one step.
export function formatEdit(text, start, end, command, option) {
  const result = (from, to, insert, left = 0, right = insert.length) => ({
    from,
    to,
    insert,
    start: from + left,
    end: from + right,
  });
  const selected = text.slice(start, end);
  const marks = { bold: '**', italic: '*', strike: '~~', inline: '`' };
  if (Object.hasOwn(marks, command)) {
    const value =
      selected.trim() ||
      { inline: '代码', bold: '加粗文字', italic: '斜体文字', strike: '删除文字' }[command];
    const a = selected.trim() ? start + selected.indexOf(value) : start,
      b = selected.trim() ? a + value.length : end;
    const marker = marks[command];
    const tag = { bold: 'strong', italic: 'em', strike: 'del', inline: 'code' }[command];
    const html = ['<' + tag + '>', '</' + tag + '>'];
    const candidates = [[marker, marker], html];
    for (const [open, close] of candidates) {
      const left = text.slice(0, a),
        right = text.slice(b);
      // A double asterisk on each side is bold, not two italic pairs.
      if (marker === '*' && open === '*' && left.endsWith('**') && !left.endsWith('***')) continue;
      if (left.endsWith(open) && right.startsWith(close))
        return result(a - open.length, b + close.length, value);
    }
    // CommonMark disallows delimiters next to punctuation inside some Chinese sentences.
    const punctuation = /^[\p{P}\p{S}]|[\p{P}\p{S}]$/u.test(value);
    let [open, close] = command !== 'inline' && punctuation ? html : [marker, marker];
    if (command === 'inline' && value.includes('`')) {
      const size = Math.max(...value.match(/`+/g).map((x) => x.length)) + 1;
      open = '`'.repeat(size) + ' ';
      close = ' ' + '`'.repeat(size);
    }
    return result(a, b, open + value + close, open.length, open.length + value.length);
  }
  if (command === 'link') {
    const label = option.label
      .trim()
      .replace(/([\\[\]])/g, '\\$1')
      .replace(/\n/g, ' ');
    const url = option.url.trim();
    if (
      !label ||
      !/^(https?:\/\/|mailto:|#)/i.test(url) ||
      /[<>\s]/.test(url) ||
      !URL.canParse(url, 'https://example.org')
    )
      throw Error('请填写链接文字和有效的网页、邮件或锚点地址。');
    return result(start, end, '[' + label + '](<' + url + '>)', 1, 1 + label.length);
  }
  const before = text.lastIndexOf('\n', start - 1);
  const from = start === 0 ? 0 : before + 1;
  const boundary = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const after = text.indexOf('\n', boundary);
  const to = after < 0 ? text.length : after;
  const lines = text.slice(from, to).split('\n');
  const prefixes = { h2: '## ', h3: '### ', quote: '> ', bullets: '- ', task: '- [ ] ', ordered: '1. ' };
  if (Object.hasOwn(prefixes, command)) {
    const match = { ordered: /^\d+\. /, task: /^- \[[xX ]\] /, bullets: /^[-+*] (?!\[[xX ]\] )/ }[command];
    const prefix = prefixes[command];
    const remove =
      lines.every((line) => !line.trim() || (match ? match.test(line) : line.startsWith(prefix))) &&
      lines.some((line) => line.trim());
    let n = 0;
    const output = lines
      .map((line) => {
        if (!line.trim() && lines.length > 1) return line;
        if (remove) return match ? line.replace(match, '') : line.slice(prefix.length);
        const content = line.replace(/^(?:#{1,6} |> |[-+*] (?:\[[xX ]\] )?|\d+\. )/, '');
        return (command === 'ordered' ? ++n + '. ' : prefix) + (content || '文字');
      })
      .join('\n');
    // Without a blank line Markdown treats plain text as part of a preceding list or quote.
    const following = text.slice(to + 1).split('\n', 1)[0];
    const separate =
      !remove &&
      ['bullets', 'ordered', 'task', 'quote'].includes(command) &&
      following.trim() &&
      !/^(?:\s|[-+*] |\d+\. |> ?|#{1,6} )/.test(following);
    const insert = output + (separate ? '\n' : '');
    if (lines.length === 1) {
      const offset = output.length - lines[0].length;
      if (!lines[0].trim()) return result(from, to, insert, prefix.length, output.length);
      return result(
        from,
        to,
        insert,
        Math.max(0, start - from + offset),
        Math.max(0, boundary - from + offset),
      );
    }
    return result(from, to, insert, 0, output.length);
  }
  let value, focus;
  if (command === 'block') {
    focus = selected || '输入代码';
    const fence = '`'.repeat(Math.max(3, ...Array.from(focus.matchAll(/`+/g), (m) => m[0].length + 1)));
    value = fence + (option || 'text') + '\n' + focus + '\n' + fence;
  } else if (command === 'table') {
    focus = '列名一';
    value = '| 列名一 | 列名二 |\n| --- | --- |\n| 内容一 | 内容二 |';
  } else if (command === 'rule') {
    value = '---';
    focus = '';
  } else throw Error('未知的格式操作');
  // Only code blocks wrap a selection. Templates should never erase a paragraph.
  if (command !== 'block' || !selected) start = end = to;
  const lead =
    start && !text.slice(0, start).endsWith('\n\n') ? (text[start - 1] === '\n' ? '\n' : '\n\n') : '';
  const tail = text.slice(end).startsWith('\n\n') ? '' : text[end] === '\n' ? '\n' : '\n\n';
  const insert = lead + value + tail;
  const pos = focus
    ? lead.length + (command === 'block' ? value.indexOf('\n') + 1 : value.indexOf(focus))
    : insert.length;
  return result(start, end, insert, pos, pos + focus.length);
}
