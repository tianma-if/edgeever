import type { ComponentProps } from "react";
import type Feather from "@expo/vector-icons/Feather";
import {
  isNotebookColor,
  NOTEBOOK_COLORS,
  NOTEBOOK_ICONS,
  readableNotebookColor,
  type Notebook,
} from "@edgeever/shared/mobile-native";

export type MobileFeatherIconName = ComponentProps<typeof Feather>["name"];

const MOBILE_NOTEBOOK_ICON_MAP: Record<string, MobileFeatherIconName> = {
  notebook: "book",
  "book-open": "book-open",
  folder: "folder",
  archive: "archive",
  inbox: "inbox",
  star: "star",
  bookmark: "bookmark",
  lightbulb: "sun",
  briefcase: "briefcase",
  "building-2": "briefcase",
  "clipboard-list": "clipboard",
  calendar: "calendar",
  target: "target",
  "graduation-cap": "award",
  "file-text": "file-text",
  presentation: "airplay",
  network: "share-2",
  server: "server",
  monitor: "monitor",
  wifi: "wifi",
  smartphone: "smartphone",
  code: "code",
  database: "database",
  cpu: "cpu",
  shield: "shield",
  bot: "terminal",
  house: "home",
  heart: "heart",
  users: "users",
  gift: "gift",
  baby: "smile",
  "paw-print": "feather",
  utensils: "coffee",
  wrench: "tool",
  car: "truck",
  activity: "activity",
  wallet: "credit-card",
  landmark: "home",
  "chart-line": "trending-up",
  bitcoin: "dollar-sign",
  receipt: "file-text",
  "piggy-bank": "dollar-sign",
  plane: "navigation",
  map: "map",
  camera: "camera",
  music: "music",
  "gamepad-2": "play",
  bike: "activity",
  dumbbell: "activity",
  newspaper: "file-text",
  globe: "globe",
  coffee: "coffee",
};

export const MOBILE_QUICK_NOTEBOOK_ICONS = NOTEBOOK_ICONS.slice(0, 12).map((item) => item.id);
export const MOBILE_QUICK_NOTEBOOK_COLORS = NOTEBOOK_COLORS;

export const resolveMobileNotebookFeatherIcon = (
  icon: string | null | undefined,
): MobileFeatherIconName => {
  if (!icon) return "book";
  return MOBILE_NOTEBOOK_ICON_MAP[icon] ?? "book";
};

export type MobileNotebookAppearanceInput = Pick<
  Notebook,
  "icon" | "color" | "textColor" | "colorTarget" | "isBold" | "iconInverted" | "rowInverted"
>;

export type MobileNotebookPresentation = {
  iconName: MobileFeatherIconName;
  iconColor: string;
  iconContainerColor: string | null;
  rowBackgroundColor: string | null;
  titleColor: string | null;
  isBold: boolean;
};

export const resolveMobileNotebookPresentation = (
  notebook: Partial<MobileNotebookAppearanceInput> | null | undefined,
  options: { dark: boolean },
): MobileNotebookPresentation => {
  const { dark } = options;
  const defaultIconColor = dark ? "#94a3b8" : "#64748b";
  if (!notebook) {
    return {
      iconName: "book",
      iconColor: defaultIconColor,
      iconContainerColor: null,
      rowBackgroundColor: null,
      titleColor: null,
      isBold: false,
    };
  }

  const hasColor = isNotebookColor(notebook.color);
  const color = hasColor ? notebook.color! : null;
  const rowInverted = Boolean(notebook.rowInverted && color);
  const iconInverted = Boolean(notebook.iconInverted && !rowInverted && color);
  const colorTarget = notebook.colorTarget ?? "icon";

  const rowBackgroundColor = rowInverted && color
    ? readableNotebookColor(color, false)
    : null;
  const iconContainerColor = iconInverted && color
    ? readableNotebookColor(color, false)
    : null;

  const iconColor = rowInverted || iconInverted
    ? "#ffffff"
    : color && colorTarget !== "name"
      ? readableNotebookColor(color, dark)
      : defaultIconColor;

  const titleColor = rowInverted
    ? "#ffffff"
    : isNotebookColor(notebook.textColor)
      ? readableNotebookColor(notebook.textColor!, dark)
      : color && (colorTarget === "name" || colorTarget === "both")
        ? readableNotebookColor(color, dark)
        : null;

  return {
    iconName: resolveMobileNotebookFeatherIcon(notebook.icon),
    iconColor,
    iconContainerColor,
    rowBackgroundColor,
    titleColor,
    isBold: Boolean(notebook.isBold),
  };
};
