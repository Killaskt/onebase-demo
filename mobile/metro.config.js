// Metro config for OneBase mobile.
// The shared core lives in ../js (plain ES modules the web app also uses). Metro watches it, and any shared module's
// import of './db.js' is redirected to src/db.js, which offers the same functions on expo-sqlite. See docs/native-plan.md.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const SHARED = path.resolve(__dirname, '../js');
const DB_ADAPTER = path.resolve(__dirname, 'src/db.js');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders || []), SHARED];
// expo-sqlite on the web (the preview in a browser) loads a .wasm file; Metro must treat it as an asset.
if (!config.resolver.assetExts.includes('wasm')) config.resolver.assetExts.push('wasm');

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const from = path.dirname(context.originModulePath || '');
  if (from === SHARED && moduleName === './db.js') return { type: 'sourceFile', filePath: DB_ADAPTER };
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
