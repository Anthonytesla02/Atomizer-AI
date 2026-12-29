import { Award, Lightbulb, ShieldCheck, Sparkles, Trophy, X, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo } from 'react';

export type CompletionVariant =
  | 'module-quiz'
  | 'topic-quiz'
  | 'workbook-conceptual'
  | 'workbook-problems'
  | 'chapter-complete'
  | 'not-passed';

interface CompletionAnimationProps {
  variant: CompletionVariant;
  title: string;
  subtitle?: string;
  percentage?: number;
  scoreLabel?: string;
  /** Used to force re-playing particles if retried */
  runKey?: string | number;
}

interface ConfettiPiece {
  id: number;
  leftPct: number;
  dx: number;
  dy: number;
  rot: number;
  delay: number;
  width: number;
  height: number;
  color: string;
  rounded: boolean;
}

const VARIANT_PALETTES: Record<Exclude<CompletionVariant, 'not-passed'>, string[]> = {
  'module-quiz': ['#1D4ED8', '#3B82F6', '#60A5FA', '#0EA5E9'],
  'topic-quiz': ['#1D4ED8', '#059669', '#D97706', '#3B82F6', '#7C3AED'],
  'workbook-conceptual': ['#D97706', '#F59E0B', '#FBBF24', '#1D4ED8'],
  'workbook-problems': ['#059669', '#10B981', '#1D4ED8', '#34D399'],
  'chapter-complete': ['#1D4ED8', '#D97706', '#059669', '#7C3AED', '#0EA5E9', '#F59E0B'],
};

function buildConfetti(variant: CompletionVariant, count: number): ConfettiPiece[] {
  if (variant === 'not-passed') return [];
  const palette = VARIANT_PALETTES[variant];
  const pieces: ConfettiPiece[] = [];
  for (let i = 0; i < count; i++) {
    // Deterministic pseudo-random spread so SSR/renders stay consistent and balanced
    const seed = (i * 9301 + 49297) % 233280;
    const r = seed / 233280;
    const side = i % 2 === 0 ? -1 : 1;
    const spread = 35 + r * 145;
    pieces.push({
      id: i,
      leftPct: variant === 'chapter-complete' ? 8 + ((i * 84) / Math.max(1, count - 1)) : 50 + side * (4 + r * 14),
      dx:
        variant === 'chapter-complete'
          ? (r - 0.5) * 90
          : side * spread,
      dy: -(75 + ((i * 37) % 95)),
      rot: side * (160 + ((i * 53) % 240)),
      delay: (i % 7) * 0.055,
      width: i % 3 === 0 ? 10 : 7,
      height: i % 3 === 0 ? 6 : 11,
      color: palette[i % palette.length],
      rounded: i % 4 === 0,
    });
  }
  return pieces;
}

