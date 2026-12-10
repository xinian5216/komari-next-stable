import { useEffect, useMemo, useState, useCallback, useRef, useId } from "react";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
} from "@/components/ui/chart";
import { LineChart, Line, XAxis, YAxis, CartesianGrid } from "recharts";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { cutPeakValues, interpolateNullsLinear } from "@/utils/RecordHelper";
import Tips from "./ui/tips";
import { useRPC2Call } from "@/contexts/RPC2Context";
import { usePublicInfo } from "@/contexts/PublicInfoContext";
import { cn } from "@/lib/utils";
import {
  fetchPingRecords,
  getCachedPingRecords,
  PING_RECORDS_AUTO_REFRESH_MS,
  type PingRecord,
  type PingTaskInfo,
} from "@/lib/pingRecords";

const colors = [
  "#F38181",
  "#347433",
  "#898AC4",
  "#03A6A1",
  "#7AD6F0",
  "#B388FF",
  "#FF8A65",
  "#FFD600",
  "#4CAF50",
  "#E91E63",
  "#2196F3",
  "#FF9800",
  "#009688",
  "#9C27B0",
  "#795548",
  "#607D8B",
];

const PRESET_HOURS = [1, 6, 12, 24] as const;

interface MiniPingChartProps {
  uuid: string;
  width?: string | number;
  height?: string | number;
  hours?: number;
  allowTimeRangeSwitch?: boolean;
  borderless?: boolean;
}

