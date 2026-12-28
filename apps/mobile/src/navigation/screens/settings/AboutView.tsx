// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useNavigation } from "@react-navigation/native";
import { View } from "react-native";

import { Icon } from "~/resources/icons";
import { ListLayout } from "~/navigation/layouts/ListLayout";

import { APP_VERSION } from "~/constants/Config";
import { SegmentedList } from "~/components/List/Segmented";
import { AccentText } from "~/components/Typography/AccentText";
import { Em, StyledText } from "~/components/Typography/StyledText";
import { ScreenOptions } from "../../components/ScreenOptions";

const PROJECTS = [
  {
    name: "MissingCore / Music",
    detail: "UI foundation, player and library architecture (AGPL-3.0-only).",
  },
  {
    name: "Echo Music",
    detail:
      "Reference for YouTube Music authentication, playback, lyrics and cipher flows (GPL-3.0).",
  },
  {
    name: "Rust + UniFFI",
    detail:
      "Shared engine for metadata, playback, downloads, lyrics and caching with Kotlin/Swift bindings.",
  },
  {
    name: "React Native + Expo",
    detail: "Cross-platform application framework and native modules.",
  },
  {
    name: "YouTube Music InnerTube",
    detail:
      "Search, Home feed, timed lyrics, radio recommendations and signed-in playback.",
  },
  {
    name: "JioSaavn",
    detail: "Direct public audio catalog up to 320 kbps.",
  },
  {
    name: "Audius",
    detail: "Public independent music catalog.",
  },
  {
    name: "SoundCloud",
    detail: "Public catalog streams (MP3 and HLS AAC).",
  },
  {
    name: "lrc.red · LRCLIB · Better Lyrics",
    detail:
      "Community lyric providers (synchronized, word-synced and plain lyrics).",
  },
  {
    name: "ListenBrainz · Last.fm",
    detail: "Optional scrobbling integrations.",
  },
  {
    name: "song.link (Odesli) · Wikipedia",
    detail: "Share links and metadata lookup.",
  },
];

/** Projects, technologies and licenses used by TrK0. */
export default function About() {
  const navigation = useNavigation();

  return (
    <>
      <ScreenOptions title="About TrK0" />
      <ListLayout>
        <View className="items-center gap-2 py-2">
          <View className="bg-primary h-16 w-16 items-center justify-center rounded-full">
            <Icon name="glyph-music" size={32} color="onPrimary" />
          </View>
          <AccentText className="text-xl" originalText>
            TrK0
          </AccentText>
          <StyledText dim className="text-xs">
            {APP_VERSION} · AGPL-3.0-only
          </StyledText>
        </View>

        <Em>Projects and technologies used</Em>
        <SegmentedList>
          {PROJECTS.map((project) => (
            <SegmentedList.Item
              key={project.name}
              labelText={project.name}
              supportingText={project.detail}
            />
          ))}
        </SegmentedList>

        <Em>Licenses and notices</Em>
        <SegmentedList>
          <SegmentedList.Item
            labelText="Open-source packages"
            supportingText="License texts for bundled JavaScript and native dependencies."
            onPress={() => navigation.navigate("ThirdParty")}
          />
          <SegmentedList.Item
            labelText="License"
            supportingText="GNU Affero General Public License v3.0 only."
            onPress={() =>
              navigation.navigate("Document", { id: "license" })
            }
          />
          <SegmentedList.Item
            labelText="Attributions & Notices"
            supportingText="Upstream credits, reference projects and third-party notices."
            onPress={() =>
              navigation.navigate("Document", { id: "attributions" })
            }
          />
        </SegmentedList>
      </ListLayout>
    </>
  );
}