export function CompletionAnimation({
  variant,
  title,
  subtitle,
  percentage,
  scoreLabel,
  runKey = 0,
}: CompletionAnimationProps) {
  const confetti = useMemo(() => {
    if (variant === 'topic-quiz') return buildConfetti(variant, 24);
    if (variant === 'workbook-problems') return buildConfetti(variant, 18);
    if (variant === 'chapter-complete') return buildConfetti(variant, 32);
    return [];
  }, [variant]);

  const cardTone =
    variant === 'workbook-conceptual'
      ? 'bg-gradient-to-br from-[#FFFBEB] via-white to-[#F7F8FA] border-[#D97706]/30'
      : variant === 'workbook-problems'
        ? 'bg-gradient-to-br from-[#ECFDF5] via-white to-[#F7F8FA] border-[#059669]/30'
        : variant === 'chapter-complete'
          ? 'bg-gradient-to-br from-[#EFF6FF] via-white to-[#FFFBEB] border-[#1D4ED8]/35'
          : variant === 'topic-quiz'
            ? 'bg-gradient-to-br from-[#EFF6FF] via-white to-[#F7F8FA] border-[#1D4ED8]/25'
            : variant === 'module-quiz'
              ? 'bg-gradient-to-br from-[#F0F7FF] via-white to-[#F7F8FA] border-[#1D4ED8]/20'
              : 'bg-[#F7F8FA] border-[#182230]/15';

  const scoreTone =
    variant === 'workbook-conceptual'
      ? 'text-[#B45309]'
      : variant === 'workbook-problems'
        ? 'text-[#047857]'
        : variant === 'not-passed'
          ? 'text-[#182230]'
          : 'text-[#1D4ED8]';

  return (
    <div
      key={`${variant}-${runKey}`}
      data-completion-variant={variant}
      className={`relative overflow-hidden rounded-2xl border p-6 text-center space-y-3 ${cardTone} ${
        variant === 'not-passed' ? 'anim-nudge-settle' : ''
      }`}
    >
      {/* Confetti / Geometric Tile Burst Layer */}
      {confetti.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {confetti.map((piece) => (
            <span
              key={piece.id}
              className="anim-confetti-piece absolute bottom-1/3"
              style={
                {
                  left: `${piece.leftPct}%`,
                  width: `${piece.width}px`,
                  height: `${piece.height}px`,
                  backgroundColor: piece.color,
                  borderRadius: piece.rounded ? '9999px' : '2px',
                  animationDelay: `${piece.delay}s`,
                  '--dx': `${piece.dx}px`,
                  '--dy': `${piece.dy}px`,
                  '--rot': `${piece.rot}deg`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Distinct Animated Centerpiece Badge per Test Type */}
      <div className="relative z-10 mx-auto flex h-20 w-20 items-center justify-center">
        {variant === 'module-quiz' && (
          <>
            {/* Orbital concentric ripples + orbiting electrons */}
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-0 rounded-full border-2 border-[#1D4ED8]/55"
            />
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-1 rounded-full border border-[#3B82F6]/45"
              style={{ animationDelay: '0.28s' }}
            />
            <div
              aria-hidden="true"
              className="anim-orbit-spin absolute -inset-2 rounded-full border border-dashed border-[#1D4ED8]/35"
            >
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[#1D4ED8] shadow-sm" />
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-[#0EA5E9]" />
            </div>
            <motion.div
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 18 }}
              className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#1D4ED8] text-white shadow-md"
            >
              <svg viewBox="0 0 24 24" className="h-7 w-7 fill-none stroke-current stroke-[2.8]" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 13l4.5 4.5L19 7" className="anim-check-draw" />
              </svg>
            </motion.div>
          </>
        )}

        {variant === 'topic-quiz' && (
          <>
            {/* Rotating starburst halo behind spring-pop Award emblem */}
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              className="anim-ray-spin absolute -inset-3 h-[104px] w-[104px] text-[#1D4ED8]/20"
            >
              {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
                <rect
                  key={deg}
                  x="48.5"
                  y="2"
                  width="3"
                  height="12"
                  rx="1.5"
                  fill="currentColor"
                  transform={`rotate(${deg} 50 50)`}
                />
              ))}
            </svg>
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-0 rounded-full border-2 border-[#1D4ED8]/50"
            />
            <motion.div
              initial={{ scale: 0.3, rotate: -18, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 280, damping: 15 }}
              className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#1D4ED8] text-white shadow-lg"
            >
              <Award className="h-8 w-8" aria-hidden="true" />
            </motion.div>
          </>
        )}

        {variant === 'workbook-conceptual' && (
          <>
            {/* Golden amber radial spark rays */}
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-0 rounded-full bg-[#F59E0B]/20"
            />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((angle, i) => (
              <span
                key={angle}
                aria-hidden="true"
                className="anim-spark-ray absolute left-1/2 top-1/2 h-6 w-1 -ml-0.5 -mt-6 rounded-full bg-[#D97706]"
                style={
                  {
                    '--angle': `${angle}deg`,
                    animationDelay: `${i * 0.04}s`,
                  } as React.CSSProperties
                }
              />
            ))}
            <motion.div
              initial={{ scale: 0.45, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 16 }}
              className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#D97706] text-white shadow-md"
            >
              <Lightbulb className="h-7 w-7" aria-hidden="true" />
            </motion.div>
          </>
        )}

        {variant === 'workbook-problems' && (
          <>
            {/* Embossed seal drop with emerald shockwave ring */}
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-0 rounded-2xl border-2 border-[#059669]/55"
              style={{ animationDelay: '0.2s' }}
            />
            <div className="anim-seal-drop relative flex h-16 w-16 items-center justify-center rounded-2xl bg-[#059669] text-white shadow-lg ring-4 ring-[#059669]/15">
              <ShieldCheck className="h-8 w-8" aria-hidden="true" />
            </div>
          </>
        )}

        {variant === 'chapter-complete' && (
          <>
            {/* Dual halo supernova + Trophy + sparkle glints */}
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute -inset-1 rounded-full border-2 border-[#D97706]/60"
            />
            <span
              aria-hidden="true"
              className="anim-ripple-out absolute inset-1 rounded-full border-2 border-[#1D4ED8]/50"
              style={{ animationDelay: '0.32s' }}
            />
            <Sparkles
              aria-hidden="true"
              className="anim-glint absolute -top-1 -right-1 h-5 w-5 text-[#D97706]"
            />
            <Sparkles
              aria-hidden="true"
              className="anim-glint absolute -bottom-1 -left-1 h-4 w-4 text-[#1D4ED8]"
              style={{ animationDelay: '0.7s' }}
            />
            <motion.div
              initial={{ scale: 0.25, y: 12, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 14 }}
              className="relative flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#059669] text-white shadow-xl"
            >
              <Trophy className="h-8 w-8" aria-hidden="true" />
            </motion.div>
          </>
        )}

        {variant === 'not-passed' && (
          <motion.div
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.3 }}
            className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#182230]/8 border border-[#182230]/20 text-[#182230]/75"
          >
            <XCircle className="h-7 w-7" aria-hidden="true" />
          </motion.div>
        )}
      </div>

      {/* Text Content */}
      <div className="relative z-10 space-y-1.5">
        <motion.h3
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.08 }}
          className="text-xl font-bold text-[#182230]"
        >
          {title}
        </motion.h3>

        {(typeof percentage === 'number' || scoreLabel) && (
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.3, delay: 0.14 }}
            className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1 font-mono tabular-nums"
          >
            {typeof percentage === 'number' && (
              <span className={`text-3xl font-bold ${scoreTone}`}>{percentage}%</span>
            )}
            {scoreLabel && (
              <span className="text-sm text-[#182230]/75">{scoreLabel}</span>
            )}
          </motion.div>
        )}

        {variant === 'not-passed' && typeof percentage === 'number' && (
          <div className="mx-auto max-w-xs pt-1 space-y-1">
            <div className="relative h-2 w-full rounded-full bg-[#182230]/10 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(0, Math.min(100, percentage))}%` }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-[#182230]/55"
              />
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-[70%] w-0.5 bg-[#1D4ED8]"
                title="70% required"
              />
            </div>
            <p className="text-[11px] text-[#182230]/60 font-mono tabular-nums">
              {Math.max(0, 70 - percentage)}% away from passing (70% line)
            </p>
          </div>
        )}

        {subtitle && (
          <p className="mx-auto max-w-md text-xs font-medium text-[#182230]/75 pt-1 leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

interface CompletionModalOverlayProps {
  variant: Exclude<CompletionVariant, 'not-passed'>;
  title: string;
  subtitle: string;
  percentage?: number;
  scoreLabel?: string;
  onClose: () => void;
}

/**
 * Full-screen subtle backdrop overlay for celebrating workbook milestones
 * (completing all Conceptual Questions or passing all Problems & Exercises).
 */
export function CompletionModalOverlay({
  variant,
  title,
  subtitle,
  percentage,
  scoreLabel,
  onClose,
}: CompletionModalOverlayProps) {
  useEffect(() => {
    const timer = window.setTimeout(() => onClose(), 5200);
    return () => window.clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#182230]/35 px-4 backdrop-blur-[2px]"
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss celebration"
          className="absolute right-3 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-white/85 text-[#182230]/65 hover:text-[#182230] hover:bg-white shadow-sm cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <CompletionAnimation
          variant={variant}
          title={title}
          subtitle={subtitle}
          percentage={percentage}
          scoreLabel={scoreLabel}
        />
      </motion.div>
    </div>
  );
}
