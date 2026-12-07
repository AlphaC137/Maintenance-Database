import { useState, useEffect, useCallback } from "react";
import {
  HeartPulse,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Camera,
  Server,
  Ticket,
  ChevronDown,
  ChevronRight,
  Clock,
  Wifi,
  WifiOff
} from "lucide-react";
import { dssApi } from "@/api/dssClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell
} from "@/components/ui/table";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";

export default function FleetHealth() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [ticketLoading, setTicketLoading] = useState({});
  const [healthyExpanded, setHealthyExpanded] = useState(false);
  const [lastChecked, setLastChecked] = useState(null);
  const [secondsAgo, setSecondsAgo] = useState(0);

  const loadHealth = useCallback(async () => {
    try {
      const data = await dssApi.getHealthCheck();
      setHealth(data);
      setLastChecked(new Date());
      setSecondsAgo(0);
    } catch (err) {
      toast({
        title: "Failed to load health data",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadHealth();
    const refreshInterval = setInterval(loadHealth, 30000);
    return () => clearInterval(refreshInterval);
  }, [loadHealth]);

  // Tick "last checked X seconds ago"
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsAgo((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleCreateTicket = async (device) => {
    const deviceCode = device.deviceCode;
    setTicketLoading((prev) => ({ ...prev, [deviceCode]: true }));
    try {
      const userEmail = user?.email || "soc-operator@stallion.co.za";
      await dssApi.createDeviceTicket(
        deviceCode,
        device.name,
        device.ip,
        `Device offline — ${device.cameras?.offline ?? 0} camera(s) also offline`,
        userEmail
      );
      toast({
        title: "Maintenance Ticket Created",
        description: `Ticket raised for ${device.name} (${device.ip})`,
        className: "bg-emerald-600 text-white"
      });
    } catch (err) {
      toast({
        title: "Failed to Create Ticket",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setTicketLoading((prev) => ({ ...prev, [deviceCode]: false }));
    }
  };

  const kpis = health || {};
  const offlineList = kpis.offlineList || [];
  const onlineList = kpis.onlineList || [];

  const overallHealthy =
    kpis.offlineDevices === 0 &&
    (kpis.cameraStats?.offline || 0) === 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md ${
                loading
                  ? "bg-muted"
                  : overallHealthy
                  ? "bg-emerald-600"
                  : "bg-red-600"
              }`}
            >
              <HeartPulse className={`h-5 w-5 ${loading ? "" : "animate-pulse"}`} />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Fleet Health Sentinel
                {!loading && (
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full font-semibold border ${
                      overallHealthy
                        ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                        : "bg-red-500/10 text-red-600 border-red-500/20"
                    }`}
                  >
                    {overallHealthy ? "ALL SYSTEMS GO" : "ISSUES DETECTED"}
                  </span>
                )}
              </h1>
              <p className="text-sm text-muted-foreground">
                Real-time NVR and camera health monitoring
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {lastChecked && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              Last checked: {secondsAgo}s ago
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={loadHealth}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Total Devices <Server className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.totalDevices ?? "—"}</div>
            <p className="text-[11px] text-muted-foreground">NVR Recorders</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center justify-between">
              Online <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tracking-tight">
              {kpis.onlineDevices ?? "—"}
            </div>
            <p className="text-[11px] text-emerald-600/70">Reachable</p>
          </CardContent>
        </Card>

        <Card className="border-red-500/20 bg-red-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-red-600 dark:text-red-400 font-medium flex items-center justify-between">
              Offline <XCircle className="h-3.5 w-3.5 text-red-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-red-600 dark:text-red-400 tracking-tight">
              {kpis.offlineDevices ?? "—"}
            </div>
            <p className="text-[11px] text-red-600/70">Unreachable</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Total Cameras <Camera className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.cameraStats?.total ?? "—"}</div>
            <p className="text-[11px] text-muted-foreground">All Channels</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center justify-between">
              Online Cams <Wifi className="h-3.5 w-3.5 text-emerald-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tracking-tight">
              {kpis.cameraStats?.online ?? "—"}
            </div>
            <p className="text-[11px] text-emerald-600/70">Active feeds</p>
          </CardContent>
        </Card>

        <Card className="border-red-500/20 bg-red-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-red-600 dark:text-red-400 font-medium flex items-center justify-between">
              Offline Cams <WifiOff className="h-3.5 w-3.5 text-red-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-red-600 dark:text-red-400 tracking-tight">
              {kpis.cameraStats?.offline ?? "—"}
            </div>
            <p className="text-[11px] text-red-600/70">Dead feeds</p>
          </CardContent>
        </Card>
      </div>

      {/* Offline Devices Panel */}
      {loading ? (
        <Card className="border-border">
          <CardContent className="h-32 flex items-center justify-center">
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <RefreshCw className="h-6 w-6 animate-spin text-primary" />
              <p className="text-sm">Scanning fleet health…</p>
            </div>
          </CardContent>
        </Card>
      ) : offlineList.length === 0 ? (
        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardContent className="p-6 flex items-center gap-3">
            <CheckCircle2 className="h-8 w-8 text-emerald-500 shrink-0" />
            <div>
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                All Devices Online
              </p>
              <p className="text-sm text-emerald-600/80">
                No offline NVRs detected. Fleet is fully operational.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-red-500/30 bg-red-500/5">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-sm font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Offline Devices — Requires Attention ({offlineList.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <div className="rounded-lg border border-red-500/20 bg-card overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead className="min-w-[200px]">Device</TableHead>
                    <TableHead className="w-36">IP Address</TableHead>
                    <TableHead className="w-36 text-center">Offline Cameras</TableHead>
                    <TableHead className="w-36 text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {offlineList.map((device) => {
                    const isCreatingTicket = !!ticketLoading[device.deviceCode];
                    return (
                      <TableRow key={device.deviceCode} className="hover:bg-muted/30">
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-500 shrink-0" />
                            <div>
                              <div className="font-semibold text-sm">{device.name}</div>
                              {device.deviceCode && (
                                <div className="text-[11px] font-mono text-muted-foreground">
                                  {device.deviceCode}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm text-muted-foreground">
                          {device.ip || "—"}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge className="bg-red-600 text-white font-mono text-xs">
                            {device.cameras?.offline ?? 0} / {device.cameras?.total ?? 0}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            onClick={() => handleCreateTicket(device)}
                            disabled={isCreatingTicket}
                            className="gap-1.5 h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                          >
                            {isCreatingTicket ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Ticket className="h-3.5 w-3.5" />
                            )}
                            Create Ticket
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Healthy Devices Panel */}
      {!loading && onlineList.length > 0 && (
        <Card className="border-border">
          <CardHeader className="p-4 pb-0">
            <button
              className="flex w-full items-center justify-between text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => setHealthyExpanded((v) => !v)}
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                Healthy Devices ({onlineList.length})
              </span>
              {healthyExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          </CardHeader>
          {healthyExpanded && (
            <CardContent className="p-4 pt-3">
              <div className="rounded-lg border border-border overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="min-w-[200px]">Device</TableHead>
                      <TableHead className="w-36">IP Address</TableHead>
                      <TableHead className="w-36 text-center">Cameras</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {onlineList.map((device) => (
                      <TableRow key={device.deviceCode} className="hover:bg-muted/30 text-sm">
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                            <div>
                              <div className="font-semibold">{device.name}</div>
                              {device.deviceCode && (
                                <div className="text-[11px] font-mono text-muted-foreground">
                                  {device.deviceCode}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {device.ip || "—"}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge className="bg-emerald-600 text-white font-mono text-xs">
                            {device.cameras?.online ?? 0} / {device.cameras?.total ?? 0}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          )}
        </Card>
      )}
    </div>
  );
}
