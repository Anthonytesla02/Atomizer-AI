import { ArrowRight, BookOpen, CheckCircle2, Lock, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CourseProgress, CourseRecord } from '../types/course';
import { LibrarySkeleton } from './SkeletonLoader';

interface CourseLibraryProps {
  courses: CourseRecord[];
  progressMap: Record<string, CourseProgress>;
  loading: boolean;
  onSelectCourse: (courseId: string) => void;
  onOpenPortal: () => void;
}

export function CourseLibrary({
  courses,
  progressMap,
  loading,
  onSelectCourse,
  onOpenPortal,
}: CourseLibraryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'openstax' | 'documents'>('all');

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (sourceFilter === 'openstax' && c.sourceType !== 'openstax') return false;
      if (sourceFilter === 'documents' && c.sourceType === 'openstax') return false;
      if (!q) return true;
      return c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q);
    });
  }, [courses, searchQuery, sourceFilter]);

  return (
    <div className="space-y-8">
      {/* Editorial Hero */}
      <section className="bg-white border border-[#182230]/10 rounded-3xl p-6 md:p-8">
        <div className="max-w-3xl space-y-4">
          <p className="text-xs font-medium text-[#1D4ED8] tracking-wide">
            Bite-Sized Study Library
          </p>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-[#182230] leading-tight">
            Dense textbooks turned into clear, testable lessons.
          </h1>
          <p className="text-base text-[#182230]/75 leading-relaxed">
            Every page is captured, distilled into simple English without losing core formulas or worked examples, and paired with a randomized mastery check before advancing.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-4">
            {courses[0] && (
              <button
                type="button"
                onClick={() => onSelectCourse(courses[0].id)}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Start Studying {courses[0].title}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPortal}
              className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] bg-[#182230]/5 text-[#182230] text-sm font-semibold rounded-xl hover:bg-[#182230]/10 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Upload Course or OpenStax Link</span>
            </button>
          </div>
        </div>
      </section>

      {/* Library Filter & Search Bar */}
      <section aria-labelledby="library-heading" className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 id="library-heading" className="text-xl font-semibold text-[#182230]">
              Course Library
            </h2>
            <p className="text-sm text-[#182230]/65">
              Select a fully processed course to study topics in Table of Contents order.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative">
              <Search
                className="w-4 h-4 text-[#182230]/50 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search courses..."
                aria-label="Search courses"
                className="w-full sm:w-60 min-h-[44px] pl-10 pr-4 bg-white border border-[#182230]/15 rounded-xl text-sm text-[#182230] placeholder:text-[#182230]/45 focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 bg-[#182230]/6 rounded-xl"
              role="group"
              aria-label="Filter courses by source"
            >
              {[
                { key: 'all', label: 'All' },
                { key: 'openstax', label: 'OpenStax' },
                { key: 'documents', label: 'Uploaded' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSourceFilter(tab.key as typeof sourceFilter)}
                  className={`px-3.5 py-2 min-h-[36px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                    sourceFilter === tab.key
                      ? 'bg-[#182230] text-white'
                      : 'text-[#182230]/70 hover:text-[#182230]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <LibrarySkeleton />
        ) : filteredCourses.length === 0 ? (
          <div className="bg-white border border-[#182230]/10 rounded-2xl p-8 md:p-12 text-center space-y-5">
            <div className="max-w-xs mx-auto aspect-[4/3] rounded-xl overflow-hidden bg-[#182230]/5">
              <img
                src="/src/assets/images/study_empty_state_1797359817996.jpg"
                alt="Minimalist study desk notebook and molecular model"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="max-w-md mx-auto space-y-2">
              <h3 className="text-lg font-semibold text-[#182230]">No matching courses</h3>
              <p className="text-sm text-[#182230]/70">
                Try clearing your filter or upload a PDF, Markdown, Text, Word document, or OpenStax link.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPortal}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add New Course</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => {
              const prog = progressMap[course.id];
              const completedCount = prog?.completedLessonIds.length || 0;
              const pct =
                course.totalPages > 0
                  ? Math.round((completedCount / course.totalPages) * 100)
                  : 0;
              const isReady = course.status === 'ready';

              return (
                <article
                  key={course.id}
                  className="bg-white border border-[#182230]/10 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-[#182230]/25"
                >
                  <div>
                    <div className="aspect-[4/3] w-full bg-[#182230]/5 overflow-hidden">
                      <img
                        src={course.coverImage}
                        alt={course.title}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs text-[#182230]/60 font-mono tabular-nums">
                        <span className="uppercase">{course.sourceType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{course.totalPages} lessons</span>
                        <span aria-hidden="true">·</span>
                        <span>{course.chapters.length} units</span>
                      </div>

                      <h3 className="text-lg font-semibold text-[#182230] leading-snug">
                        {course.title}
                      </h3>
                      <p className="text-sm text-[#182230]/70 line-clamp-2 leading-relaxed">
                        {course.subtitle}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 pb-5 pt-2 space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[#182230]/70 tabular-nums">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {isReady ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[#182230]/50" aria-hidden="true" />
                          )}
                          <span>
                            {isReady ? `${completedCount} / ${course.totalPages} passed` : 'Processing'}
                          </span>
                        </span>
                        <span className="font-mono font-medium">{pct}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-[#182230]/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#1D4ED8] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!isReady}
                      onClick={() => onSelectCourse(course.id)}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-[#1D4ED8] text-white text-sm font-semibold rounded-xl hover:bg-[#1D4ED8]/90 disabled:bg-[#182230]/15 disabled:text-[#182230]/45 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>{completedCount > 0 ? 'Continue Course' : 'Open Course'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
