import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import { gradeExerciseAnswerLocally } from '../src/utils/studyLogic.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const gradeSchema = {
  type: 'object',
  properties: {
    isCorrect: { type: 'boolean' },
    scorePct: { type: 'integer' },
    feedback: { type: 'string' },
  },
  required: ['isCorrect', 'scorePct', 'feedback'],
};

const solveBatchSchema = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          answer: { type: 'string' },
        },
        required: ['id', 'answer'],
      },
    },
  },
  required: ['answers'],
};

export interface ExerciseGradeResult {
  isCorrect: boolean;
  scorePct: number;
  feedback: string;
  gradedBy: 'gemini' | 'local';
}

/**
 * Compares a student's free-response or numerical answer against the reference
 * answer using Gemini for accurate semantic/math/unit equivalence, with a
 * deterministic local fallback if the API key or network is unavailable.
 */
export async function gradeExerciseAnswer(params: {
  question: string;
  referenceAnswer: string;
  userAnswer: string;
  kind?: string;
}): Promise<ExerciseGradeResult> {
  const cleanedUser = params.userAnswer.trim();
  if (!cleanedUser) {
    return {
      isCorrect: false,
      scorePct: 0,
      feedback: 'Please enter your answer before submitting.',
      gradedBy: 'local',
    };
  }

  if (!process.env.GEMINI_API_KEY) {
    const local = gradeExerciseAnswerLocally(cleanedUser, params.referenceAnswer);
    return { ...local, gradedBy: 'local' };
  }

  try {
    const prompt = `You are a fair, rigorous STEM & academic tutor grading a student's answer against the official reference answer.

Question (${params.kind || 'exercise'}):
${params.question}

Official / Reference Answer:
${params.referenceAnswer}

Student's Answer:
${cleanedUser}

Grading rules:
1. For numerical/calculation problems: accept equivalent scientific notation, reasonable rounding (~±3%), and equivalent unit phrasing (e.g., "m/s" = "meters per second"). For multi-part problems (a), (b), (c), check EVERY part and score proportionally.
2. For conceptual questions: accept clear paraphrasing that captures the key scientific concepts/mechanisms accurately; penalize factual errors, missing major parts, or vague guesses.
3. Mark isCorrect = true when scorePct >= 70.
4. Keep feedback crisp (1–3 sentences): explicitly note what matched and, if imperfect, what specific part or number/unit differed from the reference answer.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      system_instruction:
        'You compare student answers strictly yet fairly against official textbook reference answers and return exact JSON grading.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: gradeSchema,
      },
      store: false,
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as {
      isCorrect?: boolean;
      scorePct?: number;
      feedback?: string;
    };
    const scorePct = Math.min(100, Math.max(0, Math.round(Number(parsed.scorePct) || 0)));
    return {
      isCorrect: typeof parsed.isCorrect === 'boolean' ? parsed.isCorrect : scorePct >= 70,
      scorePct,
      feedback: String(parsed.feedback || '').trim() || 'Answer compared against reference solution.',
      gradedBy: 'gemini',
    };
  } catch {
    const local = gradeExerciseAnswerLocally(cleanedUser, params.referenceAnswer);
    return { ...local, gradedBy: 'local' };
  }
}

/**
 * Generates accurate concise reference answers in small batches for OpenStax
 * exercises that do not have an official public answer key entry (e.g., even
 * problems and conceptual questions).
 */
export async function solveExerciseBatchWithGemini(params: {
  bookTitle: string;
  items: Array<{ id: string; kind: string; prompt: string }>;
}): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!process.env.GEMINI_API_KEY || params.items.length === 0) {
    return result;
  }

  const listText = params.items
    .map((item) => `[ID: ${item.id}] (${item.kind})\n${item.prompt}`)
    .join('\n\n---\n\n');

  const prompt = `Provide accurate, concise official-style textbook answers for each of these ${params.bookTitle} questions.
Rules:
- For multi-part questions ((a), (b), (c)...), label every part clearly in order.
- For numerical problems, show the concise calculation/result with correct significant figures and SI/standard units.
- For conceptual questions, give a crisp, accurate 2–4 sentence answer containing the essential reasoning.
- Return exact matching IDs.

Questions:
${listText}`;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are an expert science textbook solutions author. Solve every question accurately with exact units, significant figures, and clear part labels (a), (b), (c).',
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: solveBatchSchema,
        },
        store: false,
      });
      const parsed = JSON.parse(interaction.output_text || '{}') as {
        answers?: Array<{ id: string; answer: string }>;
      };
      for (const row of parsed.answers || []) {
        if (row.id && row.answer?.trim()) {
          result.set(row.id.trim(), row.answer.trim());
        }
      }
      return result;
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if ((status === 429 || status === 503 || status === 500) && attempt < 3) {
        await new Promise((r) => setTimeout(r, 8000 + attempt * 5000));
        continue;
      }
      throw err;
    }
  }
  return result;
}
