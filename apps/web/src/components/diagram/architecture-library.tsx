import { useRef, useState, type DragEvent as ReactDragEvent } from "react";
import {
  Activity,
  AppWindow,
  ArrowDownUp,
  Binary,
  Bot,
  Box,
  Boxes,
  Braces,
  BrainCircuit,
  BrickWall,
  Cable,
  ChartNoAxesCombined,
  ChevronDown,
  CircleAlert,
  Cloud,
  CloudCog,
  Code2,
  Compass,
  Container,
  Cpu,
  Database,
  DatabaseZap,
  EthernetPort,
  ExternalLink,
  FileClock,
  FileStack,
  FolderArchive,
  Gauge,
  GitFork,
  Globe2,
  Gpu,
  Grid2x2,
  HardDrive,
  KeyRound,
  ListOrdered,
  LockKeyhole,
  MemoryStick,
  Microchip,
  MonitorSmartphone,
  Network,
  PlugZap,
  Radio,
  Route,
  Router,
  Search,
  Server,
  ServerCog,
  Share2,
  ShieldCheck,
  ShieldEllipsis,
  ShipWheel,
  Smartphone,
  Sparkles,
  SquareFunction,
  WavesHorizontal,
  Waypoints,
  Webhook,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ArchitectureResourceIcon, DiagramNodeShape } from "@edgeever/shared";
import { DiagramToolbarAddTrigger } from "@/components/DiagramToolbar";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ArchitectureLibraryItem } from "./diagram-types";

export const ARCHITECTURE_LIBRARY_DRAG_TYPE = "application/x-edgeever-architecture-resource";

