import { defineConfig } from '@playwright/test';
import acceptance from '../../playwright.config';

// Separate, opt-in measurements against an already built production payload.
if (!process.env.NEPTUNE_BASE_URL) throw Error('Set NEPTUNE_BASE_URL to the production preview.');
export default defineConfig({ ...acceptance, testDir: '.', testMatch: 'measure.spec.ts' });
