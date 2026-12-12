// The render model is plain JSON from ../../../js/render-model.js; the phone reads it loosely and ignores what it does not know.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type M = Record<string, any>;
export type Action = { act: string; args: Record<string, unknown> };
/** What an action handler gives back to a component (a message to show, or nothing). */
export type ActionResult = { ok: boolean; message?: string; unsupported?: boolean };
/** run(action, payload) is supplied by the screen; components only call it. */
export type RunAction = (action: Action, payload?: { values?: Record<string, string>; text?: string }) => ActionResult;
/** What perform() (js/render-actions.js) gives back: the new view, and a message to show. */
export type PerformResult = { ok: boolean; message?: string; unsupported?: boolean; rowId?: number | null; sheet?: import('./EditSheet').Sheet; undo?: { label: string; captured: unknown[] }; needsConfirm?: boolean; summary?: string[]; view?: { stack: string[]; filters: Record<string, string | null> } };
