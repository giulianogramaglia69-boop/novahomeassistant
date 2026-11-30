// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { formatCountdown, parseSleepTimer } from '@/lib/sleepTimer';
import { describeVoiceCommand, parseVoiceCommand } from '@/lib/voiceCommands';

describe('parseSleepTimer', () => {
  it.each<[string, number]>([
    ['spegni la tv tra 30 minuti', 30],
    ['timer tv 15 minuti', 15],
    ['spegni tra un\'ora', 60],
    ['tra un\'ora', 60],
    ['tra 5 minuti', 5],
    ['tra 2 ore', 120],
    ['tra mezz\'ora spegni la tv', 30],
    ['spegni la tv tra 180 minuti', 180],
    ['spegni la tv tra 3 ore', 180],
    ['tra trenta minuti spegni la tv', 30],
  ])('%s → %d minuti', (text, minutes) => {
    expect(parseSleepTimer(text)).toEqual({ minutes });
  });

  it.each<[string, string]>([
    ['tra 3 minuti', 'sotto il minimo di 5'],
    ['tra 200 minuti', 'sopra il massimo di 180'],
    ['tra 4 ore', 'sopra il massimo di 180'],
    ['spegni la tv', 'senza durata'],
    ['accendi la tv tra 30 minuti', 'accensione ritardata, non sleep'],
    ['che ore sono', 'non un timer'],
    ['', 'stringa vuota'],
  ])('null per %s (%s)', (text) => {
    expect(parseSleepTimer(text)).toBeNull();
  });
});

describe('formatCountdown', () => {
  it.each<[number, string]>([
    [1799, '29:59'],
    [60, '01:00'],
    [5, '00:05'],
    [0, '00:00'],
    [3600, '60:00'],
    [-10, '00:00'],
  ])('%d s → %s', (seconds, expected) => {
    expect(formatCountdown(seconds)).toBe(expected);
  });
});

describe('parseVoiceCommand — sleep timer (integrazione voce)', () => {
  it('spegni la tv tra 30 minuti', () => {
    expect(parseVoiceCommand('spegni la tv tra 30 minuti')).toEqual({
      kind: 'sleep_timer',
      target: 'tv',
      minutes: 30,
    });
  });

  it('ehi nova timer tv 15 minuti', () => {
    expect(parseVoiceCommand('ehi nova timer tv 15 minuti')).toEqual({
      kind: 'sleep_timer',
      target: 'tv',
      minutes: 15,
    });
  });

  it('spegni tra un’ora', () => {
    expect(parseVoiceCommand('spegni tra un’ora')).toEqual({
      kind: 'sleep_timer',
      target: 'tv',
      minutes: 60,
    });
  });

  it('spegni la tv senza durata resta uno spegnimento immediato', () => {
    expect(parseVoiceCommand('spegni la tv')).toEqual({ kind: 'power', target: 'tv', want: 'off' });
  });

  it('durata nuda senza contesto tv non è uno sleep (resta al timer generico/AI)', () => {
    expect(parseVoiceCommand('tra 5 minuti')).toBeNull();
    expect(parseVoiceCommand('metti un timer di 5 minuti')).toBeNull();
  });

  it('describe: "Spegni la TV tra X minuti"', () => {
    expect(
      describeVoiceCommand({ kind: 'sleep_timer', target: 'tv', minutes: 30 }),
    ).toBe('Spegni la TV tra 30 minuti');
    expect(
      describeVoiceCommand(parseVoiceCommand('spegni la tv tra 30 minuti')!),
    ).toBe('Spegni la TV tra 30 minuti');
  });
});
