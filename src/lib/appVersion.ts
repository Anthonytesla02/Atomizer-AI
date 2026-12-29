declare global {
  // Injected at build time via vite.config.ts `define`
  // eslint-disable-next-line no-var
  var __ATOMIZE_APP_VERSION__: string | undefined;
  // eslint-disable-next-line no-var
  var __ATOMIZE_BUILD_ID__: string | undefined;
}

export const APP_VERSION =
  typeof __ATOMIZE_APP_VERSION__ === 'string' && __ATOMIZE_APP_VERSION__
    ? __ATOMIZE_APP_VERSION__
    : '1.1.0';

export const APP_BUILD_ID =
  typeof __ATOMIZE_BUILD_ID__ === 'string' && __ATOMIZE_BUILD_ID__
    ? __ATOMIZE_BUILD_ID__
    : 'dev-local';

/**
 * Increment only when native Android Java code, permissions, or Capacitor
 * plugins change in a way that older APK shells cannot run.
 */
export const NATIVE_RUNTIME_VERSION = 1;
