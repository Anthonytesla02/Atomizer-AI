import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { GoogleGenAI } from '@google/genai';
import type {
  CapturedAsset,
  ContentBlock,
  FullCourseBundle,
  LessonData,
  LessonModule,
  QuizQuestion,
} from '../src/types/course.ts';

const COURSE_JSON_PATH = path.resolve(process.cwd(), 'src', 'data', 'chemistry2e.json');
const ASSET_BASE_DIR = path.resolve(process.cwd(), 'public', 'course-assets', 'chemistry-2e');
const HTML_CACHE_DIR = path.resolve(process.cwd(), 'scripts', '.cache-chem-html');
const MODULE_QUIZ_CACHE_PATH = path.resolve(process.cwd(), 'scripts', '.cache-chem-module-quizzes.json');

const SUB_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ',
  n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ',
};

const SUP_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  n: 'ⁿ', i: 'ⁱ',
};

function toSubscript(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.length <= 6 && [...s].every((c) => SUB_MAP[c])) {
    return [...s].map((c) => SUB_MAP[c]).join('');
  }
  return `_${s}`;
}

function toSuperscript(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.length <= 6 && [...s].every((c) => SUP_MAP[c])) {
    return [...s].map((c) => SUP_MAP[c]).join('');
  }
  return `^${s}`;
}

function cleanText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
}

function mathNodeToText($: cheerio.CheerioAPI, node: AnyNode): string {
  if (node.type === 'text') {
    return (node as { data?: string }).data || '';
  }
  if (node.type !== 'tag') return '';
  const el = node as Element;
  const tag = el.name.toLowerCase();
  const kids = $(el).contents().toArray();

  if (tag === 'annotation' || tag === 'annotation-xml') return '';
  if (tag === 'semantics') {
    return kids.length > 0 ? mathNodeToText($, kids[0]) : '';
  }
  if (tag === 'msub' && kids.length >= 2) {
    return `${mathNodeToText($, kids[0])}${toSubscript(mathNodeToText($, kids[1]))}`;
  }
  if (tag === 'msup' && kids.length >= 2) {
    return `${mathNodeToText($, kids[0])}${toSuperscript(mathNodeToText($, kids[1]))}`;
  }
  if (tag === 'msubsup' && kids.length >= 3) {
    return `${mathNodeToText($, kids[0])}${toSubscript(mathNodeToText($, kids[1]))}${toSuperscript(mathNodeToText($, kids[2]))}`;
  }
  if (tag === 'mfrac' && kids.length >= 2) {
    const num = cleanText(mathNodeToText($, kids[0]));
    const den = cleanText(mathNodeToText($, kids[1]));
    if (num.length <= 8 && den.length <= 8) return `${num}/${den}`;
    return `(${num}) / (${den})`;
  }
  if (tag === 'msqrt') {
    return `√(${cleanText(kids.map((k) => mathNodeToText($, k)).join(''))})`;
  }
  if (tag === 'mroot' && kids.length >= 2) {
    return `√[${cleanText(mathNodeToText($, kids[1]))}](${cleanText(mathNodeToText($, kids[0]))})`;
  }
  if (tag === 'mover' && kids.length >= 2) {
    return cleanText(mathNodeToText($, kids[0]));
  }
  if (tag === 'munder' && kids.length >= 2) {
    return `${cleanText(mathNodeToText($, kids[0]))}(${cleanText(mathNodeToText($, kids[1]))})`;
  }
  if (tag === 'mtable') {
    return kids
      .map((tr) =>
        $(tr)
          .children('mtd')
          .toArray()
          .map((td) => cleanText(mathNodeToText($, td)))
          .join('  ')
      )
      .filter(Boolean)
      .join('\n');
  }
  if (tag === 'mspace') return ' ';
  const inner = kids.map((k) => mathNodeToText($, k)).join('');
  if (tag === 'mo') {
    const op = inner.trim();
    if (/^[=+\-−×÷→←⇌≈≠<>≤≥⋅·]$/.test(op)) return ` ${op} `;
  }
  return inner;
}

function richNodeToText($: cheerio.CheerioAPI, node: AnyNode): string {
  if (node.type === 'text') {
    return (node as { data?: string }).data || '';
  }
  if (node.type !== 'tag') return '';
  const el = node as Element;
  const tag = el.name.toLowerCase();

  if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg') return '';
  if (tag === 'math') return mathNodeToText($, el);
  if (tag === 'br') return ' ';
  if (tag === 'sub') {
    return toSubscript($(el).contents().toArray().map((k) => richNodeToText($, k)).join(''));
  }
  if (tag === 'sup') {
    return toSuperscript($(el).contents().toArray().map((k) => richNodeToText($, k)).join(''));
  }
  if (tag === 'img') return '';
  return $(el).contents().toArray().map((k) => richNodeToText($, k)).join('');
}

