import type { TableSelectColor } from "@edgeever/shared";

export type SelectOptionThemeTokens = {
  lightBg: string;
  lightText: string;
  lightBorder: string;
  lightDot: string;
  darkBg: string;
  darkText: string;
  darkBorder: string;
  darkDot: string;
  badgeClassName: string;
  dotClassName: string;
};

export const SELECT_OPTION_THEME: Record<TableSelectColor, SelectOptionThemeTokens> = {
  blue: {
    lightBg: "#eff6ff",
    lightText: "#2c3645",
    lightBorder: "#dbeafe",
    lightDot: "#3b82f6",
    darkBg: "#1e2b3d",
    darkText: "#dbe7f6",
    darkBorder: "#2d415c",
    darkDot: "#60a5fa",
    badgeClassName:
      "bg-[#eff6ff] text-[#2c3645] ring-1 ring-inset ring-[#dbeafe] dark:bg-[#1e2b3d] dark:text-[#dbe7f6] dark:ring-[#2d415c]",
    dotClassName: "bg-[#3b82f6] dark:bg-[#60a5fa]",
  },
  rose: {
    lightBg: "#fef2f2",
    lightText: "#3f2c2e",
    lightBorder: "#fad8d8",
    lightDot: "#df535c",
    darkBg: "#3a2225",
    darkText: "#f6d8db",
    darkBorder: "#573338",
    darkDot: "#eb757e",
    badgeClassName:
      "bg-[#fef2f2] text-[#3f2c2e] ring-1 ring-inset ring-[#fad8d8] dark:bg-[#3a2225] dark:text-[#f6d8db] dark:ring-[#573338]",
    dotClassName: "bg-[#df535c] dark:bg-[#eb757e]",
  },
  purple: {
    lightBg: "#f6f3fe",
    lightText: "#342e42",
    lightBorder: "#e5ddfb",
    lightDot: "#8462d6",
    darkBg: "#2d253d",
    darkText: "#e5ddf8",
    darkBorder: "#44385c",
    darkDot: "#a486e8",
    badgeClassName:
      "bg-[#f6f3fe] text-[#342e42] ring-1 ring-inset ring-[#e5ddfb] dark:bg-[#2d253d] dark:text-[#e5ddf8] dark:ring-[#44385c]",
    dotClassName: "bg-[#8462d6] dark:bg-[#a486e8]",
  },
  amber: {
    lightBg: "#fef9ec",
    lightText: "#3d3426",
    lightBorder: "#f5e5be",
    lightDot: "#d99b1e",
    darkBg: "#352b19",
    darkText: "#f2e5c9",
    darkBorder: "#4f3f24",
    darkDot: "#e8b44c",
    badgeClassName:
      "bg-[#fef9ec] text-[#3d3426] ring-1 ring-inset ring-[#f5e5be] dark:bg-[#352b19] dark:text-[#f2e5c9] dark:ring-[#4f3f24]",
    dotClassName: "bg-[#d99b1e] dark:bg-[#e8b44c]",
  },
  orange: {
    lightBg: "#fff4ed",
    lightText: "#3f3128",
    lightBorder: "#f8dcc8",
    lightDot: "#e07234",
    darkBg: "#38261b",
    darkText: "#f5dfd0",
    darkBorder: "#543928",
    darkDot: "#eb8d56",
    badgeClassName:
      "bg-[#fff4ed] text-[#3f3128] ring-1 ring-inset ring-[#f8dcc8] dark:bg-[#38261b] dark:text-[#f5dfd0] dark:ring-[#543928]",
    dotClassName: "bg-[#e07234] dark:bg-[#eb8d56]",
  },
  green: {
    lightBg: "#eff8f4",
    lightText: "#24352f",
    lightBorder: "#d3ece1",
    lightDot: "#16a06e",
    darkBg: "#183129",
    darkText: "#d5eee3",
    darkBorder: "#264d40",
    darkDot: "#34c38f",
    badgeClassName:
      "bg-[#eff8f4] text-[#24352f] ring-1 ring-inset ring-[#d3ece1] dark:bg-[#183129] dark:text-[#d5eee3] dark:ring-[#264d40]",
    dotClassName: "bg-[#16a06e] dark:bg-[#34c38f]",
  },
  teal: {
    lightBg: "#eef9f9",
    lightText: "#253638",
    lightBorder: "#cfeceb",
    lightDot: "#1f969e",
    darkBg: "#193033",
    darkText: "#d3eef0",
    darkBorder: "#274a4e",
    darkDot: "#42b8c0",
    badgeClassName:
      "bg-[#eef9f9] text-[#253638] ring-1 ring-inset ring-[#cfeceb] dark:bg-[#193033] dark:text-[#d3eef0] dark:ring-[#274a4e]",
    dotClassName: "bg-[#1f969e] dark:bg-[#42b8c0]",
  },
  pink: {
    lightBg: "#fdf2f7",
    lightText: "#3e2c36",
    lightBorder: "#f7d8e7",
    lightDot: "#d15693",
    darkBg: "#382230",
    darkText: "#f5d8e8",
    darkBorder: "#543348",
    darkDot: "#e37db0",
    badgeClassName:
      "bg-[#fdf2f7] text-[#3e2c36] ring-1 ring-inset ring-[#f7d8e7] dark:bg-[#382230] dark:text-[#f5d8e8] dark:ring-[#543348]",
    dotClassName: "bg-[#d15693] dark:bg-[#e37db0]",
  },
  gray: {
    lightBg: "#f1f3f5",
    lightText: "#49505a",
    lightBorder: "#e2e6ea",
    lightDot: "#8c95a0",
    darkBg: "#2c2e32",
    darkText: "#d1d5db",
    darkBorder: "#3d4046",
    darkDot: "#8e95a0",
    badgeClassName:
      "bg-[#f1f3f5] text-[#49505a] ring-1 ring-inset ring-[#e2e6ea] dark:bg-[#2c2e32] dark:text-[#d1d5db] dark:ring-[#3d4046]",
    dotClassName: "bg-[#8c95a0] dark:bg-[#8e95a0]",
  },
};
