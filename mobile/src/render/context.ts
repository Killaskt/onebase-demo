import { createContext, useContext } from 'react';
import type { RunAction } from './types';

export const ActionContext = createContext<RunAction>(() => ({ ok: false, message: 'Not on the phone yet.', unsupported: true }));
export const useRun = () => useContext(ActionContext);
