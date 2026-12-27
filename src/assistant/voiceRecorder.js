/**
 * Enregistrement vocal fluide avec repli automatique.
 * Double moteur : Whisper (via Cloudflare Worker) ou SpeechRecognition navigateur.
 */

const DEFAULT_AI_WORKER_URL = 'https://bagre-a-replay.123moussa-dl.workers.dev';

export function getWorkerUrl() {
  try {
    return (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_AI_WORKER_URL) || DEFAULT_AI_WORKER_URL;
  } catch (_) { return DEFAULT_AI_WORKER_URL; }
}

export function isWorkerConfigured() {
  return !!getWorkerUrl();
}

export class VoiceRecorder {
  constructor({ onResult, onError, onStatus } = {}) {
    this.onResult = onResult || (() => {});
    this.onError = onError || (() => {});
    this.onStatus = onStatus || (() => {});
    this.recording = false;
    this.mediaRecorder = null;
    this.chunks = [];
    this.recognition = null;
    this.listening = false;
  }

  // Engine 1: Whisper via Cloudflare Worker
  async startWhisper() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('MediaRecorder non supporté');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.mediaRecorder = new MediaRecorder(stream);
    this.chunks = [];
    this.mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) this.chunks.push(e.data); };
    this.mediaRecorder.onstop = async () => {
      try {
        const blob = new Blob(this.chunks, { type: 'audio/webm' });
        const formData = new FormData();
        formData.append('audio', blob, 'audio.webm');
        const workerUrl = getWorkerUrl();
        const res = await fetch(workerUrl + '/transcribe', { method: 'POST', body: formData });
        if (!res.ok) throw new Error('Transcription échouée');
        const data = await res.json();
        if (data && data.text) this.onResult(data.text);
      } catch (e) {
        this.onError(e && e.message ? e.message : e);
      }
      stream.getTracks().forEach(t => t.stop());
    };
    this.mediaRecorder.start();
    this.recording = true;
    this.onStatus('listening');
  }

  stopWhisper() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.recording = false;
    this.onStatus('stopped');
  }

  // Engine 2: Browser SpeechRecognition (repli)
  startBrowser() {
    const SpeechRecognition = (typeof window !== 'undefined') && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      this.onError('Dictée vocale non supportée par ce navigateur.');
      return;
    }
    this.recognition = new SpeechRecognition();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = 'fr-FR';
    this.recognition.onresult = (ev) => {
      let finalText = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
      }
      if (finalText) this.onResult(finalText);
    };
    this.recognition.onerror = (e) => { this.onError(e && e.error ? e.error : 'erreur'); };
    this.recognition.onend = () => { this.listening = false; this.onStatus('stopped'); };
    this.recognition.start();
    this.listening = true;
    this.onStatus('listening');
  }

  stopBrowser() {
    if (this.recognition) {
      try { this.recognition.stop(); } catch (_) {}
    }
    this.listening = false;
    this.onStatus('stopped');
  }

  // Auto-select engine
  async start() {
    if (isWorkerConfigured()) {
      try {
        await this.startWhisper();
        return 'whisper';
      } catch (e) {
        // Fallback to browser
        this.startBrowser();
        return 'browser';
      }
    } else {
      this.startBrowser();
      return 'browser';
    }
  }

  stop() {
    if (this.recording) this.stopWhisper();
    if (this.listening) this.stopBrowser();
  }

  isRecording() {
    return this.recording || this.listening;
  }
}

export default VoiceRecorder;