function extractInlineText($: cheerio.CheerioAPI, el: Element): string {
  return cleanText(richNodeToText($, el));
}

function slugFromSourceUrl(sourceUrl: string | undefined, fallbackId: string): string {
  if (sourceUrl) {
    const m = sourceUrl.match(/\/pages\/([^/?#]+)/i);
    if (m) return m[1].toLowerCase();
  }
  return fallbackId.replace(/^\d+-/, '').toLowerCase();
}

function getLocalAssetsForSlug(slug: string): string[] {
  const dir = path.join(ASSET_BASE_DIR, slug);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !f.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((f) => `/course-assets/chemistry-2e/${slug}/${f}`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchHtmlCached(url: string, slug: string): Promise<string> {
  fs.mkdirSync(HTML_CACHE_DIR, { recursive: true });
  const cachePath = path.join(HTML_CACHE_DIR, `${slug}.html`);
  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath, 'utf8');
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/2.0)' },
      });
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < 3) {
          await sleep(1500 * (attempt + 1));
          continue;
        }
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const html = await res.text();
      fs.writeFileSync(cachePath, html, 'utf8');
      return html;
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error(`Failed to fetch ${url}`);
}

async function downloadMissingFigure(srcUrl: string, slug: string, index: number): Promise<string | null> {
  try {
    const absUrl = srcUrl.startsWith('//')
      ? `https:${srcUrl}`
      : srcUrl.startsWith('/')
        ? `https://openstax.org${srcUrl}`
        : srcUrl;
    if (!/^https:\/\/(openstax|cnx)\.org\//i.test(absUrl)) return null;
    if (/logo|icon|data:/i.test(absUrl)) return null;

    const res = await fetch(absUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AtomizeCourseBuilder/2.0)' },
    });
    if (!res.ok) return null;
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.startsWith('image/') || ctype.includes('svg')) return null;

    const ext = ctype.includes('png') ? 'png' : ctype.includes('webp') ? 'webp' : 'jpg';
    const dir = path.join(ASSET_BASE_DIR, slug);
    fs.mkdirSync(dir, { recursive: true });
    const fileName = `fig-${index + 1}.${ext}`;
    const fullPath = path.join(dir, fileName);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 400) return null;
    fs.writeFileSync(fullPath, buf);
    return `/course-assets/chemistry-2e/${slug}/${fileName}`;
  } catch {
    return null;
  }
}

interface ParsedPageResult {
  learningObjectives: string[];
  blocks: ContentBlock[];
  rawText: string;
  figureCount: number;
  exampleCount: number;
  tableCount: number;
}

function parseTableBlock($: cheerio.CheerioAPI, tableEl: Element, title?: string): ContentBlock | null {
  const $t = $(tableEl);
  const headers: string[] = [];
  $t.find('thead tr').first().find('th, td').each((_, cell) => {
    headers.push(extractInlineText($, cell));
  });

  const rows: string[][] = [];
  $t.find('tbody tr').each((_, tr) => {
    const cells: string[] = [];
    $(tr).find('td, th').each((__, cell) => {
      cells.push(extractInlineText($, cell));
    });
    if (cells.some((c) => c.length > 0)) {
      rows.push(cells);
    }
  });

  if (headers.length === 0 && rows.length > 0) {
    headers.push(...rows.shift()!);
  }
  if (headers.length === 0 && rows.length === 0) return null;

  const caption =
    title ||
    cleanText($t.find('caption').first().text()) ||
    cleanText($t.closest('.os-table').find('.os-table-title, .os-title').first().text());

  return {
    type: 'table',
    ...(caption ? { title: caption } : {}),
    headers,
    rows,
  };
}

