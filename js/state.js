const STORAGE_KEY = 'vstep_b1_studio_v1';

const defaultState = {
  profile: {
    name: 'Thí sinh VSTEP B1',
    sbd: 'B1.001',
    examDate: '',
    targetScore: 6.5
  },
  stats: {
    listeningAttempts: [],
    readingAttempts: [],
    writingDrafts: {},
    speakingSelfScores: {},
    mockExams: [],
    wrongQuestions: [], // { key, skill, testId, q, stem, userAns, correctAns }
    masteredVocab: [],
    dictationScores: {},
    readingTypeStats: {}
  },
  prefs: {
    readingFontSize: 15.5,
    strictListeningMock: false
  }
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return deepClone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      profile: { ...defaultState.profile, ...(parsed.profile || {}) },
      stats: {
        listeningAttempts: parsed.stats?.listeningAttempts || [],
        readingAttempts: parsed.stats?.readingAttempts || [],
        writingDrafts: parsed.stats?.writingDrafts || {},
        speakingSelfScores: parsed.stats?.speakingSelfScores || {},
        mockExams: parsed.stats?.mockExams || [],
        wrongQuestions: parsed.stats?.wrongQuestions || [],
        masteredVocab: parsed.stats?.masteredVocab || [],
        dictationScores: parsed.stats?.dictationScores || {},
        readingTypeStats: parsed.stats?.readingTypeStats || {}
      },
      prefs: { ...defaultState.prefs, ...(parsed.prefs || {}) }
    };
  } catch {
    return deepClone(defaultState);
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota issues
  }
}

// VSTEP official rounding: nearest 0.5
export function roundHalf(val) {
  return Math.round(val * 2) / 2;
}

export function rawToVstepScore(correct, total) {
  if (!total) return 0;
  return roundHalf((correct / total) * 10);
}

export function calcWritingScore(t1, t2) {
  return roundHalf((Number(t1) + Number(t2) * 2) / 3);
}

export function calcOverallScore(l, r, w, s) {
  return roundHalf((Number(l) + Number(r) + Number(w) + Number(s)) / 4);
}

export function getCefrBand(score) {
  if (score >= 8.5) return { code: 'C1', label: 'Bậc 5 (C1)', passB1: true };
  if (score >= 6.0) return { code: 'B2', label: 'Bậc 4 (B2)', passB1: true };
  if (score >= 4.0) return { code: 'B1', label: 'Đạt chuẩn B1 (Bậc 3)', passB1: true };
  return { code: 'A2', label: 'Chưa đạt B1 (< 4.0)', passB1: false };
}

export function countWords(text) {
  const cleaned = (text || '').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

const LINKING_WORDS = [
  'firstly', 'secondly', 'finally', 'to begin with', 'first and foremost', 'in addition', 'moreover',
  'furthermore', 'on top of that', 'however', 'nevertheless', 'on the other hand',
  'in contrast', 'despite', 'although', 'even though', 'whereas', 'while', 'because', 'since',
  'therefore', 'as a result', 'consequently', 'thus', 'for example', 'for instance',
  'in conclusion', 'to sum up', 'all things considered', 'all in all', 'personally', 'in my opinion'
];

const COMPLEX_MARKERS = [
  'although', 'even though', 'despite', 'whereas', 'while', 'which', 'whose', 'whereby',
  'unless', 'provided that', 'not only', 'in order to', 'so that', 'it is crucial', 'cannot be denied'
];

const B2_VOCAB_MARKERS = [
  'alleviate', 'mitigate', 'detrimental', 'indispensable', 'drawback', 'feasible', 'crucial',
  'significant', 'significantly', 'excessive', 'hectic', 'consequently', 'furthermore',
  'nevertheless', 'vulnerable', 'awareness', 'regulate', 'regulations', 'congestion', 'sustainable'
];

export function analyzeWritingText(text, minWords) {
  const words = countWords(text);
  const paras = (text || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const low = (text || '').toLowerCase();
  const usedLinkers = LINKING_WORDS.filter(lw => {
    const rx = new RegExp(`\\b${lw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return rx.test(low);
  });
  const complexSignals = COMPLEX_MARKERS.filter(m => new RegExp(`\\b${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(low));
  const b2VocabHits = B2_VOCAB_MARKERS.filter(m => new RegExp(`\\b${m}\\b`, 'i').test(low));
  const tokens = (low.match(/[a-z']+/g) || []);
  const uniqueRatio = tokens.length ? Math.round((new Set(tokens).size / tokens.length) * 100) : 0;
  const sentences = (text || '').split(/[.!?]+/).map(s => s.trim()).filter(Boolean).length;
  const target6Words = minWords <= 120 ? 150 : 280;

  let b2ScorePts = 0;
  if (words >= target6Words) b2ScorePts += 2;
  else if (words >= minWords) b2ScorePts += 1;
  if (paras.length >= (minWords <= 120 ? 3 : 4)) b2ScorePts += 1;
  if (usedLinkers.length >= 4) b2ScorePts += 1;
  if (complexSignals.length >= 2) b2ScorePts += 1;
  if (b2VocabHits.length >= 2 || uniqueRatio >= 55) b2ScorePts += 1;

  const estTier = b2ScorePts >= 5 ? 'Đạt chuẩn 6.5–7.0+' : (b2ScorePts >= 3 ? 'Đạt ngưỡng 5.5–6.0 (Cần thêm câu phức)' : 'Mức B1 cơ bản (< 5.5)');

  return {
    words,
    meetsMinWords: words >= minWords,
    meets6PlusWords: words >= target6Words,
    target6Words,
    paragraphs: paras.length,
    sentences,
    usedLinkers,
    complexSignals,
    b2VocabHits,
    uniqueRatio,
    b2ScorePts,
    estTier
  };
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(msg) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}
