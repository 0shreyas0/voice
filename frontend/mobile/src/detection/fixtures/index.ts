import type { AudioFixture } from '../fixtureSource';
import calmCall from './calm_call.json';
import agitatedThenSilence from './agitated_then_silence.json';
import codewordSpoken from './codeword_spoken.json';
import cancelDuringCountdown from './cancel_during_countdown.json';

export const FIXTURES: { label: string; fixture: AudioFixture }[] = [
  { label: 'Calm call', fixture: calmCall },
  { label: 'Agitated, then silence', fixture: agitatedThenSilence },
  { label: 'Code word spoken', fixture: codewordSpoken },
  { label: 'Cancel word during countdown', fixture: cancelDuringCountdown },
];
