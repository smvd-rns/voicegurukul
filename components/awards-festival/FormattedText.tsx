'use client';

import React from 'react';

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-bold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={i} className="font-bold text-slate-900">
          {part.slice(1, -1)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

/**
 * Lightweight, safe formatter for festival descriptions, guidelines, and award qualifications.
 * Supports #, ##, ### headings, **bold**, - / * bullet lists, and 1. numbered lists.
 */
export default function FormattedText({
  text,
  className = '',
}: {
  text?: string | null;
  className?: string;
}) {
  if (!text) return null;

  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let bulletItems: string[] = [];
  let numberedItems: string[] = [];

  const flushBullets = (keyPrefix: number) => {
    if (bulletItems.length === 0) return;
    elements.push(
      <ul key={`ul-${keyPrefix}`} className="list-disc pl-5 space-y-1 my-1.5">
        {bulletItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineBold(item)}
          </li>
        ))}
      </ul>
    );
    bulletItems = [];
  };

  const flushNumbered = (keyPrefix: number) => {
    if (numberedItems.length === 0) return;
    elements.push(
      <ol key={`ol-${keyPrefix}`} className="list-decimal pl-5 space-y-1 my-1.5">
        {numberedItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineBold(item)}
          </li>
        ))}
      </ol>
    );
    numberedItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();

    if (!line) {
      // Only flush lists if the next non-empty line is not a continuation of the same list type
      const nextNonEmpty = lines.slice(idx + 1).find((l) => l.trim().length > 0)?.trim() || '';
      if (!/^[-*•]\s+/.test(nextNonEmpty)) {
        flushBullets(idx);
      }
      if (!/^\d+[.)]\s+/.test(nextNonEmpty)) {
        flushNumbered(idx);
      }
      return;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushBullets(idx);
      flushNumbered(idx);
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      elements.push(
        <h4
          key={`h-${idx}`}
          className={`font-black text-slate-900 mt-3 mb-1 ${
            level === 1 ? 'text-base sm:text-lg' : level === 2 ? 'text-sm sm:text-base' : 'text-xs sm:text-sm'
          }`}
        >
          {renderInlineBold(content)}
        </h4>
      );
      return;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushNumbered(idx);
      bulletItems.push(bulletMatch[1]);
      return;
    }

    const numMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (numMatch) {
      flushBullets(idx);
      numberedItems.push(numMatch[1]);
      return;
    }

    flushBullets(idx);
    flushNumbered(idx);
    elements.push(
      <p key={`p-${idx}`} className="leading-relaxed my-1">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushBullets(lines.length);
  flushNumbered(lines.length);

  return <div className={className}>{elements}</div>;
}
