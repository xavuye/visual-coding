// ============================================================================
// TYPE SYSTEM — defines all data types that flow through the graph
// ============================================================================

/** Primitive types that pins can carry */
export enum PrimitiveType {
  Void = "void",
  Bool = "bool",
  Int = "int",
  Float = "float",
  Double = "double",
  Char = "char",
  String = "string",
}

/** How a value is passed — by value, reference, or pointer */
export enum PassMode {
  Value = "value",
  Reference = "reference",
  Pointer = "pointer",
}

/** A fully described data type */
export interface DataType {
  primitive: PrimitiveType;
  passMode: PassMode;
  isConst: boolean;
  isArray: boolean;
  arraySize?: number;       // fixed size, undefined = dynamic
  templateArgs?: DataType[]; // for generics like vector<int>
  customTypeName?: string;   // for user-defined types (classes, structs)
}

/** Execution flow pin — controls order, not data */
export interface ExecPin {
  kind: "exec";
}

/** Data pin — carries a typed value */
export interface DataPin {
  kind: "data";
  dataType: DataType;
}

export type PinType = ExecPin | DataPin;

// ── Convenience constructors ──────────────────────────────────────────

export function makeDataType(
  primitive: PrimitiveType,
  opts: Partial<Omit<DataType, "primitive">> = {}
): DataType {
  return {
    primitive,
    passMode: opts.passMode ?? PassMode.Value,
    isConst: opts.isConst ?? false,
    isArray: opts.isArray ?? false,
    arraySize: opts.arraySize,
    templateArgs: opts.templateArgs,
    customTypeName: opts.customTypeName,
  };
}

export function execPin(): ExecPin {
  return { kind: "exec" };
}

export function dataPin(
  primitive: PrimitiveType,
  opts: Partial<Omit<DataType, "primitive">> = {}
): DataPin {
  return { kind: "data", dataType: makeDataType(primitive, opts) };
}

// ── Type compatibility check ──────────────────────────────────────────

/** Can sourceType be wired into targetType? */
export function typesCompatible(source: DataType, target: DataType): boolean {
  // Exact match always works
  if (source.primitive === target.primitive
    && source.passMode === target.passMode
    && source.isConst === target.isConst
    && source.isArray === target.isArray) {
    return true;
  }

  // Implicit numeric promotions
  const numericOrder: PrimitiveType[] = [
    PrimitiveType.Bool,
    PrimitiveType.Char,
    PrimitiveType.Int,
    PrimitiveType.Float,
    PrimitiveType.Double,
  ];
  const srcIdx = numericOrder.indexOf(source.primitive);
  const tgtIdx = numericOrder.indexOf(target.primitive);
  if (srcIdx !== -1 && tgtIdx !== -1 && srcIdx <= tgtIdx) {
    return true; // widening is safe
  }

  return false;
}

/** Human-readable type string */
export function typeToString(dt: DataType): string {
  let s = "";
  if (dt.isConst) s += "const ";
  s += dt.customTypeName ?? dt.primitive;
  if (dt.templateArgs && dt.templateArgs.length > 0) {
    s += "<" + dt.templateArgs.map(typeToString).join(", ") + ">";
  }
  if (dt.isArray) {
    s += dt.arraySize !== undefined ? `[${dt.arraySize}]` : "[]";
  }
  if (dt.passMode === PassMode.Reference) s += "&";
  if (dt.passMode === PassMode.Pointer) s += "*";
  return s;
}
