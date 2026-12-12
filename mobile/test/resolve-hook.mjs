import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const SHARED = path.resolve(fileURLToPath(import.meta.url), '../../../js');
const ADAPTER = pathToFileURL(path.resolve(fileURLToPath(import.meta.url), '../../src/db.js')).href;
export async function resolve(specifier, context, next) {
  if (specifier === './db.js' && context.parentURL && path.dirname(fileURLToPath(context.parentURL)) === SHARED) {
    return { url: ADAPTER, shortCircuit: true };
  }
  return next(specifier, context);
}
