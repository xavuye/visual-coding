// ============================================================================
// CORE — public API re-exports
// ============================================================================

export {
  PrimitiveType,
  PassMode,
  type DataType,
  type ExecPin,
  type DataPin,
  type PinType,
  makeDataType,
  execPin,
  dataPin,
  typesCompatible,
  typeToString,
} from "./types.js";

export {
  Graph,
  NodeBuilder,
  NodeStatus,
  NodeCategory,
  EdgeKind,
  type Node,
  type Edge,
  type Pin,
  type PinDirection,
  type GraphMetadata,
  generateId,
  resetIdCounter,
} from "./graph.js";

export {
  LanguageEmitter,
  type EmitResult,
  type EmitError,
} from "./emitter.js";

export {
  serializeGraph,
  deserializeGraph,
} from "./serialization.js";

export {
  registerLanguage,
  getLanguage,
  getRegisteredLanguages,
  hasLanguage,
} from "./registry.js";