function parseExampleBlock($: cheerio.CheerioAPI, exEl: Element): ContentBlock | null {
  const $ex = $(exEl);
  const label = cleanText(
    `${$ex.find('> header .os-title-label').first().text()} ${$ex.find('> header .os-number').first().text()}`
  ) || 'Worked Example';

  const body = $ex.find('.body').first().length ? $ex.find('.body').first() : $ex.find('> section').first();
  if (!body.length) return null;

  // Walk child nodes inside example body to segment into Title / Problem / Solution / Check Your Learning / Answer
  type Seg = 'problem' | 'solution' | 'check' | 'answer';
  let seg: Seg = 'problem';
  let title = '';
  const problemLines: string[] = [];
  const solutionLines: string[] = [];
  const checkLines: string[] = [];
  const answerLines: string[] = [];

  const pushText = (txt: string) => {
    const clean = cleanText(txt);
    if (!clean) return;
    if (seg === 'problem') problemLines.push(clean);
    else if (seg === 'solution') solutionLines.push(clean);
    else if (seg === 'check') checkLines.push(clean);
    else answerLines.push(clean);
  };

  let inlineBuf = '';
  const flushInline = () => {
    if (inlineBuf.trim()) {
      pushText(inlineBuf);
      inlineBuf = '';
    }
  };

  const INLINE_TAGS = new Set(['span', 'strong', 'em', 'b', 'i', 'sub', 'sup', 'a', 'math', 'code', 'abbr']);

  const handleNode = (node: AnyNode) => {
    if (node.type === 'text') {
      inlineBuf += (node as { data?: string }).data || '';
      return;
    }
    if (node.type !== 'tag') return;
    const el = node as Element;
    const tag = el.name.toLowerCase();
    const $el = $(el);

    if (INLINE_TAGS.has(tag)) {
      inlineBuf += richNodeToText($, el);
      return;
    }

    flushInline();

    if (tag === 'h3' || tag === 'h4' || tag === 'h5') {
      const h = extractInlineText($, el);
      const hl = h.toLowerCase();
      if (/^solution\b/.test(hl)) {
        seg = 'solution';
        return;
      }
      if (/^check your learning\b/.test(hl)) {
        seg = 'check';
        return;
      }
      if (/^answer\s*:?/.test(hl)) {
        seg = 'answer';
        const rest = h.replace(/^answer\s*:?\s*/i, '').trim();
        if (rest) pushText(rest);
        return;
      }
      if (!title && seg === 'problem' && h.length > 0 && h.length < 120) {
        title = h;
        return;
      }
      pushText(h);
      return;
    }

    if (tag === 'div') {
      const dt = ($el.attr('data-type') || '').toLowerCase();
      const cls = ($el.attr('class') || '').toLowerCase();
      if (dt === 'solution' || cls.includes('os-solution-container')) {
        if (seg === 'check') {
          seg = 'answer';
        } else {
          seg = 'solution';
        }
        $el.contents().toArray().forEach(handleNode);
        flushInline();
        return;
      }
      if (dt === 'exercise' || cls.includes('unnumbered')) {
        const headingTxt = cleanText($el.find('h3, h4, h5, .os-title').first().text()).toLowerCase();
        if (headingTxt.includes('check your learning')) {
          seg = 'check';
        }
        $el.contents().toArray().forEach(handleNode);
        flushInline();
        return;
      }
      if (cls.includes('os-answer') || dt === 'answer') {
        seg = 'answer';
        $el.contents().toArray().forEach(handleNode);
        flushInline();
        return;
      }
      if (dt === 'equation') {
        const eq = extractInlineText($, el);
        if (eq) pushText(eq);
        return;
      }
      if ($el.find('p, h3, h4, h5, div, ul, ol, figure').length > 0) {
        $el.contents().toArray().forEach(handleNode);
        flushInline();
        return;
      }
      pushText(extractInlineText($, el));
      return;
    }

    if (tag === 'p') {
      const txt = extractInlineText($, el);
      if (/^Check Your Learning\b/i.test(txt)) {
        seg = 'check';
        const rest = txt.replace(/^Check Your Learning\s*:?\s*/i, '').trim();
        if (rest) pushText(rest);
        return;
      }
      if (/^Answer\s*:\s*/i.test(txt)) {
        seg = 'answer';
        const rest = txt.replace(/^Answer\s*:\s*/i, '').trim();
        if (rest) pushText(rest);
        return;
      }
      if (/^Solution\s*$/i.test(txt)) {
        seg = 'solution';
        return;
      }
      pushText(txt);
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      $el.children('li').each((i, li) => {
        const t = extractInlineText($, li);
        if (t) pushText(tag === 'ol' ? `${i + 1}. ${t}` : `• ${t}`);
      });
      return;
    }

    if (tag === 'section') {
      $el.contents().toArray().forEach(handleNode);
      flushInline();
      return;
    }

    if (tag === 'figure') {
      const cap = extractInlineText($, $el.find('figcaption').first()[0] || el);
      if (cap) pushText(`[Figure: ${cap}]`);
      return;
    }
  };

  body.contents().toArray().forEach(handleNode);
  flushInline();

  // Also check sibling answer/solution sections outside .body if any
  const problem = problemLines.join('\n').trim();
  const solution = solutionLines.join('\n').trim();
  const checkYourLearning = checkLines.join('\n').trim();
  const answer = answerLines.join('\n').trim();

  if (!problem && !solution) return null;

  return {
    type: 'example',
    label,
    title: title || label,
    problem: problem || title,
    solution,
    ...(checkYourLearning ? { checkYourLearning } : {}),
    ...(answer ? { answer } : {}),
  };
}

