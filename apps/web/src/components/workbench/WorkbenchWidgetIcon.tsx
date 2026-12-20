import type { PluginWorkbenchWidgetIcon } from "@edgeever/plugin-api";
import {
  Activity,
  Bookmark,
  Calendar,
  Clock,
  Compass,
  FileText,
  Inbox,
  LayoutGrid,
  ListTodo,
  Puzzle,
  Rss,
  Sparkles,
  Table2,
} from "lucide-react";

export const WorkbenchWidgetIcon = ({
  icon,
  className = "h-4 w-4",
}: {
  icon?: PluginWorkbenchWidgetIcon;
  className?: string;
}) => {
  switch (icon) {
    case "sparkles":
      return <Sparkles className={className} aria-hidden="true" />;
    case "list-todo":
      return <ListTodo className={className} aria-hidden="true" />;
    case "calendar":
      return <Calendar className={className} aria-hidden="true" />;
    case "clock":
      return <Clock className={className} aria-hidden="true" />;
    case "bookmark":
      return <Bookmark className={className} aria-hidden="true" />;
    case "file-text":
      return <FileText className={className} aria-hidden="true" />;
    case "table":
      return <Table2 className={className} aria-hidden="true" />;
    case "rss":
      return <Rss className={className} aria-hidden="true" />;
    case "compass":
      return <Compass className={className} aria-hidden="true" />;
    case "activity":
      return <Activity className={className} aria-hidden="true" />;
    case "inbox":
      return <Inbox className={className} aria-hidden="true" />;
    case "puzzle":
      return <Puzzle className={className} aria-hidden="true" />;
    case "layout-grid":
    default:
      return <LayoutGrid className={className} aria-hidden="true" />;
  }
};
