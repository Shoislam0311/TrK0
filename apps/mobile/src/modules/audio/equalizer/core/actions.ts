// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import AudioBrowser from "react-native-audio-browser";

import { equalizerStore } from "./store";
import type { EQPreset } from "./constants";

let hasAppliedPersistedEQ = false;

export function _initEQStore() {
  const eqSettings = AudioBrowser.getEqualizerSettings();

  //* Native EQ only exists after an audio session; retry later if unavailable.
  if (!eqSettings || !(eqSettings.bandCount > 0)) return false;

  const { customBands: prevBands } = equalizerStore.getState();
  const customBands =
    prevBands.length === eqSettings.bandCount
      ? prevBands
      : [...eqSettings.bandLevels];

  const defaultPresets = [...((eqSettings.presets ?? []) as EQPreset[])];
  if (defaultPresets.length > 0 && !defaultPresets.includes("Custom")) {
    defaultPresets.push("Custom");
  }

  const minBandLevel = Math.min((eqSettings.lowerBandLevelLimit ?? 0) + 500, 0);
  const maxBandLevel = Math.max((eqSettings.upperBandLevelLimit ?? 0) - 500, 0);

  equalizerStore.setState({
    _hasHydrated: true,
    customBands,
    defaultFrequencies: eqSettings.centerBandFrequencies ?? [],
    defaultPresets,
    minBandLevel,
    maxBandLevel,
    bandOrdinate: Math.max(Math.abs(minBandLevel), maxBandLevel),
  });
  return true;
}

/** Retry EQ initialization and apply persisted settings once available. */
export function syncEQWithAudio() {
  if (!_initEQStore()) return false;
  if (hasAppliedPersistedEQ) return true;

  const { enabled, preset, customBands } = equalizerStore.getState();
  if (preset === "Custom") AudioBrowser.setEqualizerLevels(customBands);
  else AudioBrowser.setEqualizerPreset(preset);
  if (enabled) AudioBrowser.setEqualizerEnabled(true);

  hasAppliedPersistedEQ = true;
  return true;
}

export function toggleEQ() {
  const { enabled, preset } = equalizerStore.getState();
  AudioBrowser.setEqualizerEnabled(!enabled);
  equalizerStore.setState({ enabled: !enabled });
  if (!enabled) setEQPreset(preset);
}

export function setEQPreset(preset: EQPreset) {
  equalizerStore.setState({ preset });
  if (preset !== "Custom") AudioBrowser.setEqualizerPreset(preset);
  else AudioBrowser.setEqualizerLevels(equalizerStore.getState().customBands);
}

export function setEQBandLevel(bandIndex: number, bandLevel: number) {
  const prevBandLevels = equalizerStore.getState().customBands;
  const newBandLevels = prevBandLevels.map((level, index) =>
    index !== bandIndex ? level : bandLevel,
  );

  equalizerStore.setState({ customBands: newBandLevels });
  AudioBrowser.setEqualizerLevels(newBandLevels);
}
