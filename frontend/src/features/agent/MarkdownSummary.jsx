import React from 'react';

function renderInline(text, keyPrefix) {
  const nodes = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${tokenIdx++}`}>{token.slice(2, -2)}</strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`${keyPrefix}-c-${tokenIdx++}`}>{token.slice(1, -1)}</code>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export default function MarkdownSummary({ content }) {
  if (!content || typeof content !== 'string') return null;

  const lines = content.split(/\r?\n/);
  const blocks = [];
  let listItems = [];

  const flushList = (keySuffix) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul key={`ul-${keySuffix}`} className="md-list">
          {listItems.map((item, idx) => (
            <li key={`li-${keySuffix}-${idx}`}>{renderInline(item, `li-${keySuffix}-${idx}`)}</li>
          ))}
        </ul>,
      );
      listItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    if (line.startsWith('### ')) {
      flushList(idx);
      blocks.push(
        <h3 key={`h3-${idx}`} className="md-h3">
          {renderInline(line.slice(4), `h3-${idx}`)}
        </h3>,
      );
      return;
    }

    if (line.startsWith('## ')) {
      flushList(idx);
      blocks.push(
        <h2 key={`h2-${idx}`} className="md-h2">
          {renderInline(line.slice(3), `h2-${idx}`)}
        </h2>,
      );
      return;
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2));
      return;
    }

    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="md-p">
        {renderInline(line, `p-${idx}`)}
      </p>,
    );
  });

  flushList('end');

  return <div className="assistant-reply md-summary">{blocks}</div>;
}