export const ARCHITECTURE_LIBRARY_CATEGORIES: Array<{
  id: string;
  labelKey: string;
  tone: string;
  items: ArchitectureLibraryItem[];
}> = [
  {
    id: "applications",
    labelKey: "diagram.componentCategoryExperience",
    tone: "text-cyan-600",
    items: [
      { shape: "client", icon: MonitorSmartphone, labelKey: "diagram.architectureResources.client" },
      { shape: "frontend", icon: AppWindow, labelKey: "diagram.architectureResources.webApp" },
      { shape: "client", icon: Smartphone, labelKey: "diagram.architectureResources.mobileApp" },
      { shape: "frontend", icon: Globe2, labelKey: "diagram.architectureResources.website" },
      { shape: "client", icon: Code2, labelKey: "diagram.architectureResources.apiClient" },
    ],
  },
  {
    id: "compute",
    labelKey: "diagram.componentCategoryServices",
    tone: "text-emerald-600",
    items: [
      { shape: "service", icon: Server, labelKey: "diagram.architectureResources.service" },
      { shape: "service", icon: Cpu, labelKey: "diagram.architectureResources.cpu" },
      { shape: "service", icon: Gpu, labelKey: "diagram.architectureResources.gpu" },
      { shape: "service", icon: MemoryStick, labelKey: "diagram.architectureResources.memory" },
      { shape: "service", icon: ServerCog, labelKey: "diagram.architectureResources.virtualMachine" },
      { shape: "service", icon: Container, labelKey: "diagram.architectureResources.container" },
      { shape: "service", icon: ShipWheel, labelKey: "diagram.architectureResources.kubernetes" },
      { shape: "service", icon: SquareFunction, labelKey: "diagram.architectureResources.serverless" },
    ],
  },
  {
    id: "ai",
    labelKey: "diagram.componentCategoryAi",
    tone: "text-fuchsia-600",
    items: [
      { shape: "service", icon: BrainCircuit, labelKey: "diagram.architectureResources.largeLanguageModel" },
      { shape: "service", icon: Sparkles, labelKey: "diagram.architectureResources.multimodalModel" },
      { shape: "service", icon: Binary, labelKey: "diagram.architectureResources.embeddingModel" },
      { shape: "service", icon: ArrowDownUp, labelKey: "diagram.architectureResources.reranker" },
      { shape: "service", icon: Microchip, labelKey: "diagram.architectureResources.modelInference" },
      { shape: "database", icon: Waypoints, labelKey: "diagram.architectureResources.vectorDatabase" },
      { shape: "service", icon: Workflow, labelKey: "diagram.architectureResources.ragPipeline" },
      { shape: "service", icon: Bot, labelKey: "diagram.architectureResources.aiAgent" },
      { shape: "service", icon: Router, labelKey: "diagram.architectureResources.modelGateway" },
      { shape: "service", icon: PlugZap, labelKey: "diagram.architectureResources.mcpServer" },
    ],
  },
  {
    id: "data",
    labelKey: "diagram.componentCategoryDatabases",
    tone: "text-violet-600",
    items: [
      { shape: "database", icon: Database, labelKey: "diagram.architectureResources.relationalDatabase" },
      { shape: "database", icon: DatabaseZap, labelKey: "diagram.architectureResources.noSqlDatabase" },
      { shape: "database", icon: Zap, labelKey: "diagram.architectureResources.cache" },
      { shape: "database", icon: Boxes, labelKey: "diagram.architectureResources.dataWarehouse" },
      { shape: "database", icon: Search, labelKey: "diagram.architectureResources.searchEngine" },
    ],
  },
  {
    id: "storage",
    labelKey: "diagram.componentCategoryStorage",
    tone: "text-lime-600",
    items: [
      { shape: "storage", icon: Cloud, labelKey: "diagram.architectureResources.objectStorage" },
      { shape: "storage", icon: FileStack, labelKey: "diagram.architectureResources.fileStorage" },
      { shape: "storage", icon: HardDrive, labelKey: "diagram.architectureResources.blockStorage" },
      { shape: "storage", icon: FolderArchive, labelKey: "diagram.architectureResources.backup" },
      { shape: "storage", icon: Radio, labelKey: "diagram.architectureResources.cdn" },
    ],
  },
  {
    id: "middleware",
    labelKey: "diagram.componentCategoryMiddleware",
    tone: "text-orange-600",
    items: [
      { shape: "queue", icon: ListOrdered, labelKey: "diagram.architectureResources.messageQueue" },
      { shape: "queue", icon: Share2, labelKey: "diagram.architectureResources.eventBus" },
      { shape: "queue", icon: WavesHorizontal, labelKey: "diagram.architectureResources.streamProcessing" },
      { shape: "service", icon: Webhook, labelKey: "diagram.architectureResources.webhook" },
      { shape: "service", icon: Grid2x2, labelKey: "diagram.architectureResources.serviceMesh" },
    ],
  },
  {
    id: "network",
    labelKey: "diagram.componentCategoryNetwork",
    tone: "text-blue-600",
    items: [
      { shape: "service", icon: Route, labelKey: "diagram.architectureResources.apiGateway" },
      { shape: "service", icon: GitFork, labelKey: "diagram.architectureResources.loadBalancer" },
      { shape: "external", icon: Compass, labelKey: "diagram.architectureResources.dns" },
      { shape: "boundary", icon: Network, labelKey: "diagram.architectureResources.vpc" },
      { shape: "boundary", icon: Cable, labelKey: "diagram.architectureResources.subnet" },
      { shape: "security", icon: EthernetPort, labelKey: "diagram.architectureResources.vpn" },
    ],
  },
  {
    id: "security",
    labelKey: "diagram.componentCategorySecurity",
    tone: "text-rose-600",
    items: [
      { shape: "security", icon: KeyRound, labelKey: "diagram.architectureResources.identity" },
      { shape: "security", icon: BrickWall, labelKey: "diagram.architectureResources.firewall" },
      { shape: "security", icon: ShieldCheck, labelKey: "diagram.architectureResources.waf" },
      { shape: "security", icon: LockKeyhole, labelKey: "diagram.architectureResources.secretManager" },
      { shape: "security", icon: ShieldEllipsis, labelKey: "diagram.architectureResources.certificate" },
      { shape: "boundary", icon: Box, labelKey: "diagram.architectureResources.systemBoundary" },
    ],
  },
  {
    id: "observability",
    labelKey: "diagram.componentCategoryObservability",
    tone: "text-teal-600",
    items: [
      { shape: "service", icon: Gauge, labelKey: "diagram.architectureResources.monitoring" },
      { shape: "service", icon: FileClock, labelKey: "diagram.architectureResources.logging" },
      { shape: "service", icon: ChartNoAxesCombined, labelKey: "diagram.architectureResources.metrics" },
      { shape: "service", icon: Activity, labelKey: "diagram.architectureResources.tracing" },
      { shape: "service", icon: CircleAlert, labelKey: "diagram.architectureResources.alerting" },
    ],
  },
  {
    id: "external",
    labelKey: "diagram.componentCategoryExternal",
    tone: "text-slate-600",
    items: [
      { shape: "external", icon: CloudCog, labelKey: "diagram.architectureResources.saas" },
      { shape: "external", icon: Braces, labelKey: "diagram.architectureResources.externalApi" },
      { shape: "external", icon: ExternalLink, labelKey: "diagram.architectureResources.thirdPartyService" },
    ],
  },
];

