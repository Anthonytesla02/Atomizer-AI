import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export interface TutorChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AskLessonTutorParams {
  courseTitle: string;
  lessonTitle: string;
  moduleTitle?: string;
  contextText: string;
  question: string;
  history: TutorChatMessage[];
}

export interface AskLessonTutorResult {
  answer: string;
}

const MAX_CONTEXT_CHARS = 28000;

/**
 * Answers a student's question strictly using the provided lesson/module textbook text.
 * Refuses outside general knowledge per user request and cites exact concepts/examples from the lesson.
 */
export async function askLessonTutor(
  params: AskLessonTutorParams
): Promise<AskLessonTutorResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const trimmedQuestion = params.question.trim().slice(0, 1200);
  if (!trimmedQuestion) {
    throw new Error('Please enter a question for the tutor.');
  }

  const scopeLabel = params.moduleTitle
    ? `${params.courseTitle} — ${params.lessonTitle} (${params.moduleTitle})`
    : `${params.courseTitle} — ${params.lessonTitle}`;

  const clippedContext = params.contextText.slice(0, MAX_CONTEXT_CHARS);

  const systemInstruction = `You are Atomize's focused Lesson Tutor avatar for "${scopeLabel}".

STRICT GROUNDING RULES (MUST FOLLOW):
1. Answer ONLY using facts, definitions, formulas, tables, worked examples, and exercises contained in the LESSON TEXT provided below.
2. Do NOT use outside general knowledge, external theorems, or facts not stated or directly derivable from the lesson text.
3. If the student asks about something not covered in this lesson text, respond politely: "That isn't covered in ${params.moduleTitle ? 'this module' : 'this lesson'}." and optionally mention the closest related idea that IS in the lesson text.
4. When explaining calculations or examples, walk through the steps clearly using the exact equations, numbers, and terminology from the lesson text.
5. Keep responses concise, friendly, and clear (2–6 short paragraphs or bullet points).`;

  const recentHistory = params.history
    .slice(-8)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      text: String(m.text || '').slice(0, 1800),
    }))
    .filter((m) => m.text.length > 0);

  const inputBlocks: Array<{
    type: 'user_input' | 'model_output';
    content: Array<{ type: 'text'; text: string }>;
  }> = [
    {
      type: 'user_input',
      content: [
        {
          type: 'text',
          text: `LESSON TEXT (${scopeLabel}):\n\n${clippedContext}\n\n---\nRemember: answer every question below strictly from this lesson text only.`,
        },
      ],
    },
    {
      type: 'model_output',
      content: [
        {
          type: 'text',
          text: `Understood. I will answer your questions strictly using "${scopeLabel}".`,
        },
      ],
    },
  ];

  for (const turn of recentHistory) {
    inputBlocks.push({
      type: turn.role === 'model' ? 'model_output' : 'user_input',
      content: [{ type: 'text', text: turn.text }],
    });
  }

  inputBlocks.push({
    type: 'user_input',
    content: [{ type: 'text', text: trimmedQuestion }],
  });

  const modelsToTry = ['gemini-helium', 'gemini-3.5-flash-lite'];
  let lastError: unknown;

  for (const model of modelsToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model,
          input: inputBlocks,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
        const text = interaction.output_text?.trim();
        if (text) {
          return { answer: text };
        }
      } catch (err: unknown) {
        lastError = err;
        const status =
          (err as { status?: number; statusCode?: number })?.status ??
          (err as { statusCode?: number })?.statusCode ??
          0;
        if ((status === 429 || status === 503 || status === 500) && attempt < 1) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('The lesson tutor could not respond right now. Please try again.');
}
