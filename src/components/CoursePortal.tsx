import { Capacitor } from '@capacitor/core';
import { AlertCircle, ArrowLeft, FileText, Globe, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { resolveApiBaseUrl } from '../lib/apiBase';
import type { FullCourseBundle } from '../types/course';
import { buildLocalTextCourseBundle, validateOpenStaxUrl } from '../utils/studyLogic';
import { ProcessingSkeleton } from './SkeletonLoader';

interface CoursePortalProps {
  ownerId: string;
  isSignedIn: boolean;
  onRequireSignIn: () => Promise<void>;
  onCourseReady: (bundle: FullCourseBundle) => Promise<void>;
  onBack: () => void;
}

const API_BASE = resolveApiBaseUrl();

export function CoursePortal({
  ownerId,
  isSignedIn,
  onRequireSignIn,
  onCourseReady,
  onBack,
}: CoursePortalProps) {
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [courseTitle, setCourseTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [openStaxUrl, setOpenStaxUrl] = useState('');
  const [chapterNumber, setChapterNumber] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);
  const [processingState, setProcessingState] = useState<{
    active: boolean;
    stageLabel: string;
    processedPages: number;
    totalPages: number;
  }>({
    active: false,
    stageLabel: '',
    processedPages: 0,
    totalPages: 1,
  });

  const urlCheck = openStaxUrl.trim() ? validateOpenStaxUrl(openStaxUrl) : null;
  const isSectionLink = Boolean(urlCheck?.valid && urlCheck.sectionSlug);

  async function consumeSseResponse(response: Response) {
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok && !contentType.includes('text/event-stream')) {
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Processing request failed.');
    }

    const reader = response.body?.getReader();
    if (!reader) {
      const data = (await response.json()) as { bundle: FullCourseBundle };
      return data.bundle;
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let completedBundle: FullCourseBundle | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const part of parts) {
        const line = part
          .split('\n')
          .find((l) => l.startsWith('data: '));
        if (!line) continue;
        const payload = JSON.parse(line.slice(6)) as {
          type: 'progress' | 'complete' | 'error';
          message?: string;
          processedPages?: number;
          totalPages?: number;
          bundle?: FullCourseBundle;
          error?: string;
        };
        if (payload.type === 'progress') {
          setProcessingState({
            active: true,
            stageLabel: payload.message || 'Processing pages...',
            processedPages: payload.processedPages ?? 0,
            totalPages: payload.totalPages ?? 1,
          });
        } else if (payload.type === 'error') {
          throw new Error(payload.error || 'Failed to process course.');
        } else if (payload.type === 'complete' && payload.bundle) {
          completedBundle = payload.bundle;
        }
      }
    }

    if (!completedBundle) {
      throw new Error('Processing finished without returning a completed course.');
    }
    return completedBundle;
  }

  async function handleSubmitFile(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedFile) {
      setError('Please choose a .pdf, .md, .txt, or .docx file.');
      return;
    }
    const cleanTitle = courseTitle.trim() || selectedFile.name.replace(/\.[^.]+$/, '');
    if (!cleanTitle) {
      setError('Please enter a course title.');
      return;
    }

    const ext = selectedFile.name.split('.').pop()?.toLowerCase() || '';
    setProcessingState({
      active: true,
      stageLabel: `Uploading and extracting ${selectedFile.name}...`,
      processedPages: 0,
      totalPages: 1,
    });

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('courseTitle', cleanTitle);
      formData.append('ownerId', ownerId);

      const response = await fetch(`${API_BASE}/api/courses/process-upload`, {
        method: 'POST',
        headers: { Accept: 'text/event-stream' },
        body: formData,
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream') && !contentType.includes('application/json')) {
        throw new Error('BACKEND_UNAVAILABLE');
      }

      const bundle = await consumeSseResponse(response);
      await onCourseReady(bundle);
    } catch (err: unknown) {
      // On standalone Capacitor APK without a hosted backend URL, process .md / .txt directly on device
      if ((ext === 'md' || ext === 'txt') && (Capacitor.isNativePlatform() || (err instanceof Error && err.message === 'BACKEND_UNAVAILABLE'))) {
        try {
          const text = await selectedFile.text();
          const localBundle = buildLocalTextCourseBundle({
            courseTitle: cleanTitle,
            rawText: text,
            fileName: selectedFile.name,
            sourceType: ext,
            ownerId,
          });
          await onCourseReady(localBundle);
          return;
        } catch (localErr: unknown) {
          setError(localErr instanceof Error ? localErr.message : 'Unable to parse text file.');
          setProcessingState((prev) => ({ ...prev, active: false }));
          return;
        }
      }

      if (Capacitor.isNativePlatform() && !API_BASE) {
        setError(
          'PDF and Word (.docx) processing requires a connected Atomize server URL (VITE_API_BASE_URL). Markdown (.md) and Plain Text (.txt) files work directly on-device.'
        );
      } else {
        setError(err instanceof Error && err.message !== 'BACKEND_UNAVAILABLE' ? err.message : 'Unable to process file.');
      }
      setProcessingState((prev) => ({ ...prev, active: false }));
    }
  }

  async function handleSubmitLink(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const check = validateOpenStaxUrl(openStaxUrl);
    if (!check.valid) {
      setError(check.error || 'Please enter a valid OpenStax URL.');
      return;
    }

    setProcessingState({
      active: true,
      stageLabel: 'Opening OpenStax pages in TOC order...',
      processedPages: 0,
      totalPages: isSectionLink ? 1 : 5,
    });

    try {
      const response = await fetch(`${API_BASE}/api/courses/process-openstax`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          url: openStaxUrl,
          chapterNumber,
          ownerId,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream') && !contentType.includes('application/json')) {
        throw new Error('BACKEND_UNAVAILABLE');
      }

      const bundle = await consumeSseResponse(response);
      await onCourseReady(bundle);
    } catch (err: unknown) {
      if (Capacitor.isNativePlatform() && !API_BASE) {
        setError(
          'OpenStax page capture requires a connected Atomize backend URL (VITE_API_BASE_URL). You can upload .md or .txt study files directly on your phone.'
        );
      } else {
        setError(err instanceof Error && err.message !== 'BACKEND_UNAVAILABLE' ? err.message : 'Unable to process OpenStax link.');
      }
      setProcessingState((prev) => ({ ...prev, active: false }));
    }
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        disabled={processingState.active}
        className="inline-flex items-center gap-2 min-h-[44px] px-2 text-sm font-medium text-[#182230]/75 hover:text-[#182230] disabled:opacity-40 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        <span>Back to Library</span>
      </button>

      {processingState.active ? (
        <ProcessingSkeleton
          stageLabel={processingState.stageLabel}
          processedPages={processingState.processedPages}
          totalPages={processingState.totalPages}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Editorial Guide */}
          <div className="lg:col-span-5 bg-white border border-[#182230]/10 rounded-3xl p-6 md:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#1D4ED8]">Course Ingestion Portal</p>
              <h1 className="text-2xl md:text-3xl font-bold text-[#182230] leading-tight">
                Build a bite-sized course from any subject.
              </h1>
              <p className="text-sm text-[#182230]/75 leading-relaxed">
                Upload lecture notes, study guides, or textbooks (.pdf, .md, .txt, .docx), or submit any OpenStax textbook link. Every page is distilled into plain English without losing formulas or examples and paired with topic mastery quizzes.
              </p>

              {!isSignedIn && (
                <div className="p-4 rounded-xl bg-[#182230]/[0.04] border border-[#182230]/10 space-y-2.5">
                  <p className="text-xs font-semibold text-[#182230]">
                    Save courses to your personal account
                  </p>
                  <p className="text-xs text-[#182230]/70 leading-relaxed">
                    Create an account or sign in to save courses and sync quiz progress across devices.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onRequireSignIn()}
                    className="min-h-[40px] px-4 py-2 bg-[#1D4ED8] text-white text-xs font-semibold rounded-lg hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
                  >
                    Create Account / Sign In
                  </button>
                </div>
              )}
            </div>

            <div className="aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#182230]/5">
              <img
                src="/src/assets/images/upload_portal_visual_1797359818672.jpg"
                alt="Textbook and structured study index cards on studio desk"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 bg-white border border-[#182230]/10 rounded-3xl p-6 md:p-8 space-y-6">
            <div
              className="inline-flex items-center gap-1 p-1 bg-[#182230]/6 rounded-xl w-full sm:w-auto"
              role="tablist"
              aria-label="Course import method"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'file'}
                onClick={() => {
                  setMode('file');
                  setError(null);
                }}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'file'
                    ? 'bg-[#182230] text-white'
                    : 'text-[#182230]/70 hover:text-[#182230]'
                }`}
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>Upload File</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'link'}
                onClick={() => {
                  setMode('link');
                  setError(null);
                }}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'link'
                    ? 'bg-[#182230] text-white'
                    : 'text-[#182230]/70 hover:text-[#182230]'
                }`}
              >
                <Globe className="w-4 h-4" aria-hidden="true" />
                <span>OpenStax Link</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-4 rounded-xl bg-[#182230]/5 border border-[#182230]/20 text-sm text-[#182230]"
              >
                <AlertCircle className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'file' ? (
              <form onSubmit={handleSubmitFile} className="space-y-5">
                <div className="space-y-2">
                  <label htmlFor="course-title-input" className="block text-sm font-medium text-[#182230]">
                    Course Title
                  </label>
                  <input
                    id="course-title-input"
                    type="text"
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                    placeholder="e.g. Macroeconomics 101 or Cell Biology Notes"
                    className="w-full min-h-[44px] px-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="course-file-input" className="block text-sm font-medium text-[#182230]">
                    Course Document (.pdf, .md, .txt, .docx)
                  </label>
                  <label
                    htmlFor="course-file-input"
                    className="flex flex-col items-center justify-center gap-2 p-8 border border-dashed border-[#182230]/25 rounded-2xl bg-[#F7F8FA] hover:border-[#1D4ED8] transition-colors cursor-pointer text-center"
                  >
                    <Upload className="w-6 h-6 text-[#1D4ED8]" aria-hidden="true" />
                    <span className="text-sm font-medium text-[#182230]">
                      {selectedFile ? selectedFile.name : 'Choose a file to process'}
                    </span>
                    <span className="text-xs text-[#182230]/60">
                      Accepts PDF, Markdown, Plain Text, and Word (.docx) up to 15 MB
                    </span>
                    <input
                      id="course-file-input"
                      type="file"
                      accept=".pdf,.md,.txt,.docx"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="sr-only"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[48px] px-5 py-3 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
                >
                  Process All Pages & Add to Library
                </button>
              </form>
            ) : (
              <form onSubmit={handleSubmitLink} className="space-y-5">
                <div className="space-y-2">
                  <label htmlFor="openstax-url-input" className="block text-sm font-medium text-[#182230]">
                    OpenStax Book or Section URL
                  </label>
                  <input
                    id="openstax-url-input"
                    type="url"
                    value={openStaxUrl}
                    onChange={(e) => setOpenStaxUrl(e.target.value)}
                    placeholder="https://openstax.org/details/books/biology-2e"
                    className="w-full min-h-[44px] px-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm font-mono text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
                  />
                  <p className="text-xs text-[#182230]/60">
                    Paste any OpenStax book URL (e.g. Biology 2e, University Physics, Calculus, Economics) or a direct section page URL.
                  </p>
                </div>

                {!isSectionLink && (
                  <div className="space-y-2">
                    <label htmlFor="openstax-chapter-input" className="block text-sm font-medium text-[#182230]">
                      Chapter Number
                    </label>
                    <input
                      id="openstax-chapter-input"
                      type="number"
                      min={1}
                      max={40}
                      value={chapterNumber}
                      onChange={(e) => setChapterNumber(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full min-h-[44px] px-4 bg-[#F7F8FA] border border-[#182230]/15 rounded-xl text-sm text-[#182230] focus:outline-none focus:border-[#1D4ED8]"
                    />
                    <p className="text-xs text-[#182230]/60">
                      Fetches the Table of Contents sections for this chapter in reading order.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] px-5 py-3 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
                >
                  Capture All Pages & Build Course
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
