export type VoiceCommand = 'pause' | 'resume' | 'skip' | 'harder' | 'easier';
export type VoiceLanguage = 'de' | 'en';

/** Phrases per command. Only these words are recognized, everything else counts as noise. */
export const PHRASES: Record<VoiceLanguage, Record<VoiceCommand, string[]>> = {
  de: {
    pause: ['pause'],
    resume: ['weiter'],
    skip: ['überspringen', 'segment überspringen'],
    harder: ['härter'],
    easier: ['sanfter', 'leichter'],
  },
  en: {
    pause: ['pause'],
    resume: ['resume', 'continue'],
    skip: ['skip', 'skip segment', 'next segment'],
    harder: ['harder'],
    easier: ['easier', 'lighter'],
  },
};

export const MODELS: Record<VoiceLanguage, string> = {
  de: 'vosk-model-small-de-0.15',
  en: 'vosk-model-small-en-us-0.15',
};

/** Grammar for the recognizer: all phrases plus a catch-all for anything else. */
export function grammar(language: VoiceLanguage): string[] {
  return [...Object.values(PHRASES[language]).flat(), '[unk]'];
}

/**
 * The command in a recognized text. Only an exact phrase counts, so that noise
 * or half-heard words do not trigger anything.
 */
export function parseCommand(text: string, language: VoiceLanguage): VoiceCommand | null {
  const said = text.replace(/\[unk\]/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!said) return null;
  for (const [command, phrases] of Object.entries(PHRASES[language])) {
    if (phrases.includes(said)) return command as VoiceCommand;
  }
  return null;
}
