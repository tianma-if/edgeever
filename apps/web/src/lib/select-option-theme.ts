import type { TableSelectColor } from "@edgeever/shared";

export type SelectOptionThemeTokens = {
  lightBg: string;
  lightText: string;
  lightDot: string;
  darkBg: string;
  darkText: string;
  darkDot: string;
  badgeClassName: string;
  dotClassName: string;
};

export const SELECT_OPTION_THEME: Record<TableSelectColor, SelectOptionThemeTokens> = {
  blue: {
    lightBg: "#e6f0fb",
    lightText: "#1c4f82",
    lightDot: "#3b82c4",
    darkBg: "#28456c",
    darkText: "#dce8f8",
    darkDot: "#689ee0",
    badgeClassName: "bg-[#e6f0fb] text-[#1c4f82] dark:bg-[#28456c] dark:text-[#dce8f8]",
    dotClassName: "bg-[#3b82c4] dark:bg-[#689ee0]",
  },
  rose: {
    lightBg: "#fbeae8",
    lightText: "#8f2d2a",
    lightDot: "#c9544e",
    darkBg: "#6e3630",
    darkText: "#f9e0dd",
    darkDot: "#d9786e",
    badgeClassName: "bg-[#fbeae8] text-[#8f2d2a] dark:bg-[#6e3630] dark:text-[#f9e0dd]",
    dotClassName: "bg-[#c9544e] dark:bg-[#d9786e]",
  },
  purple: {
    lightBg: "#f1eafb",
    lightText: "#563487",
    lightDot: "#835cc0",
    darkBg: "#492f64",
    darkText: "#ece0f8",
    darkDot: "#a87fd4",
    badgeClassName: "bg-[#f1eafb] text-[#563487] dark:bg-[#492f64] dark:text-[#ece0f8]",
    dotClassName: "bg-[#835cc0] dark:bg-[#a87fd4]",
  },
  amber: {
    lightBg: "#f8f1da",
    lightText: "#735008",
    lightDot: "#c49124",
    darkBg: "#695224",
    darkText: "#f7ebd0",
    darkDot: "#d9b04c",
    badgeClassName: "bg-[#f8f1da] text-[#735008] dark:bg-[#695224] dark:text-[#f7ebd0]",
    dotClassName: "bg-[#c49124] dark:bg-[#d9b04c]",
  },
  orange: {
    lightBg: "#faece0",
    lightText: "#854114",
    lightDot: "#cc6f2c",
    darkBg: "#6e4226",
    darkText: "#f9e4d4",
    darkDot: "#d9884c",
    badgeClassName: "bg-[#faece0] text-[#854114] dark:bg-[#6e4226] dark:text-[#f9e4d4]",
    dotClassName: "bg-[#cc6f2c] dark:bg-[#d9884c]",
  },
  green: {
    lightBg: "#e6f5ee",
    lightText: "#155d42",
    lightDot: "#16a06e",
    darkBg: "#244c3c",
    darkText: "#daf3e7",
    darkDot: "#48b88c",
    badgeClassName: "bg-[#e6f5ee] text-[#155d42] dark:bg-[#244c3c] dark:text-[#daf3e7]",
    dotClassName: "bg-[#16a06e] dark:bg-[#48b88c]",
  },
  teal: {
    lightBg: "#e3f3f4",
    lightText: "#165961",
    lightDot: "#268d98",
    darkBg: "#224a52",
    darkText: "#d8f1f5",
    darkDot: "#4db3c4",
    badgeClassName: "bg-[#e3f3f4] text-[#165961] dark:bg-[#224a52] dark:text-[#d8f1f5]",
    dotClassName: "bg-[#268d98] dark:bg-[#4db3c4]",
  },
  pink: {
    lightBg: "#f9eaf2",
    lightText: "#822d5a",
    lightDot: "#bf568b",
    darkBg: "#63304d",
    darkText: "#f8dfed",
    darkDot: "#d478aa",
    badgeClassName: "bg-[#f9eaf2] text-[#822d5a] dark:bg-[#63304d] dark:text-[#f8dfed]",
    dotClassName: "bg-[#bf568b] dark:bg-[#d478aa]",
  },
  gray: {
    lightBg: "#eceef1",
    lightText: "#3b4149",
    lightDot: "#737b86",
    darkBg: "#3a3d42",
    darkText: "#e4e6ea",
    darkDot: "#969ca6",
    badgeClassName: "bg-[#eceef1] text-[#3b4149] dark:bg-[#3a3d42] dark:text-[#e4e6ea]",
    dotClassName: "bg-[#737b86] dark:bg-[#969ca6]",
  },
};
