// src/components/SopAssessmentRunner.tsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  ClipboardCheck,
  Sparkles,
  TrendingUp,
  Award,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { SopAssessmentConfig, SopQuizQuestion } from '../types/sop';

export interface SopAssessmentResult {
  score: number;
  correctCount: number;
  totalQuestions: number;
  passed: boolean;
  attempts: number;
}

interface SopAssessmentRunnerProps {
  mode: 'pre_test' | 'post_test';
  slideId: string;
  config: SopAssessmentConfig;
  preTestBaselineScore?: number | null;
  previousResult?: SopAssessmentResult | null;
  maxAttempts?: number;
  initialAttempts?: number;
  isLockedForCoaching?: boolean;
  onAttemptRecorded?: (
    result: SopAssessmentResult
  ) =>
    | Promise<{ lockedForCoaching?: boolean; attempts?: number; maxAttempts?: number } | void>
    | { lockedForCoaching?: boolean; attempts?: number; maxAttempts?: number }
    | void;
  onComplete: (result: SopAssessmentResult) => void;
}

function shuffleList<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function shuffleQuestionsAndOptions(questions: SopQuizQuestion[]): SopQuizQuestion[] {
  return shuffleList(questions).map((q) => {
    const indexedOptions = (q.options || []).map((text, idx) => ({
      text,
      isCorrect: idx === q.correctAnswerIndex,
    }));
    const shuffledOptions = shuffleList(indexedOptions);
    const mappedCorrectIdx = shuffledOptions.findIndex((o) => o.isCorrect);
    return {
      ...q,
      options: shuffledOptions.map((o) => o.text),
      correctAnswerIndex: mappedCorrectIdx >= 0 ? mappedCorrectIdx : 0,
    };
  });
}

