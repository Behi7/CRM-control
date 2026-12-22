import React from 'react';
import { TranslationKey } from '@/i18n/translations';
import { ChatMessage } from '../context/AiChatContext';

export const TOOL_KEY_MAP: Record<string, TranslationKey> = {
  reference_data: 'ai_tool_reference_data',
  sales_analytics: 'ai_tool_sales_analytics',
  stage_analytics: 'ai_tool_stage_analytics',
  managers_overview: 'ai_tool_managers_overview',
  manager_detail: 'ai_tool_manager_detail',
  search_leads: 'ai_tool_search_leads',
  lead_detail: 'ai_tool_lead_detail',
  qc_calls: 'ai_tool_qc_calls',
  qc_call_detail: 'ai_tool_qc_call_detail',
  anomaly_deals: 'ai_tool_anomaly_deals',
  deal_forensic: 'ai_tool_deal_forensic',
  predictions: 'ai_tool_predictions',
};

function formatInline(str: string): React.ReactNode[] {
  const parts = str.split(/(\*\*.*?\*\*|`.*?`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900 dark:text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="bg-slate-100 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-slate-200/70 dark:border-slate-700/70 rounded px-1 py-0.5 text-[12px] font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function splitTableRow(row: string): string[] {
  const trimmed = row.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function isHorizontalRule(trimmed: string): boolean {
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed);
}

export function FormattedMessage({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push(
        <pre
          key={`code-${i}`}
          className="bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-lg p-3 overflow-x-auto text-[12px] font-mono text-slate-800 dark:text-slate-200 my-2"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      const rows: string[][] = [];
      i += 2; // skip header and separator
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`table-${i}`}
          className="overflow-x-auto my-2 rounded-lg border border-slate-200/80 dark:border-slate-800"
        >
          <table className="w-full border-collapse text-left">
            <thead className="bg-slate-50/70 dark:bg-slate-800/40 text-xs font-medium text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-slate-800">
              <tr>
                {headers.map((header, hIdx) => (
                  <th key={hIdx} className="px-3 py-1.5 text-[12px] font-medium whitespace-nowrap">
                    {formatInline(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
              {rows.map((cells, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-1.5 text-[12px] tabular-nums text-slate-700 dark:text-slate-200"
                    >
                      {formatInline(cells[cIdx] ?? '')}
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

    if (!trimmed) {
      blocks.push(<div key={`sp-${i}`} className="h-1.5" />);
    } else if (isHorizontalRule(trimmed)) {
      blocks.push(
        <hr key={`hr-${i}`} className="border-t border-slate-200/80 dark:border-slate-800 my-3" />
      );
    } else if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4
          key={`h3-${i}`}
          className="font-semibold text-slate-900 dark:text-slate-50 mt-2.5 text-[13px]"
        >
          {formatInline(trimmed.slice(4))}
        </h4>
      );
    } else if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3
          key={`h2-${i}`}
          className="font-semibold text-slate-900 dark:text-slate-50 mt-3 pb-1 text-[14px] border-b border-slate-200/80 dark:border-slate-800"
        >
          {formatInline(trimmed.slice(3))}
        </h3>
      );
    } else if (trimmed.startsWith('# ')) {
      blocks.push(
        <h2
          key={`h1-${i}`}
          className="font-semibold text-slate-900 dark:text-slate-50 mt-3 mb-0.5 text-[15px]"
        >
          {formatInline(trimmed.slice(2))}
        </h2>
      );
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      blocks.push(
        <div key={`ul-${i}`} className="flex items-start gap-2 ml-1">
          <span className="text-indigo-500 dark:text-indigo-400 font-semibold shrink-0 mt-0.5">
            •
          </span>
          <span>{formatInline(trimmed.slice(2))}</span>
        </div>
      );
    } else {
      const numberedMatch = trimmed.match(/^(\d+)\.\s+(.*)/);
      if (numberedMatch) {
        blocks.push(
          <div key={`ol-${i}`} className="flex items-start gap-2 ml-1">
            <span className="text-indigo-500 dark:text-indigo-400 font-semibold shrink-0 mt-0.5 tabular-nums">
              {numberedMatch[1]}.
            </span>
            <span>{formatInline(numberedMatch[2])}</span>
          </div>
        );
      } else {
        blocks.push(<p key={`p-${i}`}>{formatInline(line)}</p>);
      }
    }

    i += 1;
  }

  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-800 dark:text-slate-200">
      {blocks}
    </div>
  );
}

interface AiChatMessageProps {
  message: ChatMessage;
  t: (key: TranslationKey) => string;
}

export default function AiChatMessage({ message, t }: AiChatMessageProps) {
  const isUser = message.role === 'user';

  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[88%] ${
          isUser
            ? 'bg-indigo-600 text-white rounded-xl rounded-tr-sm px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap'
            : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-xl rounded-tl-sm px-4 py-3'
        }`}
      >
        {isUser ? message.text : <FormattedMessage text={message.text} />}
      </div>

      {!isUser && message.usedTools && message.usedTools.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 mt-1.5 px-1 max-w-[88%]">
          <span className="text-[10px] text-slate-400 dark:text-slate-500 mr-0.5">
            {t('ai_used_tools_label')}:
          </span>
          {message.usedTools.map((toolKey) => {
            const labelKey = TOOL_KEY_MAP[toolKey];
            return (
              <span
                key={toolKey}
                className="rounded-md px-2 py-0.5 text-[10px] font-medium bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700/70"
              >
                {labelKey ? t(labelKey) : toolKey}
              </span>
            );
          })}
        </div>
      )}

      <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 px-1 tabular-nums">
        {message.timestamp}
      </span>
    </div>
  );
}
