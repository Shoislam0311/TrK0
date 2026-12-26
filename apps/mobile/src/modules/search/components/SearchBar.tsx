// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "~/resources/icons";

import { IconButton } from "~/components/Form/Button/Icon";
import { TextInput, useInputRef } from "~/components/Form/Input";

export function SearchBar(props: {
  searchPlaceholder: string;
  setQuery: (query: string) => void;
  /** Controlled value so navigating with an initial query fills the field. */
  value?: string;
  isEmpty: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const inputRef = useInputRef();

  return (
    <View className="bg-surfaceContainerLowest flex-row items-center gap-2 rounded-full pl-4">
      <Icon name="search" />
      <TextInput
        ref={inputRef}
        autoFocus={props.autoFocus}
        defaultValue={props.value}
        onChangeText={props.setQuery}
        placeholder={props.searchPlaceholder}
        className="shrink grow"
        forSheet
      />
      <IconButton
        icon="close"
        accessibilityLabel={t("form.clear")}
        onPress={() => {
          inputRef.current?.clear();
          props.setQuery("");
        }}
        disabled={props.isEmpty}
        className="mr-1 disabled:invisible"
      />
    </View>
  );
}
