// ============================================================================
// C++ LANGUAGE MODULE — register the C++ emitter with the core
// ============================================================================
// To add a new language, copy this folder structure:
//   /languages/yourlang/
//     emitter.ts   — extends LanguageEmitter, implements emitNode()
//     index.ts     — registers the emitter
// ============================================================================

import { registerLanguage } from "../../src/core/index.js";
import { CppEmitter } from "./emitter.js";

const cppEmitter = new CppEmitter();
registerLanguage(cppEmitter);

export { CppEmitter, cppEmitter };
export { cppTypeString } from "./emitter.js";
