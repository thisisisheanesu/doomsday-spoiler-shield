// Types for matcher.js (used by the web app in tools/tester/web). match() is the matcher; the
// offset helpers serve only the smart filter's entity masking.
export function normalise(text: string): string;
export function tokenise(text: string): string[];
export function tokeniseWithOffsets(text: string): [string, number, number][];
export class KeywordIndex {
  constructor(keywords: string[]);
  match(text: string): number[];
  spans(text: string): [number, number][];
}
