function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(line: string): string {
  return escapeHtml(line)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** Convert structured analyst markdown (headings, bullet lists, inline bold/code) to safe HTML */
export function renderNarrativeHtml(md: string): string {
  if (!md) return '';
  const lines = md.split(/\r?\n/);
  const parts: string[] = [];
  let inList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (line.startsWith('### ')) {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      parts.push(`<h3>${renderInline(line.slice(4))}</h3>`);
    } else if (line.startsWith('- ')) {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      parts.push(`<li>${renderInline(line.slice(2))}</li>`);
    } else {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      parts.push(`<p class="text-sm text-slate-300 leading-relaxed mb-2">${renderInline(line)}</p>`);
    }
  }

  if (inList) parts.push('</ul>');
  return parts.join('');
}
