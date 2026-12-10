import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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

  const resolvedHeight =
    typeof chartHeight === "number" ? Math.max(chartHeight, 300) : chartHeight;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <span className="inline-flex cursor-pointer items-center justify-center">
          {trigger}
        </span>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-3xl flex-col gap-3 overflow-hidden p-4 sm:p-5">
        <DialogHeader className="space-y-0 pr-8 text-left">
          <DialogTitle className="flex min-w-0 items-center gap-2 text-base font-semibold leading-tight">
            {region ? <Flag flag={region} /> : null}
            <span className="truncate">{nodeName || t("nodeCard.pingStats")}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("nodeCard.pingStats")}
          </DialogDescription>
        </DialogHeader>
        {open && (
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
        )}
      </DialogContent>
    </Dialog>
  );
};

export default MiniPingChartFloat;
