/// <reference types="vite/client" />

/** The first-party run-thread plugins, built into studio's bundle (vite.config.ts `runPluginsModule`). */
declare module 'virtual:wicked-run-plugins' {
  const bundles: Record<string, { version: string; html: string; sha256: string }>;
  export default bundles;
}

/** The closed list of names Studio usage may count (vite.config.ts `usageCatalog`). */
declare module 'virtual:wicked-usage-catalog' {
  const catalog: import('./usage/catalog.js').UsageCatalog;
  export default catalog;
}
