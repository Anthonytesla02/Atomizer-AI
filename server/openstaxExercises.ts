import fs from 'node:fs';
import path from 'node:path';
import type { ExerciseKind, PracticeExercise } from '../src/types/course.ts';

export interface ParsedOpenStaxExercise {
  id: string;
  sectionCode: string; // e.g. "1.1", "1.2", "2.5"
  sectionHeading: string;
  number: string;
  kind: ExerciseKind;
  prompt: string;
  officialAnswer?: string;
  figureUrl?: string;
  figureCaption?: string;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
};

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&minus;/gi, '−')
    .replace(/&times;/gi, '×')
    .replace(/&middot;|&sdot;/gi, '·')
    .replace(/&divide;/gi, '÷')
    .replace(/&plusmn;/gi, '±')
    .replace(/&approx;/gi, '≈')
    .replace(/&le;|&leq;/gi, '≤')
    .replace(/&ge;|&geq;/gi, '≥')
    .replace(/&ne;|&neq;/gi, '≠')
    .replace(/&rarr;|&rightarrow;/gi, '→')
    .replace(/&larr;|&leftarrow;/gi, '←')
    .replace(/&harr;/gi, '↔')
    .replace(/&deg;/gi, '°')
    .replace(/&Delta;/g, 'Δ')
    .replace(/&delta;/g, 'δ')
    .replace(/&theta;/g, 'θ')
    .replace(/&pi;/g, 'π')
    .replace(/&mu;/g, 'μ')
    .replace(/&lambda;/g, 'λ')
    .replace(/&rho;/g, 'ρ')
    .replace(/&sigma;/g, 'σ')
    .replace(/&alpha;/g, 'α')
    .replace(/&beta;/g, 'β')
    .replace(/&gamma;/g, 'γ')
    .replace(/&Omega;/g, 'Ω')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function toSup(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return '';
  if (trimmed.split('').every((ch) => ch in SUPERSCRIPT_MAP)) {
    return trimmed.split('').map((ch) => SUPERSCRIPT_MAP[ch]).join('');
  }
  return `^(${trimmed})`;
}

function toSub(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return '';
  if (trimmed.split('').every((ch) => ch in SUBSCRIPT_MAP)) {
    return trimmed.split('').map((ch) => SUBSCRIPT_MAP[ch]).join('');
  }
  return `_${trimmed}`;
}

function mathmlToText(html: string): string {
  let out = html;
  // Drop annotation and annotation-xml tags (TeX/presentation duplicates inside semantics)
  out = out.replace(/<annotation-xml[^>]*>[\s\S]*?<\/annotation-xml>/gi, '');
  out = out.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/gi, '');
  // Convert nested msup/msub/mfrac iteratively
  for (let pass = 0; pass < 4; pass++) {
    out = out.replace(
      /<msup[^>]*>\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*<\/msup>/gi,
      (_, base, exp) => `${stripSimpleTags(base)}${toSup(stripSimpleTags(exp))}`
    );
    out = out.replace(
      /<msub[^>]*>\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*<\/msub>/gi,
      (_, base, sub) => `${stripSimpleTags(base)}${toSub(stripSimpleTags(sub))}`
    );
    out = out.replace(
      /<mfrac[^>]*>\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*(<[^>]+>[^<]*<\/[^>]+>|[^<]+)\s*<\/mfrac>/gi,
      (_, num, den) => `(${stripSimpleTags(num)}/${stripSimpleTags(den)})`
    );
    out = out.replace(
      /<msqrt[^>]*>([\s\S]*?)<\/msqrt>/gi,
      (_, inner) => `√(${stripSimpleTags(inner)})`
    );
  }
  // Collapse whitespace inside each <math>...</math> span so split <mtext> nodes join cleanly (e.g. "27.8 m/s")
  out = out.replace(/<math\b[^>]*>([\s\S]*?)<\/math>/gi, (_, inner) => {
    const joined = decodeEntities(inner.replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .replace(/\s*\.\s*/g, '.')
      .replace(/\s*,\s*/g, ', ')
      .trim();
    return ` ${joined} `;
  });
  // HTML <sup> / <sub> outside MathML
  out = out.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner) => toSup(stripSimpleTags(inner)));
  out = out.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner) => toSub(stripSimpleTags(inner)));
  return out;
}

function stripSimpleTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

export function cleanOpenStaxRichText(html: string): string {
  let s = html;
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = mathmlToText(s);
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|li|tr)>/gi, '\n');
  s = s.replace(/<\/(td|th)>/gi, ' | ');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ ([.,;:?!])/g, '$1')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .trim();
}

