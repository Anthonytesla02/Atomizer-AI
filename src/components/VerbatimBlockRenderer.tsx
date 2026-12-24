import { BookOpen, FlaskConical, Lightbulb } from 'lucide-react';
import { useState } from 'react';
import type { ContentBlock } from '../types/course';

interface VerbatimBlockRendererProps {
  blocks: ContentBlock[];
}

function ExampleCard({
  block,
}: {
  block: Extract<ContentBlock, { type: 'example' }>;
}) {
  const [showSolution, setShowSolution] = useState(true);
  const [showCheckAnswer, setShowCheckAnswer] = useState(false);

  return (
    <div className="rounded-2xl border border-[#1D4ED8]/20 bg-[#F7F8FA] overflow-hidden">
      <div className="px-5 py-3.5 bg-white border-b border-[#182230]/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FlaskConical className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
          <span className="text-xs font-mono font-bold text-[#1D4ED8] uppercase tracking-wide shrink-0">
            {block.label}
          </span>
          {block.title && block.title !== block.label && (
            <span className="text-sm font-semibold text-[#182230] truncate">
              {block.title}
            </span>
          )}
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#182230]/55">
            Problem
          </p>
          <div className="text-[14.5px] leading-relaxed text-[#182230]/90 whitespace-pre-line max-w-[74ch]">
            {block.problem}
          </div>
        </div>

        {block.solution && (
          <div className="pt-3 border-t border-[#182230]/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
                Worked Solution
              </p>
              <button
                type="button"
                onClick={() => setShowSolution((v) => !v)}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                {showSolution ? 'Hide solution' : 'Show solution'}
              </button>
            </div>
            {showSolution && (
              <div className="text-[14px] leading-relaxed text-[#182230]/85 whitespace-pre-line max-w-[74ch] bg-white border border-[#182230]/10 rounded-xl p-4">
                {block.solution}
              </div>
            )}
          </div>
        )}

        {block.checkYourLearning && (
          <div className="pt-3 border-t border-[#182230]/10 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#182230]/65">
              Check Your Learning
            </p>
            <div className="text-[14px] leading-relaxed text-[#182230]/85 whitespace-pre-line max-w-[74ch]">
              {block.checkYourLearning}
            </div>
            {block.answer && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowCheckAnswer((v) => !v)}
                  className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  {showCheckAnswer ? 'Hide answer' : 'Reveal answer'}
                </button>
                {showCheckAnswer && (
                  <p className="mt-1.5 text-sm font-medium text-[#182230] bg-white border border-[#1D4ED8]/20 rounded-xl px-3.5 py-2.5 whitespace-pre-line">
                    {block.answer}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function VerbatimBlockRenderer({ blocks }: VerbatimBlockRendererProps) {
  return (
    <div className="space-y-5">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            if (block.level === 2) {
              return (
                <h2
                  key={idx}
                  className="text-xl sm:text-2xl font-bold text-[#182230] leading-snug pt-3 first:pt-0 border-t first:border-t-0 border-[#182230]/8"
                >
                  {block.text}
                </h2>
              );
            }
            if (block.level === 3) {
              return (
                <h3
                  key={idx}
                  className="text-lg font-semibold text-[#182230] leading-snug pt-2"
                >
                  {block.text}
                </h3>
              );
            }
            return (
              <h4 key={idx} className="text-base font-semibold text-[#182230]/90 pt-1">
                {block.text}
              </h4>
            );
          }

          case 'paragraph':
            return (
              <p
                key={idx}
                className="text-[15.5px] leading-[1.72] text-[#182230]/88 max-w-[74ch]"
              >
                {block.text}
              </p>
            );

          case 'list':
            return block.ordered ? (
              <ol
                key={idx}
                className="list-decimal pl-6 space-y-2 text-[15px] leading-relaxed text-[#182230]/88 max-w-[72ch]"
              >
                {block.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ol>
            ) : (
              <ul
                key={idx}
                className="list-disc pl-6 space-y-2 text-[15px] leading-relaxed text-[#182230]/88 max-w-[72ch]"
              >
                {block.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            );

          case 'equation':
            return (
              <div
                key={idx}
                className="px-5 py-4 rounded-xl bg-[#F7F8FA] border border-[#182230]/12 text-center overflow-x-auto"
              >
                <p className="font-mono text-sm sm:text-base font-medium text-[#182230] whitespace-pre-wrap">
                  {block.text}
                </p>
              </div>
            );

          case 'table':
            return (
              <div
                key={idx}
                className="rounded-xl border border-[#182230]/12 overflow-hidden bg-white"
              >
                {block.title && (
                  <div className="px-4 py-2.5 bg-[#F7F8FA] border-b border-[#182230]/10 text-xs font-semibold text-[#182230] flex items-center gap-2">
                    <BookOpen className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                    <span>{block.title}</span>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    {block.headers.length > 0 && (
                      <thead>
                        <tr className="bg-[#F7F8FA] border-b border-[#182230]/10 text-[#182230]">
                          {block.headers.map((h, hIdx) => (
                            <th
                              key={hIdx}
                              className="px-3.5 py-2.5 font-semibold whitespace-nowrap"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                    )}
                    <tbody className="divide-y divide-[#182230]/8">
                      {block.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-[#F7F8FA]/60">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="px-3.5 py-2.5 text-[#182230]/85 align-top leading-snug"
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );

          case 'example':
            return <ExampleCard key={idx} block={block} />;

          case 'callout':
            return (
              <aside
                key={idx}
                className="rounded-2xl border border-[#182230]/12 bg-[#182230]/[0.025] p-5 space-y-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#1D4ED8]">
                  <Lightbulb className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{block.title}</span>
                </div>
                <div className="space-y-2 text-[14.5px] leading-relaxed text-[#182230]/85 max-w-[74ch]">
                  {block.body.map((p, pIdx) => (
                    <p key={pIdx}>{p}</p>
                  ))}
                </div>
              </aside>
            );

          case 'figure':
            return (
              <figure
                key={idx}
                className="border border-[#182230]/12 rounded-2xl overflow-hidden bg-[#F7F8FA]"
              >
                <div className="p-4 bg-white flex items-center justify-center">
                  <img
                    src={block.capture.imageUrl}
                    alt={block.capture.caption}
                    className="max-h-96 w-auto object-contain rounded"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                  />
                </div>
                <figcaption className="px-4 py-3 border-t border-[#182230]/10 text-xs text-[#182230]/75 leading-relaxed">
                  {block.capture.caption}
                </figcaption>
              </figure>
            );
        }
      })}
    </div>
  );
}