async function parseOpenStaxPageVerbatim(
  html: string,
  slug: string,
  existingLesson: LessonData
): Promise<ParsedPageResult> {
  const $ = cheerio.load(html);
  const pageRoot = $('div[data-type="page"]').first().length
    ? $('div[data-type="page"]').first()
    : $('main').first();

  // Remove end-of-section junk (exercises, summary, key equations, key terms, glossary, footnotes)
  pageRoot
    .find(
      'section.exercises, section.section-exercises, section.section-summary, section.key-equations, section.key-terms, section.glossary, div[data-type="glossary"], .os-eot-container, .footnote-refs'
    )
    .remove();

  // Extract learning objectives cleanly
  const learningObjectives: string[] = [];
  pageRoot.find('div[data-type="abstract"], section.learning-objectives').each((_, abs) => {
    $(abs)
      .find('li')
      .each((__, li) => {
        const txt = extractInlineText($, li);
        if (txt && txt.length > 5 && learningObjectives.length < 10) {
          learningObjectives.push(txt);
        }
      });
    $(abs).remove();
  });

  // Remove page title header duplicated in LessonReader header
  pageRoot.find('> header, > div[data-type="document-title"], > h1[data-type="document-title"]').remove();
  pageRoot.find('h1').first().each((_, h1) => {
    if (cleanText($(h1).text()).toLowerCase() === existingLesson.title.toLowerCase()) {
      $(h1).remove();
    }
  });

  const localAssets = getLocalAssetsForSlug(slug);
  let assetCursor = 0;

  // Map existing figure URLs by caption snippet as well
  const blocks: ContentBlock[] = [];
  let figureCount = 0;
  let exampleCount = 0;
  let tableCount = 0;

  const resolveFigureAsset = async (figEl: Element, captionText: string): Promise<CapturedAsset | null> => {
    const $img = $(figEl).find('img').first();
    const src = $img.attr('src') || $img.attr('data-src') || '';
    let localUrl: string | null = null;

    if (assetCursor < localAssets.length) {
      localUrl = localAssets[assetCursor];
    } else if (src) {
      localUrl = await downloadMissingFigure(src, slug, assetCursor);
    }

    assetCursor += 1;
    if (!localUrl) return null;

    const alt = cleanText($img.attr('alt') || '');
    const caption = captionText || alt || `Figure from ${existingLesson.title}`;
    return {
      id: `${slug}-fig-${assetCursor}`,
      kind: 'figure',
      imageUrl: localUrl,
      caption,
    };
  };

  const walk = async (container: Element) => {
    const children = $(container).contents().toArray();
    for (const node of children) {
      if (node.type !== 'tag') continue;
      const el = node as Element;
      const tag = el.name.toLowerCase();
      const $el = $(el);
      const cls = $el.attr('class') || '';
      const dt = ($el.attr('data-type') || '').toLowerCase();

      if (/^(exercises|section-exercises|section-summary|key-equations|key-terms|glossary)$/i.test(dt)) {
        continue;
      }
      if (/os-glossary|os-summary|os-key-equations|os-key-terms/i.test(cls)) {
        continue;
      }

      if (tag === 'h2' || tag === 'h3' || tag === 'h4') {
        const text = extractInlineText($, el);
        if (
          text &&
          !/^learning objectives$/i.test(text) &&
          text.toLowerCase() !== existingLesson.title.toLowerCase()
        ) {
          const level = tag === 'h2' ? 2 : tag === 'h3' ? 3 : 4;
          blocks.push({ type: 'heading', level, text });
        }
        continue;
      }

      if (dt === 'example') {
        const ex = parseExampleBlock($, el);
        if (ex) {
          blocks.push(ex);
          exampleCount += 1;
        }
        continue;
      }

      if (dt === 'note') {
        const rawTitle = cleanText(
          $el.find('> header .os-title, > .title, > h3, > h4').first().text()
        );
        const bodyEl = $el.find('.os-note-body').first().length ? $el.find('.os-note-body').first() : $el;
        const bodyParas: string[] = [];
        const links: string[] = [];
        bodyEl.find('a[href]').each((_, a) => {
          const href = $(a).attr('href') || '';
          if (/^https?:\/\//i.test(href) && !/openstax\.org\/books\/chemistry-2e/i.test(href)) {
            links.push(href);
          }
        });
        bodyEl.find('p').each((_, p) => {
          const t = extractInlineText($, p);
          if (t && t !== rawTitle) bodyParas.push(t);
        });
        bodyEl.find('li').each((_, li) => {
          const t = extractInlineText($, li);
          if (t) bodyParas.push(`• ${t}`);
        });
        if (bodyParas.length === 0) {
          const fallback = cleanText(bodyEl.text());
          if (fallback && fallback !== rawTitle) bodyParas.push(fallback);
        }
        if (bodyParas.length > 0) {
          if (/link to learning/i.test(rawTitle) && links.length > 0 && bodyParas.join(' ').length < 260) {
            bodyParas.push(`Interactive resource: ${links[0]}`);
          }
          blocks.push({
            type: 'callout',
            title: rawTitle || 'Note',
            body: bodyParas,
          });
        }
        continue;
      }

      if (dt === 'equation') {
        const eqText = extractInlineText($, el);
        if (eqText) {
          blocks.push({ type: 'equation', text: eqText });
        }
        continue;
      }

      if (tag === 'figure' || cls.includes('os-figure')) {
        const figEl = tag === 'figure' ? el : $el.find('figure').first()[0];
        if (figEl) {
          const capText = cleanText(
            `${$el.find('.os-caption-container, figcaption').first().text()}`
          );
          const asset = await resolveFigureAsset(figEl, capText);
          if (asset) {
            blocks.push({ type: 'figure', capture: asset });
            figureCount += 1;
          }
        }
        continue;
      }

      if (tag === 'table' || cls.includes('os-table')) {
        const tableEl = tag === 'table' ? el : $el.find('table').first()[0];
        const title = cls.includes('os-table')
          ? cleanText($el.find('.os-table-title, .os-title').first().text())
          : undefined;
        if (tableEl) {
          const tb = parseTableBlock($, tableEl, title);
          if (tb) {
            blocks.push(tb);
            tableCount += 1;
          }
        }
        continue;
      }

      if (tag === 'p') {
        // Handle figure/equation embedded inside a paragraph
        if ($el.find('figure, table').length > 0) {
          await walk(el);
          continue;
        }
        const txt = extractInlineText($, el);
        if (txt) {
          blocks.push({ type: 'paragraph', text: txt });
        }
        continue;
      }

      if (tag === 'ul' || tag === 'ol') {
        const items: string[] = [];
        $el.children('li').each((_, li) => {
          const t = extractInlineText($, li);
          if (t) items.push(t);
        });
        if (items.length > 0) {
          blocks.push({ type: 'list', ordered: tag === 'ol', items });
        }
        continue;
      }

      if (tag === 'section' || tag === 'div' || tag === 'article' || tag === 'main') {
        await walk(el);
        continue;
      }
    }
  };

  if (pageRoot.length) {
    await walk(pageRoot[0]);
  }

  // Deduplicate accidental consecutive identical headings
  const deduped: ContentBlock[] = [];
  for (const b of blocks) {
    const prev = deduped[deduped.length - 1];
    if (b.type === 'heading' && prev?.type === 'heading' && b.text === prev.text) {
      continue;
    }
    deduped.push(b);
  }

  const rawText = deduped.map(blockToPlainText).filter(Boolean).join('\n\n');

  return {
    learningObjectives:
      learningObjectives.length > 0 ? learningObjectives : existingLesson.learningObjectives,
    blocks: deduped,
    rawText,
    figureCount,
    exampleCount,
    tableCount,
  };
}