export const architectureResourceIcon = (item: ArchitectureLibraryItem) =>
  item.labelKey.slice("diagram.architectureResources.".length) as ArchitectureResourceIcon;

export const ARCHITECTURE_LIBRARY_ITEMS = ARCHITECTURE_LIBRARY_CATEGORIES.flatMap((category) => category.items);

export const ARCHITECTURE_RESOURCE_ALIASES: Array<{
  pattern: RegExp;
  icon: ArchitectureResourceIcon;
}> = [
  { pattern: /\b(gpu|cuda|vram|graphics|显卡)\b|独立\s*gpu|gpu\s*核心|核显/i, icon: "gpu" },
  { pattern: /\b(cpu|soc|processor|core)\b|cpu\s*核心|中央处理器|处理器/i, icon: "cpu" },
  { pattern: /\b(memory|ram|vram|ddr|dram|unified\s*memory)\b|内存|统一内存|显存/i, icon: "memory" },
  { pattern: /\b(k8s|kubernetes|kube)\b/i, icon: "kubernetes" },
  { pattern: /\b(redis|memcached|cache)\b|缓存/i, icon: "cache" },
  { pattern: /\b(kafka|rabbitmq|rocketmq|activemq|pulsar|sqs|queue|mq)\b|消息队列/i, icon: "messageQueue" },
  { pattern: /\b(mysql|postgres|postgresql|oracle|sqlite|mariadb|db)\b|关系型数据库|数据库/i, icon: "relationalDatabase" },
  { pattern: /\b(mongo|mongodb|dynamodb|cassandra|couchbase|nosql)\b/i, icon: "noSqlDatabase" },
  { pattern: /\b(milvus|pinecone|qdrant|chroma|weaviate|vector)\b|向量/i, icon: "vectorDatabase" },
  { pattern: /\b(kong|apisix|gateway|zuul)\b|网关|api\s*网关/i, icon: "apiGateway" },
  { pattern: /\b(nginx|haproxy|alb|nlb|slb|load\s*balancer)\b|负载均衡/i, icon: "loadBalancer" },
  { pattern: /\b(docker|container|pod)\b|容器/i, icon: "container" },
  { pattern: /\b(llm|gpt|claude|gemini|deepseek|qwen|openai)\b|大模型|语言模型/i, icon: "largeLanguageModel" },
  { pattern: /\b(agent)\b|智能体/i, icon: "aiAgent" },
  { pattern: /\b(elasticsearch|es|opensearch|solr|meilisearch)\b|搜索/i, icon: "searchEngine" },
  { pattern: /\b(cdn|cloudflare|akamai)\b/i, icon: "cdn" },
  { pattern: /\b(dns|route53)\b/i, icon: "dns" },
  { pattern: /\b(lambda|serverless|faas|function)\b|函数/i, icon: "serverless" },
  { pattern: /\b(prometheus|grafana|datadog)\b|监控/i, icon: "monitoring" },
  { pattern: /\b(loki|elk|fluentd|logstash)\b|日志/i, icon: "logging" },
  { pattern: /\b(jaeger|zipkin|opentelemetry|otel|tracing)\b|链路追踪/i, icon: "tracing" },
  { pattern: /\b(s3|oss|cos|minio|blob)\b|对象存储/i, icon: "objectStorage" },
  { pattern: /\b(web|frontend|react|vue|angular|h5)\b|前端/i, icon: "webApp" },
  { pattern: /\b(app|ios|android|mobile|flutter|react\s*native)\b|移动端/i, icon: "mobileApp" },
  { pattern: /\b(service|microservice|backend|server)\b|服务|后端/i, icon: "service" },
];

