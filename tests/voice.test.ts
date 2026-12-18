import { describe, expect, it } from 'vitest';
import { grammar, parseCommand, PHRASES } from '../src/lib/voice/commands';

describe('Voice commands', () => {
  it('maps German and English phrases to commands', () => {
    expect(['pause', 'weiter', 'überspringen', 'segment überspringen', 'härter', 'sanfter', 'leichter'].map((t) => parseCommand(t, 'de'))).toEqual([
      'pause',
      'resume',
      'skip',
      'skip',
      'harder',
      'easier',
      'easier',
    ]);
    expect(['pause', 'resume', 'continue', 'skip', 'next segment', 'harder', 'easier', 'lighter'].map((t) => parseCommand(t, 'en'))).toEqual([
      'pause',
      'resume',
      'resume',
      'skip',
      'skip',
      'harder',
      'easier',
      'easier',
    ]);
  });
  it('ignores noise, other languages and partial phrases', () => {
    expect(parseCommand('[unk]', 'de')).toBeNull();
    expect(parseCommand('', 'de')).toBeNull();
    expect(parseCommand('harder', 'de')).toBeNull();
    expect(parseCommand('weiter', 'en')).toBeNull();
    expect(parseCommand('segment', 'de')).toBeNull();
    expect(parseCommand('pause weiter', 'de')).toBeNull();
  });
  it('tolerates unknown sounds around a command', () => {
    expect(parseCommand('[unk] pause [unk]', 'de')).toBe('pause');
    expect(parseCommand('  Härter ', 'de')).toBe('harder');
  });
  it('builds a grammar of all phrases plus a catch-all', () => {
    for (const language of ['de', 'en'] as const) {
      const words = grammar(language);
      expect(words.at(-1)).toBe('[unk]');
      expect(words).toHaveLength(Object.values(PHRASES[language]).flat().length + 1);
    }
  });
});
