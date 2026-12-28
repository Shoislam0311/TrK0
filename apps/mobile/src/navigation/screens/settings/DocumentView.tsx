// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import type { StaticScreenProps } from "@react-navigation/native";

import { Docs } from "~/resources/docs";

import { ListLayout } from "~/navigation/layouts/ListLayout";

import { MarkdownView } from "~/components/MarkdownView";
import { ScreenOptions } from "../../components/ScreenOptions";

type Props = StaticScreenProps<{ id: string }>;

/** In-app viewer for bundled legal/reference documents (no browser redirect). */
export default function LegalDocument({
  route: {
    params: { id },
  },
}: Props) {
  const doc = Docs[id as keyof typeof Docs] ?? Docs.terms;
  return (
    <>
      <ScreenOptions title={doc.title} />
      <ListLayout>
        <MarkdownView>{doc.body}</MarkdownView>
      </ListLayout>
    </>
  );
}
