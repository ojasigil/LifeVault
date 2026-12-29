import { Fragment } from 'react';

function renderInline(text, sources = [], onOpenDoc) {
  // Tokenize [Source: ...], **bold**, *italic*, and `code` cleanly without raw HTML injection
  const tokenRegex = /(\[Source:\s*[^\]]+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('[Source:') && part.endsWith(']')) {
      const inner = part.slice(8, -1).trim();
      const matched = sources.find((s) =>
        inner.toLowerCase().includes(s.filename.toLowerCase())
      );
      return (
        <button
          key={idx}
          type="button"
          onClick={() => matched && onOpenDoc?.(matched.document_id)}
          className={`mx-0.5 inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
            matched
              ? 'cursor-pointer border-indigo-500/40 bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25'
              : 'border-zinc-700 bg-zinc-800/70 text-zinc-300'
          }`}
          title={matched ? `Open ${matched.filename}` : inner}
        >
          {inner}
        </button>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-900 dark:text-zinc-100">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-zinc-600 dark:text-zinc-300">
          {part.slice(1, -1)}
        </em>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-mono text-xs text-indigo-600 dark:bg-zinc-800 dark:text-indigo-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function MarkdownView({ text, sources = [], onOpenDoc }) {
  if (!text) return null;

  const normalized = text.replace(/\r\n/g, '\n').replace(/<br\s*\/?>/gi, ' · ');
  const lines = normalized.split('\n');
  const blocks = [];
  let i = 0;

  const parseTableRow = (rowLine) =>
    rowLine
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const isTableSeparator = (rowLine) => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(rowLine);
  const isTableStart = (idx) =>
    idx + 1 < lines.length && lines[idx].includes('|') && isTableSeparator(lines[idx + 1]);

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push(
        <pre
          key={`code-${i}`}
          className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-900 p-3 font-mono text-xs text-zinc-200 dark:border-zinc-800 dark:bg-[#08090d]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${i}`} className="border-zinc-200 dark:border-zinc-800" />);
      i += 1;
      continue;
    }

    // Markdown Table
    if (isTableStart(i)) {
      const headers = parseTableRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-zinc-100 text-zinc-700 dark:bg-zinc-900/70 dark:text-zinc-300">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="border-b border-zinc-200 px-3 py-2 font-semibold dark:border-zinc-800">
                    {renderInline(h, sources, onOpenDoc)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/30">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 align-top">
                      {renderInline(row[cIdx] || '', sources, onOpenDoc)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (/^#{3,4}\s+/.test(line)) {
      blocks.push(
        <h4 key={`h3-${i}`} className="pt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {renderInline(line.replace(/^#{3,4}\s+/, ''), sources, onOpenDoc)}
        </h4>
      );
      i += 1;
      continue;
    }
    if (/^#{1,2}\s+/.test(line)) {
      const content = line.replace(/^#{1,2}\s+/, '');
      blocks.push(
        <h3 key={`h2-${i}`} className="pt-1.5 text-base font-semibold text-zinc-900 dark:text-zinc-100">
          {renderInline(content, sources, onOpenDoc)}
        </h3>
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1 pl-5 text-sm">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, sources, onOpenDoc)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list (preserves start number and indented sub-bullets)
    if (/^\s*\d+\.\s+/.test(line)) {
      const startNum = Number(line.match(/^\s*(\d+)\./)?.[1] || 1);
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const mainText = lines[i].replace(/^\s*\d+\.\s+/, '');
        const subBullets = [];
        i += 1;
        while (i < lines.length && /^\s{2,}[-*•]\s+/.test(lines[i])) {
          subBullets.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
          i += 1;
        }
        items.push({ mainText, subBullets });
      }
      blocks.push(
        <ol key={`ol-${i}`} start={startNum} className="list-decimal space-y-1.5 pl-5 text-sm">
          {items.map((item, idx) => (
            <li key={idx}>
              <div>{renderInline(item.mainText, sources, onOpenDoc)}</div>
              {item.subBullets.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                  {item.subBullets.map((sb, sIdx) => (
                    <li key={sIdx}>{renderInline(sb, sources, onOpenDoc)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^\s*([-*_])\1{2,}\s*$/.test(lines[i]) &&
      !isTableStart(i) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    if (paraLines.length === 0) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${i}`} className="text-sm leading-relaxed">
        {renderInline(paraLines.join(' '), sources, onOpenDoc)}
      </p>
    );
  }

  return <div className="space-y-2.5">{blocks}</div>;
}
