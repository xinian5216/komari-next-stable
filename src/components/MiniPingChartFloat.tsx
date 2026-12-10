import React, { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useRPC2Call } from "@/contexts/RPC2Context";
import { fetchPingRecords } from "@/lib/pingRecords";
import Flag from "./Flag";
import MiniPingChart from "./MiniPingChart";

interface FloatMiniPingChartProps {
  uuid: string;
  trigger: React.ReactNode;
  nodeName?: string;
  region?: string;
  chartWidth?: string | number;
  chartHeight?: string | number;
  hours?: number;
}

const MiniPingChartFloat: React.FC<FloatMiniPingChartProps> = ({
  uuid,
  trigger,
  nodeName,
  region,
  chartHeight = 300,
  hours = 12,
}) => {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  const { call } = useRPC2Call();

  const resolvedHeight =
    typeof chartHeight === "number" ? Math.max(chartHeight, 300) : chartHeight;

  const handlePrefetch = useCallback(() => {
    if (!uuid.trim()) return;
    void fetchPingRecords(call, uuid, hours).catch(() => {});
  }, [call, uuid, hours]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <span
          className="inline-flex cursor-pointer items-center justify-center"
          onPointerDown={handlePrefetch}
        >
          {trigger}
        </span>
      </DialogTrigger>
      <DialogContent
        overlayClassName="bg-black/15 dark:bg-black/45 backdrop-blur-[2px]"
        className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-3xl flex-col gap-3 overflow-hidden rounded-xl border-border/80 p-4 shadow-2xl sm:p-5"
      >
        <DialogHeader className="space-y-0 pr-8 text-left">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-base font-semibold leading-tight">
            {region ? <Flag flag={region} /> : null}
            <span className="truncate">{nodeName || t("nodeCard.pingStats")}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("nodeCard.pingStats")}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <MiniPingChart
            hours={hours}
            uuid={uuid}
            width="100%"
            height={resolvedHeight}
            borderless
            allowTimeRangeSwitch
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MiniPingChartFloat;
