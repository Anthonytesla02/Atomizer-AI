import { Bot, GripHorizontal, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiBase';
import type { CourseRecord, LessonData } from '../types/course';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface FloatingTutorAvatarProps {
  course: CourseRecord | null;
  lessons: LessonData[];
  activeLessonIndex: number;
  activeModuleIndex: number;
}

const POS_STORAGE_KEY = 'atomize_tutor_avatar_pos_v1';
const AVATAR_SIZE = 56;
const MARGIN = 16;

interface AvatarPos {
  x: number;
  y: number;
}

function clampPosition(pos: AvatarPos): AvatarPos {
  if (typeof window === 'undefined') return pos;
  const maxX = Math.max(MARGIN, window.innerWidth - AVATAR_SIZE - MARGIN);
  const bottomReserve = window.innerWidth < 768 ? 78 : 20;
  const maxY = Math.max(72, window.innerHeight - AVATAR_SIZE - bottomReserve);
  return {
    x: Math.max(MARGIN, Math.min(pos.x, maxX)),
    y: Math.max(72, Math.min(pos.y, maxY)),
  };
}

function getDefaultPosition(): AvatarPos {
  if (typeof window === 'undefined') return { x: 24, y: 500 };
  const bottomReserve = window.innerWidth < 768 ? 84 : 24;
  return clampPosition({
    x: window.innerWidth - AVATAR_SIZE - 20,
    y: window.innerHeight - AVATAR_SIZE - bottomReserve,
  });
}

function loadSavedPosition(): AvatarPos {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AvatarPos>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return clampPosition({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // ignore storage errors
  }
  return getDefaultPosition();
}

function renderInlineBold(line: string, keyPrefix: string) {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-[#182230]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function renderSafeTutorText(text: string) {
  const lines = text.split(/\r?\n/);
  const blocks: Array<
    | { type: 'p'; text: string }
    | { type: 'ul'; items: string[] }
  > = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const bulletMatch = line.match(/^(?:\*|-|•)\s+(.+)$/);
    if (bulletMatch) {
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'ul') {
        last.items.push(bulletMatch[1]);
      } else {
        blocks.push({ type: 'ul', items: [bulletMatch[1]] });
      }
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }

  return blocks.map((block, i) =>
    block.type === 'ul' ? (
      <ul key={`ul-${i}`} className="list-disc pl-4 space-y-1">
        {block.items.map((item, j) => (
          <li key={`li-${i}-${j}`}>{renderInlineBold(item, `${i}-${j}`)}</li>
        ))}
      </ul>
    ) : (
      <p key={`p-${i}`}>{renderInlineBold(block.text, `${i}`)}</p>
    )
  );
}

export function FloatingTutorAvatar({
  course,
  lessons,
  activeLessonIndex,
  activeModuleIndex,
}: FloatingTutorAvatarProps) {
  const [pos, setPos] = useState<AvatarPos>(loadSavedPosition);
  const [open, setOpen] = useState(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>('');
  const [scopeMode, setScopeMode] = useState<'module' | 'lesson'>('module');
  const [messagesByScope, setMessagesByScope] = useState<Record<string, ChatMessage[]>>({});
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedQuestion, setFailedQuestion] = useState<string | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Sync default lesson when user navigates to a new lesson
  const currentLesson = lessons[activeLessonIndex] || lessons[0] || null;
  useEffect(() => {
    if (currentLesson) {
      setSelectedLessonId(currentLesson.id);
    }
  }, [currentLesson?.id]);

  // Keep avatar inside viewport on resize
  useEffect(() => {
    const handleResize = () => setPos((prev) => clampPosition(prev));
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const targetLesson = useMemo(() => {
    if (!lessons.length) return null;
    return lessons.find((l) => l.id === selectedLessonId) || currentLesson || lessons[0];
  }, [lessons, selectedLessonId, currentLesson]);

  const targetModule = useMemo(() => {
    if (!targetLesson?.modules?.length) return null;
    if (targetLesson.id === currentLesson?.id) {
      return targetLesson.modules[activeModuleIndex] || targetLesson.modules[0];
    }
    return targetLesson.modules[0];
  }, [targetLesson, currentLesson?.id, activeModuleIndex]);

  const activeScopeKey = useMemo(() => {
    if (!targetLesson) return 'none';
    if (scopeMode === 'module' && targetModule) {
      return `${course?.id || 'c'}:${targetLesson.id}:${targetModule.id}`;
    }
    return `${course?.id || 'c'}:${targetLesson.id}:full`;
  }, [course?.id, targetLesson, targetModule, scopeMode]);

  const messages = messagesByScope[activeScopeKey] || [];

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, loading, open]);

  if (!course || !targetLesson) {
    return null;
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (Math.hypot(dx, dy) >= 6) {
      state.moved = true;
    }
    if (state.moved) {
      setPos(clampPosition({ x: state.originX + dx, y: state.originY + dy }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }
    if (state.moved) {
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      const finalPos = clampPosition({ x: state.originX + dx, y: state.originY + dy });
      setPos(finalPos);
      try {
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore storage errors
      }
    } else {
      setOpen((prev) => !prev);
      setErrorMsg(null);
    }
  };

  const contextText = (
    scopeMode === 'module' && targetModule?.rawText?.trim()
      ? targetModule.rawText
      : targetLesson.rawText ||
        (targetLesson.modules?.map((m) => m.rawText).join('\n\n') || '')
  ).trim();

  const sendQuestion = async (rawQuestion: string, options?: { isRetry?: boolean }) => {
    const q = rawQuestion.trim();
    if (!q || loading) return;
    if (!contextText) {
      setErrorMsg('No lesson text is loaded yet for this selection.');
      return;
    }

    setErrorMsg(null);
    setFailedQuestion(null);
    if (!options?.isRetry) {
      setInput('');
    }
    const priorHistory = (
      options?.isRetry && messages[messages.length - 1]?.role === 'user'
        ? messages.slice(0, -1)
        : messages
    ).map((m) => ({ role: m.role, text: m.text }));

    if (!options?.isRetry) {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: q,
      };
      setMessagesByScope((prev) => ({
        ...prev,
        [activeScopeKey]: [...(prev[activeScopeKey] || []), userMsg],
      }));
    }
    setLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 30_000);

    try {
      const res = await fetch(buildApiUrl('/api/tutor/ask'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          courseTitle: course.title,
          lessonTitle: targetLesson.title,
          moduleTitle: scopeMode === 'module' && targetModule ? targetModule.title : undefined,
          contextText,
          question: q,
          history: priorHistory,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Could not reach the Lesson Tutor server. Check your internet connection and try again.'
        );
      }
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Could not get an answer from the tutor.');
      }
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: data.answer,
      };
      setMessagesByScope((prev) => ({
        ...prev,
        [activeScopeKey]: [...(prev[activeScopeKey] || []), assistantMsg],
      }));
    } catch (err: unknown) {
      setFailedQuestion(q);
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorMsg('The tutor took too long to respond. Please tap Retry.');
      } else if (err instanceof SyntaxError) {
        setErrorMsg(
          'Could not reach the Lesson Tutor server. Check your internet connection and try again.'
        );
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to reach lesson tutor right now.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  // Compute safe desktop pop-up anchoring next to avatar without clipping off-screen
  const isRightSide = typeof window !== 'undefined' ? pos.x > window.innerWidth / 2 : true;
  const isTopHalf = typeof window !== 'undefined' ? pos.y < window.innerHeight / 2 : false;
  const popupDesktopStyle =
    typeof window !== 'undefined' && window.innerWidth >= 640
      ? {
          left: isRightSide
            ? Math.max(16, pos.x - 360)
            : Math.min(window.innerWidth - 396, pos.x),
          ...(isTopHalf
            ? { top: Math.min(window.innerHeight - 240, pos.y + AVATAR_SIZE + 12) }
            : { bottom: Math.max(16, window.innerHeight - pos.y + 12) }),
        }
      : undefined;

  return (
    <>
      {/* Movable Floating Avatar Button */}
      <button
        type="button"
        aria-label={open ? 'Close Lesson AI Tutor' : 'Open Lesson AI Tutor (drag to move)'}
        title="Ask Lesson Tutor · Drag to move"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          touchAction: 'none',
        }}
        className={`fixed z-50 w-14 h-14 rounded-full items-center justify-center transition-colors shadow-lg cursor-grab active:cursor-grabbing ${
          open
            ? 'hidden sm:flex bg-[#182230] text-white border-2 border-[#182230]'
            : 'flex bg-[#1D4ED8] text-white border-2 border-white hover:bg-[#1E40AF]'
        }`}
      >
        {open ? <X className="w-5 h-5" aria-hidden="true" /> : <Bot className="w-6 h-6" aria-hidden="true" />}
      </button>

      {/* Lesson-Grounded Tutor Chat Pop-up */}
      {open && (
        <div
          role="dialog"
          aria-label="Lesson AI Tutor Chat"
          style={popupDesktopStyle}
          className="fixed z-50 inset-x-3 bottom-[calc(4.5rem+var(--safe-bottom))] sm:inset-auto sm:w-[380px] max-h-[70vh] sm:max-h-[540px] bg-white border border-[#182230]/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#182230]/10 bg-[#F7F8FA] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bot className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#182230] leading-none">
                    Lesson AI Tutor
                  </p>
                  <p className="text-[11px] text-[#182230]/60 mt-0.5 truncate">
                    Strictly grounded in selected lesson text
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear chat for this lesson"
                    onClick={() => {
                      setMessagesByScope((prev) => ({ ...prev, [activeScopeKey]: [] }));
                      setErrorMsg(null);
                      setFailedQuestion(null);
                    }}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#182230]/55 hover:text-[#182230] hover:bg-[#182230]/6 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close tutor"
                  onClick={() => setOpen(false)}
                  className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#182230]/60 hover:bg-[#182230]/8 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Lesson & Scope Picker */}
            <div className="flex items-center gap-2">
              <select
                aria-label="Select lesson to ask about"
                value={targetLesson.id}
                onChange={(e) => setSelectedLessonId(e.target.value)}
                className="flex-1 min-w-0 text-xs bg-white border border-[#182230]/15 rounded-lg px-2.5 py-1.5 text-[#182230] focus:outline-none focus:border-[#1D4ED8]"
              >
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>

              {targetLesson.modules && targetLesson.modules.length > 1 && (
                <select
                  aria-label="Tutor scope"
                  value={scopeMode}
                  onChange={(e) => setScopeMode(e.target.value as 'module' | 'lesson')}
                  className="text-xs bg-white border border-[#182230]/15 rounded-lg px-2 py-1.5 text-[#182230] focus:outline-none focus:border-[#1D4ED8] shrink-0"
                >
                  <option value="module">This Module</option>
                  <option value="lesson">Full Lesson</option>
                </select>
              )}
            </div>
          </div>

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[190px] bg-white">
            {messages.length === 0 ? (
              <div className="space-y-3 pt-1">
                <p className="text-xs text-[#182230]/70 leading-relaxed">
                  Ask anything about{' '}
                  <span className="font-semibold text-[#182230]">
                    {scopeMode === 'module' && targetModule
                      ? targetModule.title
                      : targetLesson.title}
                  </span>
                  . I answer using only this lesson&apos;s actual text, examples, and formulas.
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    'Explain this simply step by step',
                    'Walk through the worked example here',
                    'List the key formulas & definitions',
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="text-left text-xs px-3 py-2 rounded-xl bg-[#F7F8FA] border border-[#182230]/12 text-[#182230] hover:border-[#1D4ED8] transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#1D4ED8] text-white whitespace-pre-wrap'
                        : 'bg-[#F7F8FA] border border-[#182230]/10 text-[#182230] space-y-1.5'
                    }`}
                  >
                    {msg.role === 'assistant' ? renderSafeTutorText(msg.text) : msg.text}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl px-3.5 py-2.5 text-xs bg-[#F7F8FA] border border-[#182230]/10 text-[#182230]/65">
                  Checking lesson text…
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl px-3 py-2.5 text-xs bg-[#F7F8FA] border border-[#182230]/20 text-[#182230] flex items-start justify-between gap-3"
              >
                <span className="leading-relaxed">{errorMsg}</span>
                {failedQuestion && (
                  <button
                    type="button"
                    onClick={() => void sendQuestion(failedQuestion, { isRetry: true })}
                    disabled={loading}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D4ED8] text-white font-semibold hover:bg-[#1D4ED8]/90 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="p-3 border-t border-[#182230]/10 bg-[#F7F8FA] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about this lesson…"
              aria-label="Ask a question about this lesson"
              className="flex-1 min-w-0 min-h-[42px] px-3 py-2 text-xs bg-white border border-[#182230]/15 rounded-xl text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send question"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-[#1D4ED8] text-white hover:bg-[#1D4ED8]/90 disabled:bg-[#182230]/15 disabled:text-[#182230]/40 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          <div className="px-4 py-1.5 bg-[#F7F8FA] border-t border-[#182230]/6 flex items-center justify-center gap-1 text-[10px] text-[#182230]/45">
            <GripHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Drag the floating tutor button anywhere on screen</span>
          </div>
        </div>
      )}
    </>
  );
}
