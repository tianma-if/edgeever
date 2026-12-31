import Feather from "@expo/vector-icons/Feather";
import type { ComponentProps } from "react";
import { ActivityIndicator as NativeActivityIndicator, type ActivityIndicatorProps } from "react-native";
import Svg, { Path, type SvgProps } from "react-native-svg";
import { resolveMobileThemeColor, useMobileTheme } from "../lib/mobile-theme";

type FeatherName = ComponentProps<typeof Feather>["name"];
type IconProps = Omit<ComponentProps<typeof Feather>, "name">;
type VectorIconProps = Omit<SvgProps, "width" | "height" | "viewBox"> & {
  color?: string;
  size?: number;
};

export const ActivityIndicator = ({ color, ...props }: ActivityIndicatorProps) => {
  const { resolvedTheme } = useMobileTheme();
  return <NativeActivityIndicator {...props} color={resolveMobileThemeColor(color as string | undefined, resolvedTheme)} />;
};

const createIcon = (name: FeatherName) => {
  const Icon = ({ color, ...props }: IconProps) => {
    const { resolvedTheme } = useMobileTheme();
    return <Feather name={name} {...props} color={resolveMobileThemeColor(color as string | undefined, resolvedTheme)} />;
  };
  Icon.displayName = `EdgeEverIcon(${name})`;
  return Icon;
};

