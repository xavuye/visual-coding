// ============================================================================
// LANGUAGE REGISTRY — dynamically register language emitters
// ============================================================================

import { LanguageEmitter } from "./emitter.js";

const registry = new Map<string, LanguageEmitter>();

/** Register a language emitter (call this from each /languages/xxx module) */
export function registerLanguage(emitter: LanguageEmitter): void {
  registry.set(emitter.languageId, emitter);
}

/** Get a registered emitter by language id */
export function getLanguage(languageId: string): LanguageEmitter | undefined {
  return registry.get(languageId);
}

/** List all registered language ids */
export function getRegisteredLanguages(): string[] {
  return [...registry.keys()];
}

/** Check if a language is registered */
export function hasLanguage(languageId: string): boolean {
  return registry.has(languageId);
}
