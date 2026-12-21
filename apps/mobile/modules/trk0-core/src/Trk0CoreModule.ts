import { NativeModule, requireNativeModule } from "expo";

declare class Trk0CoreModule extends NativeModule {
  /** Bridge smoke-test: returns the Rust engine's echo response. */
  echo(input: string): string;
  /** Returns the Rust engine crate version. */
  engineVersion(): string;
}

const nativeModule = requireNativeModule<Trk0CoreModule>("Trk0Core");

/** Calls into the shared Rust engine to verify the bridge is alive. */
export function echo(input: string): string {
  return nativeModule.echo(input);
}

/** Returns the version string reported by `trk0-core`. */
export function engineVersion(): string {
  return nativeModule.engineVersion();
}