function extractMainHtml(html: string): string {
  const m =
    html.match(/<div[^>]*data-type="page"[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  return m ? m[1] : html;
}

/**
 * Extracts balanced <div>...</div> starting at `startIdx` (index of `<div`).
 */
function extractBalancedDiv(html: string, startIdx: number): { content: string; endIdx: number } {
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = startIdx;
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) {
        return {
          content: html.slice(startIdx, tagRe.lastIndex),
          endIdx: tagRe.lastIndex,
        };
      }
    } else if (!m[0].endsWith('/>')) {
      depth++;
    }
  }
  return { content: html.slice(startIdx), endIdx: html.length };
}

function extractContainerByClass(html: string, className: string): string | null {
  const re = new RegExp(`<div[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>`, 'i');
  const m = re.exec(html);
  if (!m) return null;
  return extractBalancedDiv(html, m.index).content;
}

/**
 * Parses official solution map from an OpenStax chapter answer key page (`chapter-N`).
 */
export function parseOpenStaxAnswerKeyHtml(html: string): Map<string, string> {
  const main = extractMainHtml(html);
  const solMap = new Map<string, string>();
  const re = /<div[^>]*data-type="solution"[^>]*id="([^"]+)"[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(main))) {
    const rawId = m[1];
    const exId = rawId.replace(/-solution$/, '');
    const { content, endIdx } = extractBalancedDiv(main, m.index);
    re.lastIndex = endIdx;
    const solContainer = extractContainerByClass(content, 'os-solution-container') || content;
    const text = cleanOpenStaxRichText(solContainer);
    if (text) {
      solMap.set(exId, text);
    }
  }
  return solMap;
}

async function maybeDownloadExerciseFigure(
  imgSrc: string,
  courseAssetSlug: string,
  exId: string
): Promise<string | undefined> {
  try {
    const absUrl = imgSrc.startsWith('//')
      ? `https:${imgSrc}`
      : imgSrc.startsWith('/')
        ? `https://openstax.org${imgSrc}`
        : imgSrc;
    if (!/^https:\/\/(openstax|cnx)\.org\//i.test(absUrl)) return undefined;
    if (/icon|logo|data:/i.test(absUrl)) return undefined;
    const res = await fetch(absUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
    });
    if (!res.ok) return undefined;
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.startsWith('image/') || ctype.includes('svg')) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1500 || buf.length > 3_000_000) return undefined;

    const ext = ctype.includes('png') ? 'png' : ctype.includes('webp') ? 'webp' : 'jpg';
    const safeEx = exId.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const relPath = `/course-assets/${courseAssetSlug}/exercises/${safeEx}.${ext}`;
    const absPath = path.resolve(process.cwd(), 'public', relPath.slice(1));
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, buf);
    return relPath;
  } catch {
    return undefined;
  }
}

/**
 * Parses an OpenStax exercise page (`N-exercises`, `N-conceptual-questions`, or `N-problems-exercises`).
 */
