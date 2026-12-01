/// <reference types="vite/client" />

/** package.json `version`, injected by vite.config.ts (an extension's requiredStudioVersion is checked against it). */
declare const __STUDIO_VERSION__: string;

/** The commit the Studio was built from (or PRISMATIX_BUILD_ID), injected by vite.config.ts; About shows it. */
declare const __STUDIO_BUILD__: string;
