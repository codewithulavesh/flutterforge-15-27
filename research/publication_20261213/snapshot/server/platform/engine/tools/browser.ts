/**
 * Browser inspection tools backed by real headless Chrome (CDP).
 *
 * Use these after `preview_start`: navigate to the preview URL, read the
 * rendered text/semantics tree, interact with the UI, read console/network
 * errors and capture a PNG screenshot artifact.
 */
import { z } from 'zod';
import type { EngineerToolSpec, ToolOutcome, ToolContext, BrowserSnapshot } from '../types.js';
import { truncate } from '../util.js';

/** Normalize only an equivalent root URL; never broaden the project's origin/path grant. */
export function projectBrowserUrl(requested: string, previewUrl: string): string {
  const allowed = new URL(previewUrl);
  const target = new URL(requested);
  const prefix = allowed.pathname.endsWith('/') ? allowed.pathname : allowed.pathname + '/';
  if (target.origin !== allowed.origin || target.username || target.password || /%(?:2f|5c|2e)/i.test(target.pathname) ||
      !(target.pathname === prefix.slice(0, -1) || target.pathname.startsWith(prefix))) {
    throw new Error('Browser inspection is limited to this project’s running preview URL.');
  }
  if (target.pathname === prefix.slice(0, -1)) target.pathname = prefix;
  return target.href;
}

async function projectPage(context: ToolContext): Promise<BrowserSnapshot> {
  const preview = context.preview.status(context.projectId);
  if (!preview?.url || preview.status !== 'running') throw new Error('Build a running project preview before browser inspection.');
  let snapshot = await context.browser.snapshot();
  try { projectBrowserUrl(snapshot.url, preview.url); }
  catch { snapshot = await context.browser.navigate(preview.url); }
  projectBrowserUrl(snapshot.url, preview.url);
  if (!snapshot.text.trim() && snapshot.elements.length === 0) {
    throw new Error('The project preview has no readable rendered content yet. Inspect build/runtime errors; a blank page is not acceptance evidence.');
  }
  return snapshot;
}

