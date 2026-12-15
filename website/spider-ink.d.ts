export interface Jelly { angle: number; stretch: number; tip?: number }
export const phaseInk: "white";
export function blobPath(radius: number, jelly?: Jelly, rotation?: number): string;
export function phasePath(radius: number, turns: number): string;
export function phaseName(turns: number): string;
export function fusionPath(a: [number, number], b: [number, number], r: number, s: number, contact?: number): string;
