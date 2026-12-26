/**
 * Safe, zero-innerHTML Markdown renderer for Chrome MV3 extension pages.
 * Renders headings, bullet/numbered lists, fenced code blocks, inline code, bold, and links safely.
 */

export function renderMarkdownSafe(container, text) {
  container.textContent = '';
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      const pre = document.createElement('pre');
      pre.className = 'ms-code-block';
      const code = document.createElement('code');
      if (lang) code.dataset.lang = lang;
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Heading (# / ## / ###)
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const el = document.createElement(`h${Math.min(4, hMatch[1].length + 1)}`);
      el.className = 'ms-md-heading';
      appendInline(el, hMatch[2]);
      container.appendChild(el);
      i++;
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const ul = document.createElement('ul');
      ul.className = 'ms-md-list';
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const li = document.createElement('li');
        appendInline(li, lines[i].replace(/^\s*[-*•]\s+/, ''));
        ul.appendChild(li);
        i++;
      }
      container.appendChild(ul);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const ol = document.createElement('ol');
      ol.className = 'ms-md-list';
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const li = document.createElement('li');
        appendInline(li, lines[i].replace(/^\s*\d+\.\s+/, ''));
        ol.appendChild(li);
        i++;
      }
      container.appendChild(ol);
      continue;
    }

    // Paragraph
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      pLines.push(lines[i]);
      i++;
    }
    const p = document.createElement('p');
    p.className = 'ms-md-p';
    appendInline(p, pLines.join('\n'));
    container.appendChild(p);
  }
}

function appendInline(parent, text) {
  // Tokenize **bold**, `code`, and https:// links safely
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)<>]+)/g;
  let lastIdx = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIdx) {
      appendTextWithBreaks(parent, text.slice(lastIdx, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      parent.appendChild(strong);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.className = 'ms-inline-code';
      code.textContent = tok.slice(1, -1);
      parent.appendChild(code);
    } else if (/^https?:\/\//i.test(tok)) {
      const a = document.createElement('a');
      a.href = tok;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = tok;
      parent.appendChild(a);
    }
    lastIdx = pattern.lastIndex;
  }
  if (lastIdx < text.length) {
    appendTextWithBreaks(parent, text.slice(lastIdx));
  }
}

function appendTextWithBreaks(parent, chunk) {
  const parts = chunk.split('\n');
  parts.forEach((part, idx) => {
    if (idx > 0) parent.appendChild(document.createElement('br'));
    if (part) parent.appendChild(document.createTextNode(part));
  });
}
