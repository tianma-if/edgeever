import Feather from "@expo/vector-icons/Feather";
import { StyleSheet, View } from "react-native";
import { useMobileTheme } from "../lib/mobile-theme";
import {
  resolveMobileNotebookPresentation,
  type MobileNotebookAppearanceInput,
} from "../lib/mobile-notebook-appearance";

export const NotebookAppearanceBadge = ({
  notebook,
  size = 16,
}: {
  notebook: Partial<MobileNotebookAppearanceInput> | null | undefined;
  size?: number;
}) => {
  const { resolvedTheme } = useMobileTheme();
  const presentation = resolveMobileNotebookPresentation(notebook, {
    dark: resolvedTheme === "dark",
  });

  if (presentation.iconContainerColor) {
    return (
      <View
        style={[
          badgeStyles.invertedContainer,
          { backgroundColor: presentation.iconContainerColor },
        ]}
      >
        <Feather
          color={presentation.iconColor}
          name={presentation.iconName}
          size={Math.max(12, size - 2)}
        />
      </View>
    );
  }

  return (
    <Feather
      color={presentation.iconColor}
      name={presentation.iconName}
      size={size}
    />
  );
};

const badgeStyles = StyleSheet.create({
  invertedContainer: {
    alignItems: "center",
    borderRadius: 6,
    height: 22,
    justifyContent: "center",
    width: 22,
  },
});
