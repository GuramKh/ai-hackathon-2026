import React from 'react';

function renderInline(text, keyPrefix) {
  const nodes = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let lastIndex = 0;
  let match;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;
    // Emphasis can contain inline code (and vice versa for bold/italic), so render nested content.
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${key}-b`}>{renderInline(token.slice(2, -2), `${key}-b`)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code key={`${key}-c`}>{token.slice(1, -1)}</code>);
    } else {
      nodes.push(<em key={`${key}-i`}>{renderInline(token.slice(1, -1), `${key}-i`)}</em>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

const HEADING_TAGS = { 1: 'h2', 2: 'h2', 3: 'h3', 4: 'h4', 5: 'h5', 6: 'h6' };

function splitTableRow(line) {
  const inner = line.replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  // Split only on unescaped pipes; `\|` is a literal pipe inside a cell.
  return inner.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

// Georgian (Mkhedruli) letters; used to tag summaries written in the other UI language.
const GEORGIAN_RE = /[\u10A0-\u10FF]/g;
const LATIN_RE = /[A-Za-z]/g;

function detectContentLang(text) {
  const ka = (text.match(GEORGIAN_RE) || []).length;
  const en = (text.match(LATIN_RE) || []).length;
  if (ka === 0 && en === 0) return undefined;
  return ka >= en ? 'ka' : 'en';
}

const isTableRow = (line) => line.startsWith('|') && line.endsWith('|') && line.length > 1;
const isTableSeparator = (line) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line);

export default function MarkdownSummary({ content, lang }) {
  if (!content || typeof content !== 'string') return null;

  const lines = content.split(/\r?\n/).map((l) => l.trim());
  const blocks = [];
  let list = null;
  let table = null;

  const flushList = (keySuffix) => {
    if (!list) return;
    const ListTag = list.ordered ? 'ol' : 'ul';
    blocks.push(
      <ListTag key={`list-${keySuffix}`} className="md-list">
        {list.items.map((item, idx) => (
          <li key={`li-${keySuffix}-${idx}`}>{renderInline(item, `li-${keySuffix}-${idx}`)}</li>
        ))}
      </ListTag>,
    );
    list = null;
  };

  const flushTable = (keySuffix) => {
    if (!table) return;
    const [header, ...body] = table.rows;
    const hasHeader = table.hasHeader;
    blocks.push(
      <div key={`tbl-${keySuffix}`} className="md-table-wrap">
        <table className="md-table">
          {hasHeader && (
            <thead>
              <tr>
                {header.map((cell, cIdx) => (
                  <th key={cIdx}>{renderInline(cell, `th-${keySuffix}-${cIdx}`)}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {(hasHeader ? body : table.rows).map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>{renderInline(cell, `td-${keySuffix}-${rIdx}-${cIdx}`)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    table = null;
  };

  const flushAll = (key) => {
    flushList(key);
    flushTable(key);
  };

  lines.forEach((line, idx) => {
    if (!line) {
      flushAll(idx);
      return;
    }

    if (isTableRow(line)) {
      flushList(idx);
      if (!table) table = { rows: [], hasHeader: false };
      if (isTableSeparator(line)) {
        if (table.rows.length === 1) table.hasHeader = true;
        return;
      }
      table.rows.push(splitTableRow(line));
      return;
    }
    flushTable(idx);

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushList(idx);
      blocks.push(<hr key={`hr-${idx}`} className="md-hr" />);
      return;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushList(idx);
      const Tag = HEADING_TAGS[heading[1].length];
      blocks.push(
        <Tag key={`h-${idx}`} className={`md-${Tag}`}>
          {renderInline(heading[2], `h-${idx}`)}
        </Tag>,
      );
      return;
    }

    const bullet = line.match(/^[-*+]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList(idx);
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet || numbered)[1]);
      return;
    }

    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="md-p">
        {renderInline(line, `p-${idx}`)}
      </p>,
    );
  });

  flushAll('end');

  const contentLang = detectContentLang(content);
  return (
    <div
      className="assistant-reply md-summary"
      lang={contentLang && contentLang !== lang ? contentLang : undefined}
    >
      {blocks}
    </div>
  );
}
