export const Colors = {
  BlueLight2: "blueLight2",
  BlueLight1: "blueLight1",
  BlueBright: "blueBright",
  Blue: "blue",
  BlueDark1: "blueDark1",
  CyanLight2: "cyanLight2",
  CyanLight1: "cyanLight1",
  CyanBright: "cyanBright",
  Cyan: "cyan",
  CyanDark1: "cyanDark1",
  GrayLight2: "grayLight2",
  GrayLight1: "grayLight1",
  GrayBright: "grayBright",
  Gray: "gray",
  GrayDark1: "grayDark1",
  GreenLight2: "greenLight2",
  GreenLight1: "greenLight1",
  GreenBright: "greenBright",
  Green: "green",
  GreenDark1: "greenDark1",
  OrangeLight2: "orangeLight2",
  OrangeLight1: "orangeLight1",
  OrangeBright: "orangeBright",
  Orange: "orange",
  OrangeDark1: "orangeDark1",
  PinkLight2: "pinkLight2",
  PinkLight1: "pinkLight1",
  PinkBright: "pinkBright",
  Pink: "pink",
  PinkDark1: "pinkDark1",
  PurpleLight2: "purpleLight2",
  PurpleLight1: "purpleLight1",
  PurpleBright: "purpleBright",
  Purple: "purple",
  PurpleDark1: "purpleDark1",
  RedLight2: "redLight2",
  RedLight1: "redLight1",
  RedBright: "redBright",
  Red: "red",
  RedDark1: "redDark1",
  TealLight2: "tealLight2",
  TealLight1: "tealLight1",
  TealBright: "tealBright",
  Teal: "teal",
  TealDark1: "tealDark1",
  YellowLight2: "yellowLight2",
  YellowLight1: "yellowLight1",
  YellowBright: "yellowBright",
  Yellow: "yellow",
  YellowDark1: "yellowDark1",
} as const;

export type Colors = (typeof Colors)[keyof typeof Colors];

export interface IButtonFieldCellValue {
  count?: number;
}

export interface IButtonFieldOptions {
  label?: string;
  color?: Colors;
  maxCount?: number;
}

const parseHexColor = (input: string): [number, number, number] | null => {
  const hex = input.trim().replace(/^#/, "");
  if (hex.length === 3) {
    return [
      Number.parseInt(hex[0]! + hex[0]!, 16),
      Number.parseInt(hex[1]! + hex[1]!, 16),
      Number.parseInt(hex[2]! + hex[2]!, 16),
    ];
  }
  if (hex.length >= 6) {
    return [
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
};

const toHex = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");

export const contractColorForTheme = (color: string, theme: string | undefined): string => {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  const factor = theme === "light" ? 0.5 : 1.5;
  const adjust = (channel: number) =>
    theme === "light" ? channel * factor : channel + (255 - channel) * (factor - 1);
  return `#${toHex(adjust(rgb[0]))}${toHex(adjust(rgb[1]))}${toHex(adjust(rgb[2]))}`;
};

const RANDOM_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const getRandomString = (len: number): string => {
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += RANDOM_ALPHABET[Math.floor(Math.random() * RANDOM_ALPHABET.length)];
  }
  return out;
};