const MiniPingChart = ({
  uuid,
  width = "100%",
  height = 300,
  hours = 12,
  allowTimeRangeSwitch = true,
  borderless = false,
}: MiniPingChartProps) => {
  const [t] = useTranslation();
  const { call } = useRPC2Call();
  const { publicInfo } = usePublicInfo();
  const cutPeakId = useId();

  const initialCached = getCachedPingRecords(uuid, hours);

  const [selectedHours, setSelectedHours] = useState<number>(hours);
  const [remoteData, setRemoteData] = useState<PingRecord[] | null>(
    () => initialCached?.records ?? null
  );
  const [tasks, setTasks] = useState<PingTaskInfo[]>(
    () => initialCached?.tasks ?? []
  );
  const [loading, setLoading] = useState<boolean>(
    () => Boolean(uuid.trim()) && !initialCached
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hiddenLines, setHiddenLines] = useState<Record<string, boolean>>({});
  const [cutPeak, setCutPeak] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<Record<string, any> | null>(null);
  const hoveredTimeRef = useRef<string | null>(null);
  const lastUuidRef = useRef(uuid);
  const hasLoadedDataRef = useRef(Boolean(initialCached));

  useEffect(() => {
    setSelectedHours(hours);
  }, [hours]);

  useEffect(() => {
    hoveredTimeRef.current = null;
    setHoveredPoint(null);
  }, [uuid, selectedHours]);

  const timeRangeOptions = useMemo(() => {
    const preserveTime = publicInfo?.ping_record_preserve_time || 0;
    const baseOptions =
      typeof preserveTime === "number" && preserveTime > 0
        ? PRESET_HOURS.filter((h) => h <= preserveTime)
        : [...PRESET_HOURS];
    const merged = new Set<number>(baseOptions);
    if (hours > 0) {
      merged.add(hours);
    }
    return Array.from(merged).sort((a, b) => a - b);
  }, [publicInfo?.ping_record_preserve_time, hours]);

  const formatHoursLabel = useCallback(
    (h: number) => {
      if (h >= 24 && h % 24 === 0) {
        return t("chart.days", { count: Math.floor(h / 24) });
      }
      return t("chart.hours", { count: h });
    },
    [t]
  );

  useEffect(() => {
    if (!uuid.trim()) {
      hasLoadedDataRef.current = false;
      setRemoteData(null);
      setTasks([]);
      setError(null);
      setLoading(false);
      setIsRefreshing(false);
      return;
    }

    if (lastUuidRef.current !== uuid) {
      lastUuidRef.current = uuid;
      hasLoadedDataRef.current = false;
    }

    let active = true;
    let hasReceivedResponse = false;

    const cached = getCachedPingRecords(uuid, selectedHours);
    if (cached) {
      hasReceivedResponse = true;
      hasLoadedDataRef.current = true;
      setRemoteData(cached.records);
      setTasks(cached.tasks || []);
      setError(null);
      setLoading(false);
      setIsRefreshing(false);
    } else if (hasLoadedDataRef.current) {
      setIsRefreshing(true);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
      setIsRefreshing(false);
      setError(null);
    }

    const fetchChartData = async (forceRefresh = false) => {
      try {
        const result = await fetchPingRecords(call, uuid, selectedHours, {
          forceRefresh,
        });
        if (!active) return;
        hasReceivedResponse = true;
        hasLoadedDataRef.current = true;
        setRemoteData(result.records);
        setTasks(result?.tasks || []);
        setError(null);
        setLoading(false);
        setIsRefreshing(false);
      } catch (err: any) {
        if (!active) return;
        if (!hasReceivedResponse && !hasLoadedDataRef.current) {
          setError(err?.message || "Error");
        }
        setLoading(false);
        setIsRefreshing(false);
      }
    };

    if (!cached) {
      void fetchChartData();
    }
    const refreshTimer = window.setInterval(() => {
      void fetchChartData(true);
    }, PING_RECORDS_AUTO_REFRESH_MS);

    return () => {
      active = false;
      window.clearInterval(refreshTimer);
    };
  }, [uuid, selectedHours, call]);

  const chartData = useMemo(() => {
    // 思路：仅保留真实采样时间点（各任务原始时间点的并集），
    // 不再用最小间隔对整段时间做补点，否则长间隔任务会被大量 null 分割成若干段。
    const data = remoteData || [];
    if (!data.length) return [];

    // 动态匹配容差：取各任务最小 interval * 0.4（秒）转换为 ms，范围 [800ms, 1500ms]
    const validIntervals = tasks
      .map((task) => task.interval)
      .filter((v): v is number => typeof v === "number" && v > 0);
    const minTaskInterval = validIntervals.length
      ? Math.min(...validIntervals)
      : 60;
    const toleranceMs = Math.min(
      1500,
      Math.max(800, (minTaskInterval * 1000 * 0.4) | 0)
    );

    const grouped: Record<string, any> = {}; // key: anchor timestamp(ms)
    const anchors: number[] = [];

    for (const rec of data) {
      const ts = new Date(rec.time).getTime();
      let anchor: number | null = null;
      for (const a of anchors) {
        if (Math.abs(a - ts) <= toleranceMs) {
          anchor = a;
          break;
        }
      }
      const use = anchor ?? ts;
      if (!grouped[use]) {
        grouped[use] = { time: new Date(use).toISOString() };
        if (anchor === null) anchors.push(use);
      }
      grouped[use][rec.task_id] = rec.value < 0 ? null : rec.value; // 负值隐藏
    }

    let rows = Object.values(grouped).sort(
      (a: any, b: any) =>
        new Date(a.time).getTime() - new Date(b.time).getTime()
    );

    if (cutPeak && tasks.length > 0) {
      const taskKeys = tasks.map((task) => String(task.id));
      rows = cutPeakValues(rows, taskKeys);
    }

    // 真实感插值（数据驱动）：
    // 每条线以“中位采样间隔 * 倍数(默认6)”作为最大插值跨度，并钳制在 [2min, 30min]。
    if (tasks.length > 0 && rows.length > 0) {
      const keys = tasks.map((task) => String(task.id));
      rows = interpolateNullsLinear(rows as any[], keys, {
        maxGapMultiplier: 6,
        minCapMs: 2 * 60_000,
        maxCapMs: 30 * 60_000,
      }) as any[];
    }

    return rows;
  }, [remoteData, cutPeak, tasks]);

  useEffect(() => {
    if (chartData.length === 0) {
      hoveredTimeRef.current = null;
      setHoveredPoint(null);
    }
  }, [chartData.length]);

  const latestByTask = useMemo(() => {
    const map = new Map<number, { value: number; time: string }>();
    if (!remoteData || !tasks.length) return map;

    for (const task of tasks) {
      for (let i = remoteData.length - 1; i >= 0; i--) {
        const rec = remoteData[i];
        if (rec.task_id === task.id && rec.value >= 0) {
          map.set(task.id, { value: rec.value, time: rec.time });
          break;
        }
      }
    }
    return map;
  }, [remoteData, tasks]);

  const latestChartTime = useMemo(() => {
    if (!chartData.length) return null;
    return chartData[chartData.length - 1]?.time ?? null;
  }, [chartData]);

  const timeFormatter = useCallback(
    (value: any, index: number) => {
      if (!chartData.length) return "";
      if (index === 0 || index === chartData.length - 1) {
        const date = new Date(value);
        if (selectedHours >= 24) {
          return date.toLocaleString([], {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          });
        }
        return date.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
      }
      return "";
    },
    [chartData.length, selectedHours]
  );

  const formatTimestamp = useCallback((isoTime: string | null) => {
    if (!isoTime) return "";
    const date = new Date(isoTime);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString([], {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }, []);

  const chartConfig = useMemo(() => {
    const config: Record<string, any> = {};
    tasks.forEach((task, idx) => {
      config[task.id] = {
        label: task.name,
        color: colors[idx % colors.length],
      };
    });
    return config;
  }, [tasks]);

  const handleChartMouseMove = useCallback(
    (state: any) => {
      if (!state?.isTooltipActive || !chartData.length) return;
      const row =
        typeof state.activeTooltipIndex === "number"
          ? chartData[state.activeTooltipIndex]
          : chartData.find((r: any) => r.time === state?.activeLabel);
      if (row && row.time !== hoveredTimeRef.current) {
        hoveredTimeRef.current = row.time;
        setHoveredPoint(row);
      }
    },
    [chartData]
  );

  const handleChartMouseLeave = useCallback(() => {
    hoveredTimeRef.current = null;
    setHoveredPoint(null);
  }, []);

  const toggleLine = useCallback((taskId: number) => {
    const key = String(taskId);
    setHiddenLines((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const allHidden = useMemo(
    () => tasks.length > 0 && tasks.every((task) => !!hiddenLines[String(task.id)]),
    [tasks, hiddenLines]
  );

  const toggleAllLines = useCallback(() => {
    const nextState: Record<string, boolean> = {};
    tasks.forEach((task) => {
      nextState[String(task.id)] = !allHidden;
    });
    setHiddenLines(nextState);
  }, [tasks, allHidden]);

  const minTaskInterval = useMemo(() => {
    const intervals = tasks
      .map((task) => task.interval || Infinity)
      .filter((v) => v !== undefined);
    return intervals.length > 0 ? Math.min(...intervals) : Infinity;
  }, [tasks]);

  const plotHeight =
    typeof height === "number" ? `${Math.max(180, height - 60)}px` : "220px";
  const emptyMinHeight =
    typeof height === "number" ? `${Math.max(180, height - 60)}px` : "200px";

  const activeTimeLabel = hoveredPoint?.time
    ? formatTimestamp(hoveredPoint.time)
    : latestChartTime
      ? `${t("chart.latest")} ${formatTimestamp(latestChartTime)}`
      : "";

  const content = (
    <>
      {(allowTimeRangeSwitch && timeRangeOptions.length > 1) ||
      (!loading && !error && activeTimeLabel) ||
      isRefreshing ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {allowTimeRangeSwitch && timeRangeOptions.length > 1 ? (
            <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5">
              {timeRangeOptions.map((h) => {
                const isActive = selectedHours === h;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setSelectedHours(h)}
                    className={cn(
                      "rounded-sm px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer",
                      isActive
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {formatHoursLabel(h)}
                  </button>
                );
              })}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            {isRefreshing && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
            {!loading && !error && activeTimeLabel && (
              <span
                className={cn(
                  "rounded-md px-2 py-0.5 font-mono text-xs tabular-nums transition-colors",
                  hoveredPoint
                    ? "bg-primary/10 text-primary font-medium"
                    : "text-muted-foreground"
                )}
              >
                {activeTimeLabel}
              </span>
            )}
          </div>
        </div>
      ) : null}

      {loading && (
        <div className="flex flex-col gap-3">
          <div
            className="flex w-full items-center justify-center rounded-lg border border-border/40 bg-muted/25 animate-pulse"
            style={{ height: plotHeight }}
          >
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground/70" />
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-[46px] rounded-md border border-border/40 bg-muted/35 animate-pulse"
              />
            ))}
          </div>
          <div className="flex items-center justify-between pt-0.5">
            <div className="h-7 w-28 rounded-md bg-muted/35 animate-pulse" />
            <div className="h-7 w-20 rounded-md bg-muted/35 animate-pulse" />
          </div>
        </div>
      )}

      {error && (
        <div
          className="flex w-full flex-grow items-center justify-center text-destructive"
          style={{ minHeight: emptyMinHeight }}
        >
          {error}
        </div>
      )}

      {!loading && !error && (
        <div
          className={cn(
            "km-ping-fade-in flex flex-col gap-3 transition-opacity duration-200",
            isRefreshing && "opacity-55 pointer-events-none"
          )}
        >
          {chartData.length === 0 ? (
            <div
              className="flex w-full items-center justify-center text-muted-foreground"
              style={{ minHeight: emptyMinHeight }}
            >
              {t("nodeCard.noPingData")}
            </div>
          ) : (
            <ChartContainer
              config={chartConfig}
              className="w-full min-w-0 max-w-full overflow-visible"
              style={{ height: plotHeight }}
            >
              <LineChart
                data={chartData}
                accessibilityLayer
                margin={{ top: 10, right: 16, bottom: 8, left: 8 }}
                onMouseMove={handleChartMouseMove}
                onMouseLeave={handleChartMouseLeave}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="time"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={timeFormatter}
                  interval="preserveStartEnd"
                  minTickGap={30}
                  allowDuplicatedCategory={false}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  unit="ms"
                  allowDecimals={false}
                  orientation="left"
                  type="number"
                  tick={{ dx: -10 }}
                  mirror={true}
                />
                <ChartTooltip
                  cursor={{
                    stroke: "var(--muted-foreground)",
                    strokeOpacity: 0.45,
                    strokeWidth: 1,
                    strokeDasharray: "3 3",
                  }}
                  content={() => null}
                  wrapperStyle={{ display: "none", pointerEvents: "none" }}
                />
                {tasks.map((task, idx) => {
                  const interval = task.interval || minTaskInterval;
                  // 对于 interval 大于最小 interval 的任务，开启 connectNulls，
                  // 这样它们不会因为其他任务的额外时间点被打断。
                  const connect = interval > minTaskInterval;
                  return (
                    <Line
                      key={task.id}
                      dataKey={String(task.id)}
                      name={task.name}
                      stroke={colors[idx % colors.length]}
                      dot={false}
                      activeDot={{ r: 3.5, strokeWidth: 1.5 }}
                      isAnimationActive={false}
                      strokeWidth={2}
                      connectNulls={connect}
                      type={cutPeak ? "basisOpen" : "linear"}
                      hide={!!hiddenLines[String(task.id)]}
                    />
                  );
                })}
              </LineChart>
            </ChartContainer>
          )}

          {tasks.length > 0 && (
            <div className="max-h-[min(36dvh,220px)] overflow-y-auto overscroll-contain pr-0.5">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1.5">
                {tasks.map((task, idx) => {
                  const key = String(task.id);
                  const isHidden = !!hiddenLines[key];
                  const color = colors[idx % colors.length];
                  const hoveredVal = hoveredPoint ? hoveredPoint[key] : undefined;
                  const idleVal =
                    latestByTask.get(task.id)?.value ??
                    (typeof task.latest === "number" ? task.latest : null);
                  const displayVal = hoveredPoint ? hoveredVal : idleVal;
                  const valText =
                    typeof displayVal === "number" && Number.isFinite(displayVal)
                      ? `${Math.round(displayVal)} ms`
                      : "--";
                  const lossText =
                    typeof task.loss === "number" ? `${task.loss.toFixed(1)}%` : "N/A";
                  const volText =
                    typeof task.p99_p50_ratio === "number"
                      ? task.p99_p50_ratio.toFixed(1)
                      : "N/A";

                  return (
                    <button
                      key={task.id}
                      type="button"
                      aria-pressed={!isHidden}
                      onClick={() => toggleLine(task.id)}
                      className={cn(
                        "rounded-md border px-2.5 py-1.5 text-left transition-colors cursor-pointer",
                        isHidden
                          ? "border-dashed border-border/60 bg-transparent opacity-45 hover:opacity-70"
                          : "border-border/60 bg-muted/30 hover:bg-muted/60"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <span
                            className={cn(
                              "min-w-0 truncate text-xs font-medium",
                              isHidden && "line-through"
                            )}
                            title={task.name}
                          >
                            {task.name}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-foreground">
                          {valText}
                        </span>
                      </div>
                      <div className="mt-0.5 pl-3.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {lossText} {t("chart.lossRate")} · {volText} {t("chart.volatility")}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              <Switch id={cutPeakId} checked={cutPeak} onCheckedChange={setCutPeak} />
              <label
                htmlFor={cutPeakId}
                className="flex cursor-pointer flex-row items-center gap-1 text-sm font-medium"
              >
                {t("chart.cutPeak")}
                <Tips mode="popup" side="top">
                  <span dangerouslySetInnerHTML={{ __html: t("chart.cutPeak_tips") }} />
                </Tips>
              </label>
            </div>
            {tasks.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={toggleAllLines}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                {allHidden ? (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    {t("chart.showAll")}
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    {t("chart.hideAll")}
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );

  if (borderless) {
    return (
      <div
        style={{ width, maxWidth: "100%" }}
        className="flex w-full min-w-0 max-w-full flex-col gap-3"
      >
        {content}
      </div>
    );
  }

  return (
    <Card
      style={{ width, maxWidth: "100%", height: "auto", minHeight: height }}
      className="flex w-full min-w-0 max-w-full flex-col gap-3 overflow-visible p-3"
    >
      {content}
    </Card>
  );
};

export default MiniPingChart;