export const Archive = createIcon("archive");
export const Activity = createIcon("activity");
export const AlertTriangle = createIcon("alert-triangle");
export const ArrowUpCircle = createIcon("arrow-up-circle");
export const BookOpen = createIcon("book-open");
export const Bold = createIcon("bold");
export const Camera = createIcon("camera");
export const Check = createIcon("check");
export const CheckSquare = createIcon("check-square");
export const ChevronDown = createIcon("chevron-down");
export const ChevronUp = createIcon("chevron-up");
export const ChevronLeft = createIcon("chevron-left");
export const ChevronRight = createIcon("chevron-right");
export const Clipboard = createIcon("clipboard");
export const ChevronsDownUp = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const stroke = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      <Path d="M7 20L12 15L17 20" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 4L12 9L17 4" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
};
export const ChevronsUpDown = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const stroke = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      <Path d="M7 15L12 20L17 15" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 9L12 4L17 9" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
};
export const ListTree = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const stroke = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      <Path d="M21 12H13" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 6H8" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 18H13" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3 6V10C3 11.1 3.9 12 5 12H8" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3 10V16C3 17.1 3.9 18 5 18H8" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
};
export const Code = createIcon("code");
export const Cloud = createIcon("cloud");
export const Copy = createIcon("copy");
export const Database = createIcon("database");
export const Download = createIcon("download");
export const ExternalLink = createIcon("external-link");
export const FileArchive = createIcon("archive");
export const FileSpreadsheet = createIcon("grid");
export const FileText = createIcon("file-text");
export const Folder = createIcon("folder");
export const GitBranch = createIcon("git-branch");
export const Grid = createIcon("grid");
export const GitHub = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const fill = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="1.8 1.8 20.4 20.4" {...props}>
      <Path
        fill={fill}
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.59 2 12.253c0 4.53 2.865 8.372 6.839 9.728.5.094.683-.222.683-.494 0-.244-.009-.89-.014-1.747-2.782.619-3.369-1.375-3.369-1.375-.455-1.183-1.11-1.498-1.11-1.498-.908-.636.069-.623.069-.623 1.004.072 1.532 1.057 1.532 1.057.892 1.568 2.341 1.115 2.91.852.091-.663.349-1.115.635-1.371-2.221-.259-4.555-1.139-4.555-5.068 0-1.12.39-2.035 1.03-2.752-.103-.26-.446-1.302.098-2.714 0 0 .84-.276 2.75 1.051A9.38 9.38 0 0 1 12 6.844c.85.004 1.705.118 2.504.346 1.909-1.327 2.748-1.051 2.748-1.051.546 1.412.203 2.454.1 2.714.64.717 1.028 1.632 1.028 2.752 0 3.939-2.338 4.806-4.566 5.06.359.317.679.944.679 1.903 0 1.374-.012 2.482-.012 2.819 0 .275.18.594.688.493C19.138 20.621 22 16.78 22 12.253 22 6.59 17.523 2 12 2Z"
      />
    </Svg>
  );
};
export const GooglePlay = ({ color, size = 24, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const fill = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...props}>
      <Path
        fill={fill}
        d="M3 20.5V3.5C3 2.91 3.34 2.39 3.84 2.15L13.69 12L3.84 21.85C3.34 21.6 3 21.09 3 20.5M16.81 15.12L6.05 21.34L14.54 12.85L16.81 15.12M20.16 10.81C20.5 11.08 20.75 11.5 20.75 12C20.75 12.5 20.53 12.9 20.18 13.18L17.89 14.5L15.39 12L17.89 9.5L20.16 10.81M6.05 2.66L16.81 8.88L14.54 11.15L6.05 2.66Z"
      />
    </Svg>
  );
};
export const HardDrive = createIcon("hard-drive");
export const Heading2 = createIcon("type");
export const History = createIcon("clock");
export const Home = createIcon("home");
export const Image = createIcon("image");
export const ImagePlus = createIcon("plus-square");
export const Info = createIcon("info");
export const Italic = createIcon("italic");
export const KeyRound = createIcon("key");
export const Layers = createIcon("layers");
export const LayoutTemplate = createIcon("layout");
export const Link = createIcon("link");
export const List = createIcon("list");
export const LockKeyhole = createIcon("lock");
export const LogOut = createIcon("log-out");
export const Mic = createIcon("mic");
export const Moon = createIcon("moon");
export const Merge = createIcon("git-merge");
export const MessageSquare = createIcon("message-square");
export const MonitorSmartphone = createIcon("smartphone");
export const Minus = createIcon("minus");
export const MoreHorizontal = createIcon("more-horizontal");
export const MoreVertical = createIcon("more-vertical");
export const Music = createIcon("music");
export const Pause = createIcon("pause");
export const PenTool = createIcon("pen-tool");
export const Pencil = createIcon("edit-2");
export const PieChart = createIcon("pie-chart");
export const Pin = createIcon("bookmark");
export const Play = createIcon("play");
export const PlayCircle = createIcon("play-circle");
export const Plus = createIcon("plus");
export const Quote = createIcon("message-square");
export const RefreshCw = createIcon("refresh-cw");
export const RotateCcw = createIcon("rotate-ccw");
export const Search = createIcon("search");
export const Server = createIcon("server");
export const Sliders = createIcon("sliders");
export const Share2 = createIcon("share-2");
export const ShieldCheck = createIcon("shield");
export const SlidersHorizontal = createIcon("sliders");
export const Sparkles = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const stroke = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      <Path
        d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
        stroke={stroke}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M20 3v4M22 5h-4M4 17v2M5 18H3" stroke={stroke} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
};
export const Star = createIcon("star");
export const Square = createIcon("square");
export const Sun = createIcon("sun");
export const Table2 = createIcon("grid");
export const Tag = createIcon("tag");
export const TagPlus = ({ color, size = 24, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const fill = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...props}>
      <Path
        fill={fill}
        d="M21.41 11.58L12.41 2.58C12.05 2.22 11.55 2 11 2H4C2.9 2 2 2.9 2 4V11C2 11.55 2.22 12.05 2.59 12.42L11.59 21.42C11.95 21.78 12.45 22 13 22C13.55 22 14.05 21.78 14.41 21.41L21.41 14.41C21.78 14.05 22 13.55 22 13C22 12.45 21.77 11.94 21.41 11.58M13 20L4 11V4H11L20 13M6.5 5C7.33 5 8 5.67 8 6.5S7.33 8 6.5 8 5 7.33 5 6.5 5.67 5 6.5 5M14 14H12V16H10V14H8V12H10V10H12V12H14V14Z"
      />
    </Svg>
  );
};
export const Trash2 = createIcon("trash-2");
export const Upload = createIcon("upload");
export const UserRound = createIcon("user");
export const Users = createIcon("users");
export const Video = createIcon("video");
export const Workflow = ({ color, size = 20, ...props }: VectorIconProps) => {
  const { resolvedTheme } = useMobileTheme();
  const stroke = resolveMobileThemeColor(color ?? "#2a3037", resolvedTheme) ?? "#2a3037";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      <Path d="M3 5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5Z" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 11v4a2 2 0 0 0 2 2h4" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M13 15a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4Z" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
};
export const X = createIcon("x");
export const ZoomIn = createIcon("zoom-in");
export const ZoomOut = createIcon("zoom-out");
