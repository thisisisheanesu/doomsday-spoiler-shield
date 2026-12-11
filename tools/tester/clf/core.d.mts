// Types for core.mjs (used by the tester's smart filter worker).
export type Span = [number, number];
export type Tokeniser = { kind: "pieces"; vocab: { pieces_hex: string[]; first_piece_id?: number } } | { kind: "wordpiece"; vocab: string[] };
export function makeMasker(keywords: string[]): (text: string) => Span[];
export function studentText(text: string, spans: Span[]): string;
export function makeEncoder(tok: Tokeniser): (text: string, spans: Span[]) => number[];
export function feeds(ort: unknown, ids: number[]): Record<string, unknown>;