export const inferArchitectureResourceIcon = (
  label: string,
  t: (key: string) => string,
) => {
  const trimmed = label.trim();
  const directItem = ARCHITECTURE_LIBRARY_ITEMS.find((candidate) => (
    t(candidate.labelKey).toLowerCase() === trimmed.toLowerCase()
    || architectureResourceIcon(candidate).toLowerCase() === trimmed.toLowerCase()
  ));
  if (directItem) return architectureResourceIcon(directItem);
  const aliasMatch = ARCHITECTURE_RESOURCE_ALIASES.find((entry) => entry.pattern.test(trimmed));
  return aliasMatch ? aliasMatch.icon : undefined;
};

export const isArchitectureLibraryDrag = (event: ReactDragEvent) => {
  const types = Array.from(event.dataTransfer.types).map((type) => type.toLowerCase());
  return types.includes(ARCHITECTURE_LIBRARY_DRAG_TYPE) || types.includes("text/plain");
};

export const architectureLibraryDragIcon = (event: ReactDragEvent) => (
  event.dataTransfer.getData(ARCHITECTURE_LIBRARY_DRAG_TYPE)
  || event.dataTransfer.getData("text/plain")
) as ArchitectureResourceIcon;

export const architectureNodeLabel = (shape: DiagramNodeShape, t: (key: string) => string) => {
  const labels: Partial<Record<DiagramNodeShape, string>> = {
    client: t("diagram.newClient"),
    frontend: t("diagram.newFrontend"),
    service: t("diagram.newService"),
    database: t("diagram.newDatabase"),
    storage: t("diagram.newStorage"),
    queue: t("diagram.newQueue"),
    security: t("diagram.newSecurity"),
    external: t("diagram.newExternal"),
    boundary: t("diagram.newBoundary"),
  };
  return labels[shape] ?? t("diagram.newService");
};