export const browserTools: EngineerToolSpec[] = [
  {
    name: 'browser_resize',
    description: 'Resize the real project browser viewport to inspect responsive layouts, e.g. desktop 1440x900 or phone 390x844. This changes viewport size only; it does not emulate a mobile OS or certify touch/accessibility behavior. Capture and inspect the resulting view.',
    schema: z.object({ width: z.number().int().min(320).max(2560), height: z.number().int().min(400).max(2000) }).strict(),
    invoke: async (input, context): Promise<ToolOutcome> => {
      await projectPage(context);
      if (!context.browser.setViewport) throw new Error('Viewport resizing is unavailable in the configured browser.');
      await context.browser.setViewport(input.width, input.height);
      const snapshot = await projectPage(context);
      return { content: `Viewport resized to ${input.width}x${input.height}.\nRendered text:\n${truncate(snapshot.text, 12000)}`,
        data: { width: input.width, height: input.height, url: snapshot.url, elements: snapshot.elements.length } };
    },
  },
  {
    name: 'browser_open',
    description:
      'Open a URL in a real headless Chrome page and return the rendered text, title, interactive elements and any console errors. '
      + 'For Flutter Web, semantics are enabled automatically when the accessibility placeholder is present.',
    schema: z.object({ url: z.string().url() }),
    invoke: async (input, context): Promise<ToolOutcome> => {
      const preview = context.preview.status(context.projectId);
      if (!preview?.url || preview.status !== 'running') throw new Error('Build a running project preview before browser inspection.');
      const destination = projectBrowserUrl(String(input.url), preview.url);
      await context.browser.navigate(destination);
      const snapshot = await projectPage(context);
      const consoleEntries = await context.browser.console();
      const errors = consoleEntries.filter((entry) => entry.type === 'error' || entry.type === 'exception' || entry.type === 'network-error');
      return {
        content: [
          `URL: ${snapshot.url}`,
          `Title: ${snapshot.title}`,
          `Rendered text:\n${truncate(snapshot.text, 12_000) || '(empty)'}`,
          `Interactive elements:\n${snapshot.elements.slice(0, 40).map((entry, index) => `${index + 1}. ${entry.tag}${entry.role ? `[${entry.role}]` : ''} ${JSON.stringify(entry.text)} selector=${entry.selector}`).join('\n') || '(none)'}`,
          errors.length > 0 ? `Console errors:\n${errors.slice(-20).map((entry) => `- [${entry.type}] ${truncate(entry.text, 400)}`).join('\n')}` : 'Console errors: none',
        ].join('\n\n'),
        data: { url: snapshot.url, title: snapshot.title, elements: snapshot.elements.length, errors: errors.length },
      };
    },
  },
  {
    name: 'browser_snapshot',
    description: 'Read the current page: rendered text, semantics, interactive elements and console errors.',
    schema: z.object({}),
    invoke: async (_input, context): Promise<ToolOutcome> => {
      const snapshot = await projectPage(context);
      const consoleEntries = await context.browser.console();
      const errors = consoleEntries.filter((entry) => entry.type === 'error' || entry.type === 'exception' || entry.type === 'network-error');
      return {
        content: [
          `URL: ${snapshot.url}`,
          `Title: ${snapshot.title}`,
          `Rendered text:\n${truncate(snapshot.text, 12_000) || '(empty)'}`,
          `Interactive elements:\n${snapshot.elements.slice(0, 40).map((entry, index) => `${index + 1}. ${entry.tag} ${JSON.stringify(entry.text)} selector=${entry.selector}`).join('\n') || '(none)'}`,
          errors.length > 0 ? `Console errors:\n${errors.slice(-20).map((entry) => `- [${entry.type}] ${truncate(entry.text, 400)}`).join('\n')}` : 'Console errors: none',
        ].join('\n\n'),
        data: { url: snapshot.url, elements: snapshot.elements.length, errors: errors.length },
      };
    },
  },
  {
    name: 'browser_click',
    description:
      'Click in the page. Provide a CSS selector, or x/y viewport coordinates (needed for Flutter Web canvas widgets).',
    schema: z.object({
      selector: z.string().optional(),
      x: z.number().min(0).max(10_000).optional(),
      y: z.number().min(0).max(10_000).optional(),
    }),
    invoke: async (input, context): Promise<ToolOutcome> => {
      if (!input?.selector && (typeof input?.x !== 'number' || typeof input?.y !== 'number')) {
        throw new Error('browser_click requires selector or x and y.');
      }
      await projectPage(context);
      const message = await context.browser.click({ selector: input?.selector, x: input?.x, y: input?.y });
      return { content: message, data: { clicked: true } };
    },
  },
  {
    name: 'browser_type',
    description: 'Type text into the focused element, or focus a selector first. Set submit=true to press Enter afterwards.',
    schema: z.object({
      text: z.string().max(2000),
      selector: z.string().optional(),
      submit: z.boolean().optional(),
    }),
    invoke: async (input, context): Promise<ToolOutcome> => {
      await projectPage(context);
      const message = await context.browser.typeText({ text: String(input.text), selector: input.selector, submit: input.submit === true });
      return { content: message, data: { typed: input.text.length } };
    },
  },
  {
    name: 'browser_key',
    description: 'Press a key: Enter, Tab, Escape, Backspace or an arrow key.',
    schema: z.object({ key: z.enum(['Enter', 'Tab', 'Escape', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) }),
    invoke: async (input, context): Promise<ToolOutcome> => {
      await projectPage(context);
      const message = await context.browser.pressKey(input.key);
      return { content: message, data: { key: input.key } };
    },
  },
  {
    name: 'browser_console',
    description: 'Return captured console messages, uncaught exceptions and failed network requests.',
    schema: z.object({}),
    invoke: async (_input, context): Promise<ToolOutcome> => {
      await projectPage(context);
      const entries = await context.browser.console();
      if (entries.length === 0) return { content: 'No console messages captured.', data: { entries: 0 } };
      return {
        content: entries.slice(-100).map((entry) => `[${entry.type}] ${truncate(entry.text, 1000)}`).join('\n'),
        data: { entries: entries.length },
      };
    },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG screenshot of the current page and save it as a project artifact. Returns the artifact path.',
    schema: z.object({ name: z.string().max(100).optional() }),
    invoke: async (input, context): Promise<ToolOutcome> => {
      await projectPage(context);
      const base64 = await context.browser.screenshot(input?.name ?? 'screenshot');
      if (!base64) throw new Error('Chrome returned an empty screenshot.');
      const safe = String(input?.name ?? `screenshot-${Date.now()}`).replace(/[^A-Za-z0-9._-]+/g, '-');
      const file = await context.artifacts.write(`${safe}.png`, Buffer.from(base64, 'base64'), 'image/png');
      return { content: `Screenshot saved: ${file}\nCaptured artifact only; this tool does not return image pixels to the model. Do not claim visual inspection from this path alone.`, data: { path: file } };
    },
  },
];