export const SopAssessmentRunner: React.FC<SopAssessmentRunnerProps> = ({
  mode,
  slideId,
  config,
  preTestBaselineScore,
  previousResult,
  maxAttempts = 3,
  initialAttempts = 0,
  isLockedForCoaching = false,
  onAttemptRecorded,
  onComplete,
}) => {
  const baseQuestions = config.questions || [];
  const isPre = mode === 'pre_test';
  const passingScore = !isPre ? (config.passingScore ?? 75) : 0;
  const allowRetry = !isPre ? (config.allowRetry !== false) : false;
  const effectiveMaxAttempts = Math.max(1, maxAttempts || 3);

  const [retakeSeed, setRetakeSeed] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState<boolean>(!!previousResult);
  const [attempts, setAttempts] = useState<number>(
    Math.max(previousResult?.attempts || 0, initialAttempts || 0)
  );
  const [result, setResult] = useState<SopAssessmentResult | null>(previousResult || null);
  const [lockedByEscalation, setLockedByEscalation] = useState<boolean>(isLockedForCoaching);

  useEffect(() => {
    setRetakeSeed(0);
    setAnswers({});
    setSubmitted(!!previousResult);
    setAttempts(Math.max(previousResult?.attempts || 0, initialAttempts || 0));
    setResult(previousResult || null);
    setLockedByEscalation(isLockedForCoaching);
  }, [slideId]);

  useEffect(() => {
    if (initialAttempts > attempts) {
      setAttempts(initialAttempts);
    }
  }, [initialAttempts]);

  useEffect(() => {
    if (isLockedForCoaching) {
      setLockedByEscalation(true);
    }
  }, [isLockedForCoaching]);

  // Saat retake (retakeSeed > 0), acak urutan soal & pilihan jawaban sambil menjaga pemetaan correctAnswerIndex
  const questions = useMemo(() => {
    if (isPre || retakeSeed === 0) return baseQuestions;
    return shuffleQuestionsAndOptions(baseQuestions);
  }, [baseQuestions, retakeSeed, isPre]);

  if (questions.length === 0) {
    return (
      <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-zinc-400">
        Belum ada soal pada sesi {isPre ? 'Pre-Test' : 'Post-Test'} ini.
      </div>
    );
  }

  const effectiveAttempts = Math.max(attempts, initialAttempts || 0);
  const isPostLocked =
    !isPre &&
    !result?.passed &&
    (lockedByEscalation || isLockedForCoaching || effectiveAttempts >= effectiveMaxAttempts);
  const remainingAttempts = Math.max(0, effectiveMaxAttempts - effectiveAttempts);
  const allAnswered = questions.every((_, idx) => answers[idx] !== undefined);

  const handleSubmit = async () => {
    if (!allAnswered || isPostLocked) return;
    let correctCount = 0;
    questions.forEach((q, idx) => {
      if (answers[idx] === q.correctAnswerIndex) correctCount++;
    });

    const score = Math.round((correctCount / questions.length) * 100);
    const passed = isPre ? true : score >= passingScore;
    const nextAttempts = effectiveAttempts + 1;
    const nextResult: SopAssessmentResult = {
      score,
      correctCount,
      totalQuestions: questions.length,
      passed,
      attempts: nextAttempts,
    };

    setAttempts(nextAttempts);
    setSubmitted(true);
    setResult(nextResult);
    onComplete(nextResult);

    if (!isPre && !passed && nextAttempts >= effectiveMaxAttempts) {
      setLockedByEscalation(true);
    }

    if (!isPre && onAttemptRecorded) {
      try {
        const recorded = await onAttemptRecorded(nextResult);
        if (recorded) {
          if (typeof recorded.attempts === 'number' && recorded.attempts > nextAttempts) {
            setAttempts(recorded.attempts);
          }
          if (recorded.lockedForCoaching) {
            setLockedByEscalation(true);
          }
        }
      } catch (err) {
        console.warn('[SopAssessmentRunner] Gagal mencatat percobaan Post-Test:', err);
      }
    }

    if (!isPre && passed) {
      import('canvas-confetti')
        .then(({ default: confetti }) => {
          confetti({ particleCount: 70, spread: 65, origin: { y: 0.7 } });
        })
        .catch(() => {});
    }
  };

  const handleRetry = () => {
    if (isPostLocked) return;
    setAnswers({});
    setSubmitted(false);
    setResult(null);
    setRetakeSeed((prev) => prev + 1);
  };

  const showAnswerKey = submitted && !isPre && Boolean(result?.passed);
  const learningGain =
    !isPre && result && preTestBaselineScore !== null && preTestBaselineScore !== undefined
      ? result.score - preTestBaselineScore
      : null;

  return (
    <div className="space-y-3 bg-zinc-900/90 border border-zinc-800 rounded-xl p-4">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800">
        <span
          className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded border flex items-center gap-1.5 ${
            isPre
              ? 'text-sky-300 bg-sky-950/60 border-sky-700/50'
              : isPostLocked
              ? 'text-rose-300 bg-rose-950/70 border-rose-700/60'
              : 'text-emerald-300 bg-emerald-950/60 border-emerald-700/50'
          }`}
        >
          {isPostLocked ? <Lock className="w-3.5 h-3.5" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
          {isPre
            ? 'Pre-Test · Pemahaman Awal'
            : `Post-Test · Evaluasi Kelulusan (Min. ${passingScore}%)`}
        </span>
        <div className="flex items-center gap-2">
          {!isPre && (
            <span
              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                isPostLocked
                  ? 'bg-rose-950/70 text-rose-300 border-rose-700/60'
                  : 'bg-zinc-950 text-zinc-300 border-zinc-700'
              }`}
            >
              Percobaan {Math.min(effectiveAttempts, effectiveMaxAttempts)} dari {effectiveMaxAttempts}
            </span>
          )}
          <span className="text-[10px] text-zinc-400 font-semibold">
            {questions.length} Soal Pilihan Ganda
          </span>
        </div>
      </div>

      {config.instructions && (
        <p className="text-[11px] text-zinc-300 bg-zinc-950/80 border border-zinc-800 rounded-lg px-3 py-2">
          {config.instructions}
        </p>
      )}

      {isPre && !submitted && (
        <p className="text-[11px] text-sky-300/90 bg-sky-950/30 border border-sky-800/40 rounded-lg px-3 py-2">
          Jawab sesuai pemahaman Anda saat ini sebelum membaca materi SOP. Skor Pre-Test tidak menggugurkan, namun menjadi pembanding peningkatan pemahaman Anda di Post-Test.
        </p>
      )}

      {/* Coaching Lock Banner saat dibuka ulang dalam kondisi terkunci */}
      {isPostLocked && (
        <div className="p-3.5 bg-rose-950/60 border border-rose-500/50 rounded-xl space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-1.5 text-rose-200 font-black">
              <Lock className="w-4 h-4 text-rose-400 shrink-0" />
              Terkunci — Perlu Coaching Trainer/Supervisor
            </span>
            <span className="text-[10px] font-mono text-rose-200 bg-rose-900/70 px-2 py-0.5 rounded border border-rose-700/60">
              Percobaan {Math.min(effectiveAttempts, effectiveMaxAttempts)} dari {effectiveMaxAttempts}
            </span>
          </div>
          <p className="text-[11px] text-rose-200/90 leading-relaxed">
            Batas maksimal {effectiveMaxAttempts}× percobaan Post-Test telah tercapai. Laporan eskalasi otomatis dikirim ke Supervisor/Trainer. Anda tetap dapat meninjau ulang slide materi/PDF sambil menunggu sesi coaching &amp; pembukaan akses tes.
          </p>
          {result && !result.passed && (
            <div className="text-[11px] text-zinc-200 pt-1 border-t border-rose-500/20 flex items-center gap-3 flex-wrap">
              <span>
                Skor Terakhir: <strong className="text-rose-300">{result.score}%</strong> (Min. {passingScore}%)
              </span>
              <span>
                Benar: <strong className="text-white">{result.correctCount}/{result.totalQuestions}</strong>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Question Cards */}
      {(!isPostLocked || submitted) && (
        <div className="space-y-3">
          {questions.map((q, qIdx) => {
            const picked = answers[qIdx];
            return (
              <div key={`${q.id || qIdx}-${retakeSeed}`} className="p-3 bg-zinc-950/70 border border-zinc-800 rounded-xl space-y-2">
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-zinc-800 text-zinc-200 font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                    {qIdx + 1}
                  </span>
                  <p className="text-xs font-bold text-white leading-snug">{q.question}</p>
                </div>

                <div className="space-y-1.5 pl-0 sm:pl-7">
                  {q.options.map((opt, optIdx) => {
                    const isSelected = picked === optIdx;
                    const isCorrect = optIdx === q.correctAnswerIndex;
                    let btnStyle = 'bg-zinc-900 border-zinc-700/80 text-zinc-300 hover:border-zinc-500';

                    if (submitted) {
                      if (showAnswerKey) {
                        // Kunci jawaban HANYA tampil saat Post-Test LULUS
                        if (isCorrect) {
                          btnStyle = 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-bold';
                        } else if (isSelected && !isCorrect) {
                          btnStyle = 'bg-rose-950/60 border-rose-500 text-rose-200 line-through';
                        }
                      } else if (isPre) {
                        if (isSelected && isCorrect) {
                          btnStyle = 'bg-emerald-950/50 border-emerald-500/70 text-emerald-200 font-bold';
                        } else if (isSelected) {
                          btnStyle = 'bg-sky-950/50 border-sky-500/70 text-sky-200';
                        }
                      } else {
                        // Post-Test GAGAL: anti-bocor kunci — tampilkan hanya pilihan user secara netral
                        btnStyle = isSelected
                          ? 'bg-zinc-800/90 border-zinc-500 text-zinc-100 font-semibold'
                          : 'bg-zinc-900/70 border-zinc-800 text-zinc-400';
                      }
                    } else if (isSelected) {
                      btnStyle = isPre
                        ? 'bg-sky-950/50 border-sky-500 text-sky-200 font-bold'
                        : 'bg-emerald-950/50 border-emerald-500 text-emerald-200 font-bold';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={submitted || isPostLocked}
                        onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                        className={`w-full text-left p-2.5 rounded-lg border text-xs transition flex items-start gap-2 ${btnStyle}`}
                      >
                        <span className="w-5 h-5 rounded-full bg-zinc-800 font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span className="flex-1 leading-relaxed">{opt}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Pembahasan HANYA ditampilkan saat Post-Test LULUS agar tidak membocorkan kunci saat gagal */}
                {showAnswerKey && q.explanation && (
                  <p className="text-[11px] text-zinc-400 pl-0 sm:pl-7 pt-1 leading-relaxed">
                    <strong className="text-zinc-200">Pembahasan:</strong> {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Action / Result Footer */}
      {isPostLocked ? null : !submitted ? (
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!allAnswered}
          className={`w-full py-2.5 disabled:opacity-40 text-white font-bold rounded-xl text-xs transition shadow-lg ${
            isPre
              ? 'bg-sky-600 hover:bg-sky-500 shadow-sky-900/30'
              : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-900/30'
          }`}
        >
          {isPre
            ? `Simpan Jawaban Pre-Test (${Object.keys(answers).length}/${questions.length})`
            : `Kirim Jawaban Post-Test (${Object.keys(answers).length}/${questions.length})`}
        </button>
      ) : result && isPre ? (
        <div className="p-3 bg-sky-500/10 border border-sky-500/30 rounded-xl space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sky-300 font-bold">
              <Sparkles className="w-4 h-4 shrink-0" />
              Pre-Test Selesai — Skor Awal: {result.score}%
            </span>
            <span className="text-[10px] font-mono text-sky-200 bg-sky-950/70 px-2 py-0.5 rounded">
              {result.correctCount}/{result.totalQuestions} Benar
            </span>
          </div>
          <p className="text-[11px] text-zinc-300">
            Lanjutkan membaca dokumen &amp; materi SOP berikut untuk meningkatkan pemahaman Anda sebelum menghadapi Post-Test.
          </p>
        </div>
      ) : result && !result.passed ? (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-rose-300 font-bold">
              <XCircle className="w-4 h-4 shrink-0" />
              Belum Lulus — Skor Anda {result.score}% (Min. {passingScore}%)
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-mono text-zinc-200 bg-zinc-900 px-2 py-0.5 rounded border border-zinc-700">
                {result.correctCount}/{result.totalQuestions} Benar
              </span>
              <span className="text-[10px] font-mono text-rose-200 bg-rose-950/70 px-2 py-0.5 rounded border border-rose-800/60">
                Percobaan {effectiveAttempts} dari {effectiveMaxAttempts}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-zinc-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              Kunci jawaban disembunyikan hingga Anda lulus. Sisa kesempatan:{' '}
              <strong className="text-amber-300">{remainingAttempts}× lagi</strong>. Tinjau ulang materi SOP lalu ulangi Post-Test (urutan soal &amp; opsi akan diacak).
            </span>
          </p>
          {allowRetry && remainingAttempts > 0 && (
            <button
              type="button"
              onClick={handleRetry}
              className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Ulangi Post-Test ({remainingAttempts} kesempatan tersisa)
            </button>
          )}
        </div>
      ) : result ? (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-emerald-300 font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Lulus Post-Test — Skor Akhir: {result.score}%
            </span>
            <span className="text-[10px] font-mono text-emerald-200 bg-emerald-950/70 px-2 py-0.5 rounded">
              {result.correctCount}/{result.totalQuestions} Benar
            </span>
          </div>
          {learningGain !== null && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-500/20 text-[11px]">
              <span className="text-zinc-300">
                Pre-Test: <strong className="text-white">{preTestBaselineScore}%</strong>
              </span>
              <span className="text-zinc-500">→</span>
              <span className="text-zinc-300">
                Post-Test: <strong className="text-emerald-300">{result.score}%</strong>
              </span>
              <span
                className={`px-2 py-0.5 rounded font-bold inline-flex items-center gap-1 ${
                  learningGain > 0
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/50'
                    : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {learningGain > 0 ? <TrendingUp className="w-3 h-3" /> : <Award className="w-3 h-3" />}
                {learningGain > 0 ? `+${learningGain}% Peningkatan` : learningGain === 0 ? 'Konsisten' : `${learningGain}%`}
              </span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