export const ArchitectureComponentLibrary = ({
  onPick,
  t,
}: {
  onPick: (item: ArchitectureLibraryItem) => void;
  t: (key: string) => string;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const draggingRef = useRef(false);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const categories = ARCHITECTURE_LIBRARY_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter((item) => t(item.labelKey).toLocaleLowerCase().includes(normalizedQuery)),
  })).filter((category) => category.items.length > 0);

  return (
    <DropdownMenu modal={false} open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen && draggingRef.current) return;
      setOpen(nextOpen);
      if (!nextOpen) setQuery("");
    }}>
      <DiagramToolbarAddTrigger onPointerEnter={() => setOpen(true)} />
      <DropdownMenuContent
        align="start"
        className="max-h-[min(36rem,calc(100vh-8rem))] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto p-0"
        onPointerDownOutside={(event) => {
          if (draggingRef.current) event.preventDefault();
        }}
        onFocusOutside={(event) => {
          if (draggingRef.current) event.preventDefault();
        }}
      >
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-card p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              className="h-9 pl-9"
              value={query}
              placeholder={t("diagram.componentSearch")}
              aria-label={t("diagram.componentSearch")}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </div>
        </div>
        <div className="p-1.5">
          {categories.length > 0 ? categories.map((category) => (
            <Collapsible key={category.id} defaultOpen>
              <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
                <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/25">
                  <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t(category.labelKey)}
                </CollapsibleTrigger>
              </DropdownMenuItem>
              <CollapsibleContent>
                <div className="grid grid-cols-7 gap-1 px-1 pb-2">
                  {category.items.map((item) => {
                    const Icon = item.icon;
                    const label = t(item.labelKey);
                    return (
                      <Tooltip key={item.labelKey}>
                        <TooltipTrigger asChild>
                          <DropdownMenuItem
                            aria-label={label}
                            className={cn("flex h-10 w-10 cursor-grab justify-center rounded-lg p-0 hover:bg-current/10 focus:bg-current/10 active:cursor-grabbing", category.tone)}
                            draggable
                            onPointerDown={(event) => event.stopPropagation()}
                            onDragStart={(event) => {
                              draggingRef.current = true;
                              event.stopPropagation();
                              const icon = architectureResourceIcon(item);
                              event.dataTransfer.effectAllowed = "copy";
                              event.dataTransfer.setData("text/plain", icon);
                              event.dataTransfer.setData(ARCHITECTURE_LIBRARY_DRAG_TYPE, icon);
                            }}
                            onDragEnd={() => {
                              draggingRef.current = false;
                              setOpen(false);
                            }}
                            onSelect={() => {
                              onPick(item);
                              setOpen(false);
                            }}
                          >
                            <Icon className="h-5 w-5" />
                          </DropdownMenuItem>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-48">
                          <div>{label}</div>
                          <div className="text-xs text-slate-300">{t("diagram.placeShapeHelp")}</div>
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )) : (
            <div className="px-3 py-8 text-center text-sm text-slate-500">{t("diagram.noMatchingComponents")}</div>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const ArchitectureIconPicker = ({
  currentIcon,
  onSelectIcon,
  t,
}: {
  currentIcon: ArchitectureResourceIcon;
  onSelectIcon: (icon: ArchitectureResourceIcon) => void;
  t: (key: string) => string;
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const categories = ARCHITECTURE_LIBRARY_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter((item) => t(item.labelKey).toLocaleLowerCase().includes(normalizedQuery)),
  })).filter((category) => category.items.length > 0);

  const CurrentLucide = ARCHITECTURE_LIBRARY_ITEMS.find(
    (item) => architectureResourceIcon(item) === currentIcon,
  )?.icon ?? Server;

  return (
    <DropdownMenu open={open} onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (!nextOpen) setQuery("");
    }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 shrink-0 rounded-md border-slate-200 bg-card p-0 text-slate-700 hover:bg-slate-50 focus-visible:ring-1 focus-visible:ring-slate-900/25"
              aria-label={t("diagram.changeNodeIcon")}
            >
              <CurrentLucide className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div>{t("diagram.changeNodeIcon")}</div>
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(28rem,calc(100vh-10rem))] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto p-0"
      >
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-card p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              className="h-8 pl-8 text-xs"
              value={query}
              placeholder={t("diagram.componentSearch")}
              aria-label={t("diagram.componentSearch")}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </div>
        </div>
        <div className="p-1.5">
          {categories.length > 0 ? categories.map((category) => (
            <Collapsible key={category.id} defaultOpen>
              <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
                <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-900/25">
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 transition-transform group-data-[state=closed]:-rotate-90" />
                  {t(category.labelKey)}
                </CollapsibleTrigger>
              </DropdownMenuItem>
              <CollapsibleContent>
                <div className="grid grid-cols-6 gap-1 px-1 pb-1.5">
                  {category.items.map((item) => {
                    const Icon = item.icon;
                    const resIcon = architectureResourceIcon(item);
                    const label = t(item.labelKey);
                    const isSelected = resIcon === currentIcon;
                    return (
                      <Tooltip key={item.labelKey}>
                        <TooltipTrigger asChild>
                          <DropdownMenuItem
                            aria-label={label}
                            className={cn(
                              "flex h-9 w-9 cursor-pointer justify-center rounded-lg p-0 hover:bg-current/10 focus:bg-current/10",
                              category.tone,
                              isSelected && "ring-2 ring-current font-bold",
                            )}
                            onSelect={() => {
                              onSelectIcon(resIcon);
                              setOpen(false);
                            }}
                          >
                            <Icon className="h-4 w-4" />
                          </DropdownMenuItem>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          <div>{label}</div>
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )) : (
            <div className="px-3 py-6 text-center text-xs text-slate-500">{t("diagram.noMatchingComponents")}</div>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export const DiagramInsertMenu = ({
  items,
}: {
  items: Array<{ icon: LucideIcon; label: string; onSelect: () => void }>;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DiagramToolbarAddTrigger onPointerEnter={() => setOpen(true)} />
      <DropdownMenuContent align="start">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <DropdownMenuItem key={item.label} onSelect={item.onSelect}>
              <Icon className="h-4 w-4" />
              {item.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
