// Web Audio & MediaRecorder utilities for Headphone Test, Mic Test, and Speaking Recording

export function playTestTone() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  const notes = [440, 554.37, 659.25, 880]; // A major pleasant chime
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t0 = ctx.currentTime + idx * 0.16;
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.35);
  });
  setTimeout(() => ctx.close().catch(() => {}), 1500);
  return true;
}

export function drawIdleWave(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  const bars = 36;
  const bw = (w - 20) / bars;
  for (let i = 0; i < bars; i++) {
    ctx.fillStyle = '#dcfce7';
    const bh = 6;
    ctx.fillRect(10 + i * bw, (h - bh) / 2, bw - 3, bh);
  }
}

export class MicStudio {
  constructor() {
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.audioCtx = null;
    this.analyser = null;
    this.rafId = null;
    this.recognition = null;
    this.transcript = '';
    this.isRecording = false;
  }

  async start(canvas, onTranscript, onStopCallback) {
    if (this.isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Trình duyệt không hỗ trợ ghi âm Micro.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.transcript = '';
    this.isRecording = true;

    // Audio visualizer
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && canvas) {
      this.audioCtx = new AudioCtx();
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      src.connect(this.analyser);
      const dataArr = new Uint8Array(this.analyser.frequencyBinCount);
      const render = () => {
        if (!this.isRecording) return;
        this.analyser.getByteFrequencyData(dataArr);
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        const bars = 32;
        const step = (w - 16) / bars;
        for (let i = 0; i < bars; i++) {
          const val = dataArr[i % dataArr.length] / 255;
          const bh = Math.max(5, val * (h - 12));
          ctx.fillStyle = val > 0.55 ? '#15803d' : (val > 0.25 ? '#16a34a' : '#86efac');
          ctx.fillRect(8 + i * step, (h - bh) / 2, step - 3, bh);
        }
        this.rafId = requestAnimationFrame(render);
      };
      render();
    }

    // MediaRecorder
    this.mediaRecorder = new MediaRecorder(this.stream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.mediaRecorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
      const url = URL.createObjectURL(blob);
      if (onStopCallback) onStopCallback(url, blob, this.transcript.trim());
    };
    this.mediaRecorder.start();

    // Optional Web Speech API live transcription (English)
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR && onTranscript) {
      try {
        this.recognition = new SR();
        this.recognition.lang = 'en-US';
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        let finalStr = '';
        this.recognition.onresult = (evt) => {
          let interim = '';
          for (let i = evt.resultIndex; i < evt.results.length; i++) {
            const t = evt.results[i][0].transcript;
            if (evt.results[i].isFinal) finalStr += t + ' ';
            else interim += t;
          }
          this.transcript = (finalStr + interim).trim();
          onTranscript(this.transcript);
        };
        this.recognition.onerror = () => {};
        this.recognition.start();
      } catch {
        this.recognition = null;
      }
    }
  }

  stop() {
    this.isRecording = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.recognition) {
      try { this.recognition.stop(); } catch {}
      this.recognition = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch {}
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
  }
}

export function stopSpeech() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function speakEnglish(text, rate = 0.95, onEnd = null) {
  if (!('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'en-US';
  utter.rate = rate;
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find(v => /en[-_](US|GB)/i.test(v.lang) && /natural|google|zira|david|aria|jenny/i.test(v.name))
    || voices.find(v => /^en/i.test(v.lang));
  if (preferred) utter.voice = preferred;
  if (onEnd) utter.onend = onEnd;
  window.speechSynthesis.speak(utter);
  return true;
}