export async function parseOpenStaxExercisesPage(params: {
  html: string;
  kind: ExerciseKind;
  answerMap: Map<string, string>;
  downloadFigures?: boolean;
  courseAssetSlug?: string;
}): Promise<ParsedOpenStaxExercise[]> {
  const main = extractMainHtml(params.html);

  // Collect section headings with their character offsets
  const headings: Array<{ pos: number; code: string; label: string }> = [];
  const headingRe = /<h[234][^>]*>([\s\S]*?)<\/h[234]>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(main))) {
    const label = cleanOpenStaxRichText(hm[1]);
    const codeMatch = label.match(/^(\d+\.\d+)\b/);
    if (codeMatch) {
      headings.push({ pos: hm.index, code: codeMatch[1], label });
    }
  }

  const out: ParsedOpenStaxExercise[] = [];
  const exRe = /<div[^>]*data-type="exercise"[^>]*id="([^"]+)"[^>]*>/gi;
  let em: RegExpExecArray | null;
  while ((em = exRe.exec(main))) {
    const exId = em[1];
    const exStart = em.index;
    const { content, endIdx } = extractBalancedDiv(main, exStart);
    exRe.lastIndex = endIdx;

    // Determine nearest preceding section heading
    let sectionCode = '';
    let sectionHeading = '';
    for (const h of headings) {
      if (h.pos < exStart) {
        sectionCode = h.code;
        sectionHeading = h.label;
      } else {
        break;
      }
    }

    const numMatch = content.match(/class="os-number"[^>]*>([^<]+)</i);
    const number = numMatch ? stripSimpleTags(numMatch[1]) : String(out.length + 1);

    const probContainer = extractContainerByClass(content, 'os-problem-container') || content;
    let figureUrl: string | undefined;
    let figureCaption: string | undefined;

    const imgMatch = probContainer.match(/<img[^>]+src="([^"]+)"[^>]*>/i);
    if (imgMatch && params.downloadFigures && params.courseAssetSlug) {
      const altMatch = imgMatch[0].match(/alt="([^"]*)"/i);
      figureCaption = altMatch ? decodeEntities(altMatch[1]).slice(0, 220) : undefined;
      figureUrl = await maybeDownloadExerciseFigure(
        decodeEntities(imgMatch[1]),
        params.courseAssetSlug,
        exId
      );
    }

    const prompt = cleanOpenStaxRichText(probContainer);
    if (!prompt || prompt.length < 8) continue;

    // Check inline solution or chapter answer key solution
    let officialAnswer = params.answerMap.get(exId);
    if (!officialAnswer) {
      const inlineSol = extractContainerByClass(content, 'os-solution-container');
      if (inlineSol) {
        const cleaned = cleanOpenStaxRichText(inlineSol);
        if (cleaned) officialAnswer = cleaned;
      }
    }

    out.push({
      id: `${params.kind}-${sectionCode || 'gen'}-${number}-${exId.slice(-6)}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '-'),
      sectionCode,
      sectionHeading,
      number,
      kind: params.kind,
      prompt,
      ...(officialAnswer ? { officialAnswer } : {}),
      ...(figureUrl ? { figureUrl } : {}),
      ...(figureCaption ? { figureCaption } : {}),
    });
  }

  return out;
}

/**
 * Fetches all available OpenStax Conceptual Questions, Problems & Exercises, and
 * Chapter Answer Key for a given book slug and chapter number.
 */
export async function fetchOpenStaxChapterExercises(params: {
  bookSlug: string;
  chapterNumber: number;
  downloadFigures?: boolean;
  courseAssetSlug?: string;
}): Promise<ParsedOpenStaxExercise[]> {
  const base = `https://openstax.org/books/${params.bookSlug}/pages`;
  const ch = params.chapterNumber;

  const tryFetchText = async (url: string): Promise<string | null> => {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/1.0)' },
      });
      if (!res.ok) return null;
      return await res.text();
    } catch {
      return null;
    }
  };

  // Answer key page
  const [answerHtml, conceptualHtml, problemsHtml, exercisesHtml] = await Promise.all([
    tryFetchText(`${base}/chapter-${ch}`),
    tryFetchText(`${base}/${ch}-conceptual-questions`),
    tryFetchText(`${base}/${ch}-problems-exercises`),
    tryFetchText(`${base}/${ch}-exercises`),
  ]);

  const answerMap = answerHtml ? parseOpenStaxAnswerKeyHtml(answerHtml) : new Map<string, string>();
  const all: ParsedOpenStaxExercise[] = [];

  if (conceptualHtml) {
    all.push(
      ...(await parseOpenStaxExercisesPage({
        html: conceptualHtml,
        kind: 'conceptual',
        answerMap,
        downloadFigures: params.downloadFigures,
        courseAssetSlug: params.courseAssetSlug,
      }))
    );
  }
  if (problemsHtml) {
    all.push(
      ...(await parseOpenStaxExercisesPage({
        html: problemsHtml,
        kind: 'problem',
        answerMap,
        downloadFigures: params.downloadFigures,
        courseAssetSlug: params.courseAssetSlug,
      }))
    );
  }
  if (exercisesHtml) {
    all.push(
      ...(await parseOpenStaxExercisesPage({
        html: exercisesHtml,
        kind: 'exercise',
        answerMap,
        downloadFigures: params.downloadFigures,
        courseAssetSlug: params.courseAssetSlug,
      }))
    );
  }

  return all;
}

/**
 * Extracts a section code like "1.2" or "2.5" from a lesson title or slug.
 */
export function extractSectionCode(titleOrSlug: string): string | null {
  const m = titleOrSlug.trim().match(/^(\d+\.\d+)\b/);
  if (m) return m[1];
  const slugMatch = titleOrSlug.trim().match(/^\d+-(\d+)-(\d+)-/);
  if (slugMatch) return `${slugMatch[1]}.${slugMatch[2]}`;
  return null;
}

export function toPracticeExercise(
  item: ParsedOpenStaxExercise,
  fallbackAnswer: string
): PracticeExercise {
  const answer = item.officialAnswer?.trim() || fallbackAnswer.trim();
  return {
    id: item.id,
    number: item.number,
    kind: item.kind,
    prompt: item.prompt,
    referenceAnswer: answer,
    answerSource: item.officialAnswer?.trim() ? 'openstax' : 'ai-solved',
    ...(item.figureUrl ? { figureUrl: item.figureUrl } : {}),
    ...(item.figureCaption ? { figureCaption: item.figureCaption } : {}),
  };
}
