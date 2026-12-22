import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { gradeExerciseAnswer } from './server/exerciseGrader.ts';
import {
  generateFreshQuizWithGemini,
  processOpenStaxLink,
  processUploadedDocument,
} from './server/processor.ts';
import type { QuizQuestion } from './src/types/course.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const publicAssetsDir = path.resolve(process.cwd(), 'public', 'course-assets');
fs.mkdirSync(publicAssetsDir, { recursive: true });
app.use('/course-assets', express.static(publicAssetsDir));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/courses/default', (_req, res) => {
  const defaultPath = path.resolve(process.cwd(), 'src', 'data', 'chemistry2e.json');
  if (!fs.existsSync(defaultPath)) {
    res.status(404).json({ error: 'Default course data not found.' });
    return;
  }
  const json = fs.readFileSync(defaultPath, 'utf8');
  res.type('application/json').send(json);
});

app.post('/api/courses/process-upload', upload.single('file'), async (req, res) => {
  const file = req.file;
  const courseTitle = String(req.body?.courseTitle || '').trim();
  const ownerId = String(req.body?.ownerId || 'guest').trim();

  if (!file) {
    res.status(400).json({ error: 'Please select a .pdf, .md, .txt, or .docx file.' });
    return;
  }
  if (!courseTitle) {
    res.status(400).json({ error: 'Please provide a course title.' });
    return;
  }

  const wantsStream = req.headers.accept?.includes('text/event-stream');
  if (wantsStream) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
  }

  const emit = (payload: unknown) => {
    if (wantsStream) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const bundle = await processUploadedDocument({
      buffer: file.buffer,
      originalName: file.originalname,
      courseTitle,
      ownerId,
      onProgress: (prog) => emit({ type: 'progress', ...prog }),
    });
    if (wantsStream) {
      emit({ type: 'complete', bundle });
      res.end();
    } else {
      res.json({ bundle });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to process uploaded file.';
    if (wantsStream) {
      emit({ type: 'error', error: message });
      res.end();
    } else {
      res.status(400).json({ error: message });
    }
  }
});

app.post('/api/courses/process-openstax', async (req, res) => {
  const url = String(req.body?.url || '').trim();
  const chapterNumber = req.body?.chapterNumber ? Number(req.body.chapterNumber) : undefined;
  const ownerId = String(req.body?.ownerId || 'guest').trim();

  if (!url) {
    res.status(400).json({ error: 'Please provide an OpenStax link.' });
    return;
  }

  const wantsStream = req.headers.accept?.includes('text/event-stream');
  if (wantsStream) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
  }

  const emit = (payload: unknown) => {
    if (wantsStream) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const bundle = await processOpenStaxLink({
      url,
      chapterNumber,
      ownerId,
      onProgress: (prog) => emit({ type: 'progress', ...prog }),
    });
    if (wantsStream) {
      emit({ type: 'complete', bundle });
      res.end();
    } else {
      res.json({ bundle });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to process OpenStax pages.';
    if (wantsStream) {
      emit({ type: 'error', error: message });
      res.end();
    } else {
      res.status(400).json({ error: message });
    }
  }
});

app.post('/api/quiz/generate', async (req, res) => {
  const lessonTitle = String(req.body?.lessonTitle || 'Lesson').trim();
  const rawText = String(req.body?.rawText || '').trim();
  const fallbackPool = Array.isArray(req.body?.fallbackPool) ? (req.body.fallbackPool as QuizQuestion[]) : [];

  const questions = await generateFreshQuizWithGemini({
    lessonTitle,
    rawText,
    fallbackPool,
  });
  res.json({ questions });
});

app.post('/api/exercises/grade', async (req, res) => {
  const question = String(req.body?.question || '').trim().slice(0, 4000);
  const referenceAnswer = String(req.body?.referenceAnswer || '').trim().slice(0, 4000);
  const userAnswer = String(req.body?.userAnswer || '').trim().slice(0, 4000);
  const kind = String(req.body?.kind || 'exercise').trim().slice(0, 40);

  if (!question || !referenceAnswer) {
    res.status(400).json({ error: 'Question and reference answer are required.' });
    return;
  }

  const result = await gradeExerciseAnswer({
    question,
    referenceAnswer,
    userAnswer,
    kind,
  });
  res.json(result);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