function blockToPlainText(b: ContentBlock): string {
  switch (b.type) {
    case 'heading':
      return b.text;
    case 'paragraph':
      return b.text;
    case 'equation':
      return `Equation: ${b.text}`;
    case 'list':
      return b.items.map((it, i) => (b.ordered ? `${i + 1}. ${it}` : `- ${it}`)).join('\n');
    case 'table':
      return [
        b.title ? `Table: ${b.title}` : '',
        b.headers.join(' | '),
        ...b.rows.map((r) => r.join(' | ')),
      ]
        .filter(Boolean)
        .join('\n');
    case 'example':
      return [
        `${b.label}: ${b.title}`,
        `Problem: ${b.problem}`,
        b.solution ? `Solution: ${b.solution}` : '',
        b.checkYourLearning ? `Check Your Learning: ${b.checkYourLearning}` : '',
        b.answer ? `Answer: ${b.answer}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    case 'callout':
      return `${b.title}\n${b.body.join('\n')}`;
    case 'figure':
      return `[Figure: ${b.capture.caption}]`;
  }
}

/**
 * Splits verbatim ContentBlocks of a lesson into sequential reading modules.
 * Targets ~3,400 chars per module, breaking cleanly at headings or block boundaries
 * so worked examples, tables, and figures stay intact.
 */
function splitBlocksIntoModules(
  lessonId: string,
  lessonTitle: string,
  blocks: ContentBlock[]
): Array<{ id: string; order: number; title: string; rawText: string; estimatedMinutes: number; blocks: ContentBlock[] }> {
  const TARGET_CHARS = 3400;
  const MAX_CHARS = 5200;
  const MIN_TAIL_CHARS = 900;

  if (blocks.length === 0) {
    return [];
  }

  const totalChars = blocks.reduce((sum, b) => sum + blockToPlainText(b).length, 0);
  if (totalChars <= 4200) {
    const firstHeading = blocks.find((b) => b.type === 'heading');
    const rawText = blocks.map(blockToPlainText).filter(Boolean).join('\n\n');
    return [
      {
        id: `${lessonId}-m1`,
        order: 0,
        title: firstHeading?.type === 'heading' ? firstHeading.text : lessonTitle,
        rawText,
        estimatedMinutes: Math.max(3, Math.ceil(rawText.length / 950)),
        blocks,
      },
    ];
  }

  const groups: ContentBlock[][] = [];
  let current: ContentBlock[] = [];
  let currentLen = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const bLen = blockToPlainText(b).length;
    const isMajorHeading = b.type === 'heading' && (b.level === 2 || b.level === 3);

    // Split nicely right before a heading once current module is reasonably full
    if (isMajorHeading && currentLen >= TARGET_CHARS * 0.6 && current.length >= 2) {
      groups.push(current);
      current = [b];
      currentLen = bLen;
      continue;
    }

    // Hard split between blocks when module exceeds max size (never split inside a single block)
    if (currentLen + bLen > MAX_CHARS && current.length >= 2 && b.type !== 'figure') {
      groups.push(current);
      current = [b];
      currentLen = bLen;
      continue;
    }

    current.push(b);
    currentLen += bLen;
  }

  if (current.length > 0) {
    groups.push(current);
  }

  // Merge tiny trailing module into previous module so user isn't quizzed on 1 short paragraph
  if (groups.length >= 2) {
    const last = groups[groups.length - 1];
    const lastLen = last.reduce((s, b) => s + blockToPlainText(b).length, 0);
    if (lastLen < MIN_TAIL_CHARS) {
      groups[groups.length - 2] = [...groups[groups.length - 2], ...last];
      groups.pop();
    }
  }

  return groups.map((g, idx) => {
    const firstHeading = g.find((b) => b.type === 'heading');
    const firstExample = g.find((b) => b.type === 'example');
    const headingText =
      firstHeading?.type === 'heading'
        ? firstHeading.text
        : firstExample?.type === 'example'
          ? `${firstExample.label}: ${firstExample.title}`
          : `${lessonTitle} (Part ${idx + 1})`;
    const title = groups.length === 1 ? headingText : `Module ${idx + 1}: ${headingText}`;
    const rawText = g.map(blockToPlainText).filter(Boolean).join('\n\n');
    return {
      id: `${lessonId}-m${idx + 1}`,
      order: idx,
      title: title.slice(0, 140),
      rawText,
      estimatedMinutes: Math.max(3, Math.ceil(rawText.length / 950)),
      blocks: g,
    };
  });
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const moduleQuizBatchSchema = {
  type: 'object',
  properties: {
    modules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          moduleId: { type: 'string' },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                question: { type: 'string' },
                options: {
                  type: 'array',
                  items: { type: 'string' },
                },
                correctIndex: { type: 'integer' },
                explanation: { type: 'string' },
              },
              required: ['question', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['moduleId', 'questions'],
      },
    },
  },
  required: ['modules'],
};

function sanitizeQuizPool(raw: unknown, prefix: string): QuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: QuizQuestion[] = [];
  for (let i = 0; i < raw.length; i++) {
    const q = raw[i] as Partial<QuizQuestion>;
    if (!q || typeof q.question !== 'string' || !q.question.trim()) continue;
    if (!Array.isArray(q.options) || q.options.length < 4) continue;
    const opts = q.options.slice(0, 4).map((o) => String(o || '').trim());
    if (opts.some((o) => !o)) continue;
    const ci =
      typeof q.correctIndex === 'number' && Number.isInteger(q.correctIndex)
        ? Math.max(0, Math.min(3, q.correctIndex))
        : 0;
    out.push({
      id: `${prefix}-q${i + 1}`,
      question: q.question.trim(),
      options: opts,
      correctIndex: ci,
      explanation: String(q.explanation || '').trim() || `Correct answer: ${opts[ci]}`,
    });
  }
  return out;
}

function buildFallbackModuleQuiz(
  mod: { id: string; title: string; rawText: string },
  lessonQuizPool: QuizQuestion[]
): QuizQuestion[] {
  const sentences = mod.rawText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 45 && s.length <= 210 && !/^\[Figure:/i.test(s));

  const out: QuizQuestion[] = [];
  for (let i = 0; i < Math.min(5, sentences.length); i++) {
    const target = sentences[i];
    out.push({
      id: `${mod.id}-fq${i + 1}`,
      question: `According to "${mod.title}", which statement is accurate?`,
      options: [
        target,
        'This section explicitly states the opposite relationship as a universal rule.',
        'This concept applies only outside chemical systems and never in laboratory measurements.',
        'No measurable quantities or definitions are described in this module.',
      ],
      correctIndex: 0,
      explanation: `From ${mod.title}: ${target}`,
    });
  }
  // Top up from lesson quizPool if tiny module
  let k = 0;
  while (out.length < 5 && k < lessonQuizPool.length) {
    out.push({ ...lessonQuizPool[k], id: `${mod.id}-lq${k + 1}` });
    k += 1;
  }
  return out.slice(0, 8);
}

async function generateModuleQuizzesForLesson(
  lessonTitle: string,
  modules: Array<{ id: string; order: number; title: string; rawText: string }>,
  lessonQuizPool: QuizQuestion[]
): Promise<Record<string, QuizQuestion[]>> {
  const result: Record<string, QuizQuestion[]> = {};
  if (!process.env.GEMINI_API_KEY) {
    for (const m of modules) {
      result[m.id] = buildFallbackModuleQuiz(m, lessonQuizPool);
    }
    return result;
  }

  // Batch up to 4 modules per Gemini request so output never gets truncated
  const BATCH_SIZE = 4;
  for (let start = 0; start < modules.length; start += BATCH_SIZE) {
    const slice = modules.slice(start, start + BATCH_SIZE);
    const prompt = `Generate module-specific mastery quiz questions strictly from each OpenStax Chemistry 2e module below.

Lesson: ${lessonTitle}

Modules:
${slice
  .map(
    (m) => `### MODULE ID: ${m.id}
TITLE: ${m.title}
EXACT MODULE TEXT:
${m.rawText.slice(0, 4800)}`
  )
  .join('\n\n---\n\n')}

Rules:
- For EVERY moduleId listed above, output 6 distinct multiple-choice questions (strictly between 5 and 8 questions).
- Every question MUST test concrete facts, definitions, formulas, calculations, or worked examples that actually appear inside that EXACT module text (NOT general knowledge or other modules).
- Each question must have 4 plausible, concise options, correctIndex (0-3), and a clear 1-sentence explanation referencing the module text.`;

    let text = '';
    for (const model of ['gemini-3.5-flash-lite', 'gemini-helium']) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const interaction = await Promise.race([
            ai.interactions.create({
              model,
              input: prompt,
              system_instruction:
                'You write crisp, rigorous chemistry comprehension quizzes strictly grounded in the provided textbook module text.',
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: moduleQuizBatchSchema,
              },
              store: false,
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini timeout')), 35000)
            ),
          ]);
          text = interaction.output_text || '';
          if (text) break;
        } catch (err: unknown) {
          const e = err as { status?: number; statusCode?: number };
          const code = e?.status ?? e?.statusCode ?? 0;
          if ((code === 429 || code === 503 || code === 500) && attempt < 2) {
            await sleep(4000 + attempt * 4000);
            continue;
          }
          break;
        }
      }
      if (text) break;
    }

    if (text) {
      try {
        const parsed = JSON.parse(text) as { modules?: Array<{ moduleId: string; questions: unknown }> };
        for (const item of parsed.modules || []) {
          const cleanPool = sanitizeQuizPool(item.questions, item.moduleId);
          if (cleanPool.length >= 5) {
            result[item.moduleId] = cleanPool;
          }
        }
      } catch {
        // fallback below fills any missing module
      }
    }

    for (const m of slice) {
      if (!result[m.id] || result[m.id].length < 5) {
        result[m.id] = buildFallbackModuleQuiz(m, lessonQuizPool);
      }
    }
  }

  return result;
}

async function runPool<T, R>(items: T[], concurrency: number, worker: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const skipAi = args.includes('--skip-ai');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const maxLessons = limitArg ? Number(limitArg.split('=')[1]) : Infinity;

  console.log(`Loading ${COURSE_JSON_PATH}...`);
  const bundle = JSON.parse(fs.readFileSync(COURSE_JSON_PATH, 'utf8')) as FullCourseBundle;
  const lessonsToProcess = bundle.lessons.slice(0, maxLessons);
  console.log(`Rebuilding ${lessonsToProcess.length} lessons verbatim from OpenStax Chemistry 2e...`);

  // Step 1: Fetch HTML pages with concurrency 8
  const htmlById = new Map<string, string>();
  let fetched = 0;
  await runPool(lessonsToProcess, 8, async (lesson) => {
    const slug = slugFromSourceUrl(lesson.sourceUrl, lesson.id);
    const url = lesson.sourceUrl || `https://openstax.org/books/chemistry-2e/pages/${slug}`;
    const html = await fetchHtmlCached(url, slug);
    htmlById.set(lesson.id, html);
    fetched += 1;
    if (fetched % 25 === 0 || fetched === lessonsToProcess.length) {
      console.log(`  [html] ${fetched}/${lessonsToProcess.length} pages ready`);
    }
  });

  // Step 2: Parse verbatim blocks & split into modules
  let totalBlocks = 0;
  let totalExamples = 0;
  let totalTables = 0;
  let totalFigures = 0;
  let totalModules = 0;
  let totalChars = 0;

  const parsedLessons: Array<{
    lesson: LessonData;
    learningObjectives: string[];
    rawText: string;
    modulesNoQuiz: Array<{
      id: string;
      order: number;
      title: string;
      rawText: string;
      estimatedMinutes: number;
      blocks: ContentBlock[];
    }>;
  }> = [];

  for (const lesson of lessonsToProcess) {
    const slug = slugFromSourceUrl(lesson.sourceUrl, lesson.id);
    const html = htmlById.get(lesson.id) || '';
    const parsed = await parseOpenStaxPageVerbatim(html, slug, lesson);
    const modulesNoQuiz = splitBlocksIntoModules(lesson.id, lesson.title, parsed.blocks);

    totalBlocks += parsed.blocks.length;
    totalExamples += parsed.exampleCount;
    totalTables += parsed.tableCount;
    totalFigures += parsed.figureCount;
    totalModules += modulesNoQuiz.length;
    totalChars += parsed.rawText.length;

    parsedLessons.push({
      lesson,
      learningObjectives: parsed.learningObjectives,
      rawText: parsed.rawText,
      modulesNoQuiz,
    });
  }

  console.log(
    `Parsed verbatim content: ${totalModules} modules, ${totalBlocks} blocks, ${totalExamples} worked examples, ${totalTables} tables, ${totalFigures} figures, ${(totalChars / 1_000_000).toFixed(2)}M chars total.`
  );

  // Step 3: Load cached module quizzes & generate missing ones via Gemini
  let quizCache: Record<string, QuizQuestion[]> = {};
  if (fs.existsSync(MODULE_QUIZ_CACHE_PATH)) {
    quizCache = JSON.parse(fs.readFileSync(MODULE_QUIZ_CACHE_PATH, 'utf8')) as Record<string, QuizQuestion[]>;
  }

  const missingLessons = parsedLessons.filter((p) =>
    p.modulesNoQuiz.some((m) => !quizCache[m.id] || quizCache[m.id].length < 5)
  );
  console.log(`Module quiz generation needed for ${missingLessons.length} lessons (skipAi=${skipAi}).`);

  if (!skipAi && missingLessons.length > 0) {
    let completed = 0;
    await runPool(missingLessons, 5, async (entry) => {
      const toGen = entry.modulesNoQuiz.filter((m) => !quizCache[m.id] || quizCache[m.id].length < 5);
      const generated = await generateModuleQuizzesForLesson(
        entry.lesson.title,
        toGen,
        entry.lesson.quizPool || []
      );
      Object.assign(quizCache, generated);
      completed += 1;
      if (completed % 5 === 0 || completed === missingLessons.length) {
        fs.writeFileSync(MODULE_QUIZ_CACHE_PATH, JSON.stringify(quizCache), 'utf8');
        console.log(`  [quizzes] ${completed}/${missingLessons.length} lessons quizzed`);
      }
    });
  }

  // Step 4: Assemble upgraded bundle preserving ALL existing exercises & quizPool
  const upgradedLessons: LessonData[] = bundle.lessons.map((orig) => {
    const entry = parsedLessons.find((p) => p.lesson.id === orig.id);
    if (!entry) return orig;

    const modules: LessonModule[] = entry.modulesNoQuiz.map((m) => {
      const cachedPool = quizCache[m.id];
      const quizPool =
        cachedPool && cachedPool.length >= 5
          ? cachedPool
          : buildFallbackModuleQuiz(m, orig.quizPool || []);
      return {
        ...m,
        quizPool,
      };
    });

    const totalMinutes = modules.reduce((s, m) => s + m.estimatedMinutes, 0);

    return {
      ...orig,
      rawText: entry.rawText,
      estimatedMinutes: Math.max(orig.estimatedMinutes || 5, totalMinutes),
      learningObjectives: entry.learningObjectives,
      modules,
      contentVersion: 2,
    };
  });

  if (maxLessons === Infinity) {
    const outBundle: FullCourseBundle = {
      course: {
        ...bundle.course,
        subtitle: `Full verbatim OpenStax edition · 21 chapters · ${upgradedLessons.length} lessons · ${totalModules} modules with quizzes & solved exercises`,
      },
      lessons: upgradedLessons,
    };
    fs.writeFileSync(COURSE_JSON_PATH, JSON.stringify(outBundle), 'utf8');
    const stat = fs.statSync(COURSE_JSON_PATH);
    console.log(
      `Saved ${COURSE_JSON_PATH} (${(stat.size / (1024 * 1024)).toFixed(2)} MB).`
    );
  } else {
    const sample = upgradedLessons[1];
    console.log('DRY RUN SAMPLE (1.1):', {
      title: sample.title,
      rawTextLen: sample.rawText.length,
      modules: sample.modules?.length,
      mod0Title: sample.modules?.[0]?.title,
      mod0Blocks: sample.modules?.[0]?.blocks.length,
      mod0QuizLen: sample.modules?.[0]?.quizPool.length,
      examplesInLesson: sample.modules?.flatMap((m) => m.blocks).filter((b) => b.type === 'example').length,
      figuresInLesson: sample.modules?.flatMap((m) => m.blocks).filter((b) => b.type === 'figure').length,
      exercisesPreserved: sample.exercises?.length,
    });
    const exSample = upgradedLessons
      .flatMap((l) => l.modules || [])
      .flatMap((m) => m.blocks)
      .find((b) => b.type === 'example');
    console.log('EXAMPLE SAMPLE:', exSample);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
