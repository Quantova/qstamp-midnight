import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type AnchorRecord = { kind: bigint;
                             size: bigint;
                             root: Uint8Array;
                             seq: bigint
                           };

export type Witnesses<PS> = {
}

export type ImpureCircuits<PS> = {
  anchor(context: __compactRuntime.CircuitContext<PS>,
         kind_0: bigint,
         size_0: bigint,
         root_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
}

export type ProvableCircuits<PS> = {
  anchor(context: __compactRuntime.CircuitContext<PS>,
         kind_0: bigint,
         size_0: bigint,
         root_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
}

export type PureCircuits = {
}

export type Circuits<PS> = {
  anchor(context: __compactRuntime.CircuitContext<PS>,
         kind_0: bigint,
         size_0: bigint,
         root_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
}

export type Ledger = {
  anchors: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): AnchorRecord;
    [Symbol.iterator](): Iterator<[Uint8Array, AnchorRecord]>
  };
  readonly anchorCount: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
