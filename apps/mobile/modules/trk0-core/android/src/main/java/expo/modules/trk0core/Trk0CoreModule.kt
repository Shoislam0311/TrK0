package expo.modules.trk0core

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import uniffi.trk0_uniffi.echo as rustEcho
import uniffi.trk0_uniffi.engineVersion as rustEngineVersion

/**
 * Thin Expo module around the UniFFI-generated Kotlin bindings for the TrK0
 * Rust engine. Keep this surface small and typed; real engine APIs arrive in
 * M2+.
 */
class Trk0CoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Trk0Core")

    Function("echo") { input: String ->
      rustEcho(input)
    }

    Function("engineVersion") {
      rustEngineVersion()
    }
  }
}
