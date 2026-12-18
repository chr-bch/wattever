import { createVoskClient, type KaldiRecognizer, type VoskClient } from '@lichess-org/vosk-browser';
import wasmUrl from '@lichess-org/vosk-browser/dist/vosk.wasm?url';
import workerUrl from '@lichess-org/vosk-browser/dist/vosk.worker.js?url';
import { grammar, MODELS, parseCommand, type VoiceCommand, type VoiceLanguage } from './commands';

export type VoiceStatus = { state: 'loading' } | { state: 'listening' } | { state: 'error'; message: string };

/** The same command again within this time is an echo, not a new command */
const REPEAT_MS = 1500;

/** Listens to the microphone and reports commands. Runs fully offline. */
export class VoiceListener {
  private client: VoskClient | null = null;
  private recognizer: KaldiRecognizer | null = null;
  private stream: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private stopped = false;
  private last: { command: VoiceCommand; at: number } | null = null;

  constructor(
    private readonly language: VoiceLanguage,
    private readonly onCommand: (command: VoiceCommand) => void,
    private readonly onStatus: (status: VoiceStatus) => void,
  ) {}

  async start() {
    this.onStatus({ state: 'loading' });
    try {
      // Ask for the microphone first, so the permission prompt appears right away
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      this.client = await createVoskClient({ modelUrl: `/models/${MODELS[this.language]}.tar.gz`, workerUrl, wasmUrl, logLevel: -1 });
      if (this.stopped) return this.stop();
      this.audio = new AudioContext();
      const recognizer = new this.client.KaldiRecognizer(this.audio.sampleRate, JSON.stringify(grammar(this.language)));
      this.recognizer = recognizer;
      recognizer.on('result', (message) => {
        if (message.event === 'result') this.heard(message.result.text);
      });
      recognizer.on('error', (message) => {
        if (message.event === 'error') this.onStatus({ state: 'error', message: message.error });
      });
      // ScriptProcessorNode is deprecated but simple and still supported; the work happens in the worker
      const processor = this.audio.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => recognizer.acceptWaveform(event.inputBuffer);
      this.audio.createMediaStreamSource(this.stream).connect(processor);
      processor.connect(this.audio.destination);
      this.onStatus({ state: 'listening' });
    } catch (e) {
      const error = e as DOMException;
      const message =
        error.name === 'NotAllowedError'
          ? 'Microphone access was denied'
          : error.name === 'NotFoundError'
            ? 'No microphone found'
            : `Voice control not available: ${error.message}`;
      this.stop();
      this.onStatus({ state: 'error', message });
    }
  }

  stop() {
    this.stopped = true;
    this.recognizer?.remove();
    this.client?.terminate();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.audio?.close();
    this.recognizer = this.client = this.stream = this.audio = null;
  }

  /** Also used by tests to feed recognized text without a microphone. */
  heard(text: string) {
    const command = parseCommand(text, this.language);
    if (!command) return;
    const now = Date.now();
    if (this.last?.command === command && now - this.last.at < REPEAT_MS) return;
    this.last = { command, at: now };
    this.onCommand(command);
  }
}
