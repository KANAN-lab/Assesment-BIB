import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Zap,
  Award,
  Sparkles,
  Loader2,
  ShieldAlert,
  Timer,
  Lock,
  Play,
} from 'lucide-react';
import { QuizQuestion } from '../types/assessment';
import { generateDailyQuiz } from '../lib/geminiService';
import { SystemConfigService } from '../domain/SystemConfigService';

interface DailyQuestModalProps {
  quizzes?: QuizQuestion[];
  workerDivision?: string;
  workerRole?: string;
  workerId?: string;
  workerName?: string;
  workerTier?: string;
  onClose: () => void;
  onCompleteQuiz: (pointsEarned: number) => void;
}

export const DailyQuestModal: React.FC<DailyQuestModalProps> = ({
  quizzes: initialQuizzes,
  workerDivision = 'Gudang Logistik',
  workerRole = 'Operator',
  workerId,
  workerName,
  workerTier,
  onClose,
  onCompleteQuiz,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [activeQuizzes, setActiveQuizzes] = useState<QuizQuestion[]>(initialQuizzes || []);
  const [loadingAI, setLoadingAI] = useState<boolean>(!initialQuizzes || initialQuizzes.length === 0);
  const [isAiGenerated, setIsAiGenerated] = useState<boolean>(false);

  // Anti-Cheat & Quiz Flow States
  const [isStarted, setIsStarted] = useState<boolean>(false);
  const [isAntiCheatViolated, setIsAntiCheatViolated] = useState<boolean>(false);
  const [timeLeft, setTimeLeft] = useState<number>(15);

  const [currentQuizIndex, setCurrentQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isAnswerSubmitted, setIsAnswerSubmitted] = useState(false);
  const [totalPointsEarned, setTotalPointsEarned] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const handleAttemptClose = () => {
    if (isStarted && !isFinished && !isAntiCheatViolated) {
      setShowExitConfirm(true);
    } else {
      onClose();
    }
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleAttemptClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isStarted, isFinished, isAntiCheatViolated]);

  useEffect(() => {
    if (initialQuizzes && initialQuizzes.length > 0) {
      setActiveQuizzes(initialQuizzes);
      setLoadingAI(false);
      return;
    }

    const loadAiQuiz = async () => {
      setLoadingAI(true);
      try {
        const generated = await generateDailyQuiz(
          workerDivision,
          workerRole,
          workerId,
          workerName,
          workerTier
        );
        setActiveQuizzes(generated);
        setIsAiGenerated(generated.length > 0);
      } catch (err) {
        console.warn('Gagal memuat kuis AI:', err);
      } finally {
        setLoadingAI(false);
      }
    };

    loadAiQuiz();
  }, [initialQuizzes, workerDivision, workerRole, workerId, workerName, workerTier]);

  // ─── 1. Anti-Cheat Detection: VisibilityChange (3s grace period for mobile/PDA) & BeforeUnload ─
  useEffect(() => {
    if (
      !isStarted ||
      isFinished ||
      isAntiCheatViolated ||
      loadingAI ||
      activeQuizzes.length === 0
    ) {
      return;
    }

    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (!graceTimer) {
          graceTimer = setTimeout(() => {
            graceTimer = null;
            if (document.visibilityState === 'hidden') {
              console.warn('🚨 [Anti-Cheat] Terdeteksi berpindah tab/aplikasi >3 detik. Kuis di-void!');
              setIsAntiCheatViolated(true);
            }
          }, 3000);
        }
      } else if (document.visibilityState === 'visible') {
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = null;
        }
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      if (graceTimer) clearTimeout(graceTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isStarted, isFinished, isAntiCheatViolated, loadingAI, activeQuizzes.length]);

  // ─── 2. Countdown Timer Engine (15s Per Question) ──────────────────────────
  useEffect(() => {
    if (
      !isStarted ||
      isFinished ||
      isAntiCheatViolated ||
      loadingAI ||
      isAnswerSubmitted ||
      activeQuizzes.length === 0
    ) {
      return;
    }

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setIsAnswerSubmitted(true);
          setTimeout(() => {
            handleNextQuestionAuto();
          }, 1200);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    isStarted,
    isFinished,
    isAntiCheatViolated,
    loadingAI,
    isAnswerSubmitted,
    currentQuizIndex,
    activeQuizzes.length,
  ]);

  useEffect(() => {
    if (isStarted && !isFinished) {
      setTimeLeft(15);
    }
  }, [currentQuizIndex, isStarted]);

  const activeQuiz = activeQuizzes[currentQuizIndex];

  const handleSelectOption = (index: number) => {
    if (isAnswerSubmitted) return;
    setSelectedOption(index);
  };

  const handleSubmitAnswer = () => {
    if (selectedOption === null || !activeQuiz) return;
    setIsAnswerSubmitted(true);
    setAnsweredCount((prev) => prev + 1);

    if (selectedOption === activeQuiz.correctAnswerIndex) {
      setCorrectCount((prev) => prev + 1);
      setTotalPointsEarned((prev) => prev + activeQuiz.pointsReward);
    }
  };

  const handleNextQuestionAuto = () => {
    setCurrentQuizIndex((prev) => {
      if (prev < activeQuizzes.length - 1) {
        setSelectedOption(null);
        setIsAnswerSubmitted(false);
        return prev + 1;
      } else {
        setIsFinished(true);
        return prev;
      }
    });
  };

  const isPerfectScore = activeQuizzes.length > 0 && correctCount === activeQuizzes.length;
  const perfectBonus = isPerfectScore
    ? SystemConfigService.getConfig().perfectQuizBonusPoints || 0
    : 0;
  const finalTotalPoints = totalPointsEarned + perfectBonus;

  const handleClaimPoints = () => {
    onCompleteQuiz(finalTotalPoints);
    onClose();
  };

  const handleFinishViolatedQuiz = () => {
    onCompleteQuiz(0);
    onClose();
  };

  const handleConfirmExit = () => {
    if (answeredCount === 0) {
      onClose();
    } else {
      onCompleteQuiz(totalPointsEarned);
      onClose();
    }
  };

  const timerPercentage = Math.max(0, Math.min(100, (timeLeft / 15) * 100));
  let timerBarColor = 'bg-emerald-500';
  if (timeLeft < 5) {
    timerBarColor = 'bg-rose-500 animate-pulse';
  } else if (timeLeft < 8) {
    timerBarColor = 'bg-amber-500';
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] overflow-y-auto bg-black/90 backdrop-blur-xl p-0 sm:p-4 flex items-center justify-center min-h-screen animate-fade-in"
      onClick={handleAttemptClose}
    >
      <div
        className="card-elevated w-full max-w-xl p-4 sm:p-6 relative h-[100dvh] sm:h-auto sm:max-h-[92dvh] rounded-none sm:rounded-2xl m-auto flex flex-col justify-between overflow-y-auto overscroll-contain custom-scrollbar shadow-2xl animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeBtnRef}
          onClick={handleAttemptClose}
          className="absolute top-3 right-3 sm:top-4 sm:right-4 w-10 h-10 flex items-center justify-center text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition z-10 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          aria-label="Tutup kuis"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Konfirmasi Keluar Kuis */}
        {showExitConfirm && (
          <div className="absolute inset-0 bg-zinc-950/95 z-50 p-6 flex flex-col justify-center items-center text-center animate-fade-in">
            <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mb-3">
              <AlertCircle className="w-6 h-6 text-rose-400" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1">Yakin Ingin Keluar dari Kuis?</h3>
            <p className="text-xs text-zinc-400 max-w-xs mb-5 leading-relaxed">
              {answeredCount === 0
                ? 'Anda belum menjawab soal apa pun. Keluar sekarang akan membatalkan sesi tanpa mengunci kuis hari ini.'
                : `Anda sudah menjawab ${answeredCount} soal. Keluar sekarang akan menyelesaikan kuis hari ini dengan skor terkumpul (+${totalPointsEarned} PTS).`}
            </p>
            <div className="flex flex-col-reverse sm:flex-row gap-2 w-full max-w-xs">
              <button
                onClick={handleConfirmExit}
                className="flex-1 min-h-[40px] py-2 bg-zinc-800 hover:bg-zinc-700 text-rose-400 border border-rose-500/30 font-bold text-xs rounded-xl transition"
              >
                {answeredCount === 0 ? 'Batal & Tutup' : `Keluar (+${totalPointsEarned} PTS)`}
              </button>
              <button
                onClick={() => setShowExitConfirm(false)}
                className="flex-1 min-h-[44px] py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition"
              >
                Lanjutkan Kuis
              </button>
            </div>
          </div>
        )}

        {loadingAI ? (
          <div className="flex flex-col items-center justify-center my-auto py-12 text-center">
            <div className="w-14 h-14 rounded-full bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center mb-4">
              <Sparkles className="w-7 h-7 text-indigo-400 animate-pulse" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1 flex items-center gap-2">
              <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
              Menyiapkan Soal Kuis Keselamatan...
            </h3>
            <p className="text-xs text-zinc-400 max-w-xs">
              Gappy AI sedang menyusun soal K3 & SOP logistik khusus divisi {workerDivision}.
            </p>
          </div>
        ) : activeQuizzes.length === 0 ? (
          <div className="flex flex-col items-center justify-center my-auto py-8 text-center">
            <div className="w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mb-4">
              <AlertCircle className="w-7 h-7 text-amber-400" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1">
              Kuis Safety Harian Belum Tersedia
            </h3>
            <p className="text-xs text-zinc-400 max-w-sm mb-6 leading-relaxed">
              Sistem Gappy AI sedang tidak dapat dijangkau atau belum memuat soal kuis harian untuk Anda saat ini.
            </p>
            <button
              onClick={onClose}
              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold text-xs rounded-xl transition border border-zinc-700"
            >
              Tutup
            </button>
          </div>
        ) : isAntiCheatViolated ? (
          <div className="flex flex-col items-center justify-center my-auto py-6 text-center animate-fade-in">
            <div className="w-16 h-16 rounded-full bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mb-4">
              <ShieldAlert className="w-8 h-8 text-rose-500 animate-pulse" />
            </div>
            <span className="inline-block bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full mb-2">
              Anti-Cheat Security Violation
            </span>
            <h3 className="text-base font-extrabold text-white mb-2">
              Kuis Gugur (Void): Terdeteksi Perpindahan Tab / Fokus
            </h3>
            <p className="text-xs text-zinc-400 max-w-sm mb-6 leading-relaxed">
              Sistem mendeteksi Anda berpindah tab atau meninggalkan halaman. Sesuai integritas, kuis dinyatakan gugur (0 Poin).
            </p>
            <button
              onClick={handleFinishViolatedQuiz}
              className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-xl transition shadow-lg shadow-rose-950/40"
            >
              Saya Mengerti & Selesaikan Sesi
            </button>
          </div>
        ) : !isStarted ? (
          <div className="flex flex-col justify-between my-auto py-2">
            <div className="text-center mb-5">
              <div className="w-12 h-12 bg-indigo-500/10 rounded-full border border-indigo-500/30 flex items-center justify-center mx-auto mb-3">
                <Lock className="w-6 h-6 text-indigo-400" />
              </div>
              <h3 className="text-base font-black text-white mb-1">
                Aturan Integritas Kuis & Proteksi Anti-Cheat
              </h3>
              <p className="text-xs text-zinc-400">
                Kuis K3 harian khusus untuk <strong className="text-white font-bold">{workerName || 'Pekerja'}</strong> ({workerRole}).
              </p>
            </div>
            <div className="space-y-2.5 mb-6">
              <div className="p-3 bg-zinc-900/80 border border-zinc-800 rounded-xl flex items-start gap-3">
                <Timer className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">Timer 15 Detik Per Soal</h4>
                  <p className="text-[11px] text-zinc-400">Waktu terbatas untuk menguji respon cepat Anda.</p>
                </div>
              </div>
              <div className="p-3 bg-zinc-900/80 border border-zinc-800 rounded-xl flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-white">Dilarang Berpindah Tab</h4>
                  <p className="text-[11px] text-zinc-400">Kuis otomatis gugur (0 Poin) jika Anda meninggalkan halaman lebih dari 3 detik.</p>
                </div>
              </div>
            </div>
            <button
              onClick={() => setIsStarted(true)}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-white" />
              Saya Mengerti, Mulai Kuis Sekarang
            </button>
          </div>
        ) : !isFinished && activeQuiz ? (
          <div>
            <div className="flex items-center justify-between gap-2 pr-10 text-xs font-semibold mb-2">
              <div className="flex items-center gap-2 text-emerald-400">
                <Zap className="w-4 h-4 text-amber-400 fill-amber-400" />
                <span>Gappy Safety Quest</span>
              </div>
              {isAiGenerated && (
                <span className="flex items-center gap-1 bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  <Sparkles className="w-3 h-3 text-indigo-400" />
                  Gappy AI
                </span>
              )}
            </div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-zinc-400 font-medium">
                Soal {currentQuizIndex + 1} dari {activeQuizzes.length}
              </span>
              <div
                className={`flex items-center gap-1.5 font-mono font-bold text-xs px-2.5 py-1 rounded-md border ${
                  timeLeft < 5 ? 'bg-rose-500/15 border-rose-500/40 text-rose-400 animate-pulse' : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                }`}
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{timeLeft}s</span>
              </div>
            </div>
            <div className="w-full bg-zinc-900 rounded-full h-1.5 mb-4 overflow-hidden border border-zinc-800/60">
              <div
                className={`h-full transition-all duration-1000 ease-linear ${timerBarColor}`}
                style={{ width: `${timerPercentage}%` }}
              />
            </div>
            <h3 className="text-base font-bold text-white mb-3">{activeQuiz.question}</h3>
            <div className="space-y-2 mb-5">
              {activeQuiz.options.map((option, idx) => {
                let btnStyle = 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800';
                if (selectedOption === idx) btnStyle = 'bg-emerald-600/20 border-emerald-500 text-emerald-200';
                if (isAnswerSubmitted) {
                  if (idx === activeQuiz.correctAnswerIndex) btnStyle = 'bg-emerald-600/30 border-emerald-500 text-emerald-200 font-bold';
                  else if (selectedOption === idx) btnStyle = 'bg-rose-600/30 border-rose-500 text-rose-200';
                }
                return (
                  <button key={idx} onClick={() => handleSelectOption(idx)} disabled={isAnswerSubmitted} className={`w-full text-left p-3 rounded-xl border text-xs ${btnStyle}`}>
                    {option}
                  </button>
                );
              })}
            </div>
            {isAnswerSubmitted && (
              <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-xl mb-4 text-xs">
                <div className="font-bold text-white mb-1">
                  {selectedOption === activeQuiz.correctAnswerIndex ? <span className="text-emerald-400">✓ Benar! (+{activeQuiz.pointsReward})</span> : selectedOption === null ? <span className="text-amber-400">⏱️ Waktu Habis</span> : <span className="text-rose-400">✕ Kurang Tepat</span>}
                </div>
                <p className="text-[11px] text-zinc-400">{activeQuiz.explanation}</p>
              </div>
            )}
            <div className="flex justify-end pt-2">
              {!isAnswerSubmitted ? (
                <button onClick={handleSubmitAnswer} disabled={selectedOption === null} className="px-5 py-2 bg-emerald-600 disabled:opacity-50 text-white font-bold text-xs rounded-xl">Jawab</button>
              ) : (
                <button onClick={handleNextQuestionAuto} className="px-5 py-2 bg-emerald-600 text-white font-bold text-xs rounded-xl">Berikutnya</button>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-4 my-auto">
            <div className="w-14 h-14 bg-emerald-500/10 rounded-full border border-emerald-500/30 flex items-center justify-center mx-auto mb-3">
              <Award className="w-7 h-7 text-emerald-400" />
            </div>
            <h3 className="text-lg font-black text-white mb-1">Kuis Selesai!</h3>
            <p className="text-xs text-zinc-400 mb-3">
              Jawaban Benar:{' '}
              <strong className="text-white">
                {correctCount} / {activeQuizzes.length}
              </strong>{' '}
              soal
            </p>
            <div className="bg-zinc-900 border border-emerald-500/30 p-4 rounded-xl mb-6 space-y-2.5 text-left">
              <div className="text-center text-2xl font-black text-emerald-400">
                +{finalTotalPoints} PTS
              </div>
              <div className="border-t border-zinc-800 pt-2.5 space-y-1 text-xs">
                <div className="flex items-center justify-between text-zinc-300">
                  <span>Skor Soal ({correctCount}/{activeQuizzes.length} benar)</span>
                  <span className="font-mono font-bold text-white">+{totalPointsEarned} PTS</span>
                </div>
                <div className="flex items-center justify-between text-amber-300">
                  <span>Bonus Sempurna {isPerfectScore ? '(100% Benar)' : '(Belum Sempurna)'}</span>
                  <span className="font-mono font-bold">+{perfectBonus} PTS</span>
                </div>
              </div>
              <p className="text-[11px] text-zinc-400 bg-zinc-950/70 border border-zinc-800 rounded-lg px-2.5 py-2 leading-relaxed">
                Total poin dasar di atas akan dikalikan otomatis dengan{' '}
                <strong className="text-amber-300">Streak Multiplier</strong> aktif Anda (1.2x ≥7 hari, 1.5x ≥14 hari, 2.0x ≥30 hari) saat disimpan ke server.
              </p>
            </div>
            <button onClick={handleClaimPoints} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition">Klaim & Tutup</button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
