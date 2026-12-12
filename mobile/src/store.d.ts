export type Interface = { id: string; spec: any; bindings: Record<string, any>; chat: unknown[]; source: string | null; origin: string | null };
export function loadInterfaces(): Interface[];
export function getInterface(id: string): Interface | null;
export function installInterface(spec: unknown, bindings: unknown, chat?: unknown[], source?: string | null): string;
export function openStore(conn: unknown): { fresh: boolean; interfaces: number; firstRun: boolean };
export function firstRunDone(): boolean;
export function finishFirstRun(goal: 'fitness' | 'money' | 'other', data?: string): string | null;
export function getMeta(key: string): string | null;
export function setMeta(key: string, value: string): Promise<boolean>;
