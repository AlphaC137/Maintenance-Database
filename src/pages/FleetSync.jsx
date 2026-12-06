import { useState, useEffect, useMemo, useCallback } from "react";
import {
  RefreshCw,
  Search,
  DatabaseZap,
  Camera,
  ChevronDown,
  ChevronRight,
  Wifi,
  WifiOff,
  Server,
  CheckCircle2,
  XCircle,
  Clock
} from "lucide-react";
import { dssApi } from "@/api/dssClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

export default function FleetSync() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [fleet, setFleet] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [expandedDevice, setExpandedDevice] = useState(null);
  const [lastRefreshed, setLastRefreshed] = useState(null);

  const loadFleet = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await dssApi.getFleet();
      setFleet(data.devices || data || []);
      setLastRefreshed(new Date());
    } catch (err) {
      toast({
        title: "Failed to load fleet",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadFleet(false);
    const interval = setInterval(() => loadFleet(true), 60000);
    return () => clearInterval(interval);
  }, [loadFleet]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const userEmail = user?.email || "soc-operator@stallion.co.za";
      const res = await dssApi.syncFleetToDB(userEmail);
      toast({
        title: "Fleet Synced Successfully",
        description: res.message || `Synced ${res.synced ?? res.count ?? fleet.length} devices to database (${res.errors?.length || 0} errors).`,
        className: "bg-emerald-600 text-white"
      });
      await loadFleet(true);
    } catch (err) {
      toast({
        title: "Sync Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setSyncing(false);
    }
  };

  const kpis = useMemo(() => {
    const totalDevices = fleet.length;
    const online = fleet.filter(d => d.status === "online" || d.status === "1" || d.online).length;
    const offline = totalDevices - online;
    const totalCameras = fleet.reduce((acc, d) => acc + (d.channelCount || d.cameras?.length || 0), 0);
    return { totalDevices, online, offline, totalCameras };
  }, [fleet]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return fleet;
    return fleet.filter(d =>
      (d.name || "").toLowerCase().includes(q) ||
      (d.ip || "").toLowerCase().includes(q) ||
      (d.sn || d.serialNumber || "").toLowerCase().includes(q) ||
      (d.model || d.deviceModelStr || "").toLowerCase().includes(q)
    );
  }, [fleet, search]);

  const isOnline = (d) => d.status === "online" || d.status === "1" || d.online === true;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md">
              <DatabaseZap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                DSS Fleet Discovery
              </h1>
              <p className="text-sm text-muted-foreground">
                Full NVR hardware inventory from Dahua DSS — sync to platform database
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {lastRefreshed && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              Last refreshed {lastRefreshed.toLocaleTimeString()}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadFleet(true)}
            disabled={refreshing || loading}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={handleSync}
            disabled={syncing || loading}
            className="gap-2 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {syncing ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <DatabaseZap className="h-4 w-4" />
            )}
            {syncing ? "Syncing…" : "Sync Fleet from DSS"}
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Total Devices
              <Server className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.totalDevices}</div>
            <p className="text-[11px] text-muted-foreground">NVR Recorders</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center justify-between">
              Online
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tracking-tight">
              {kpis.online}
            </div>
            <p className="text-[11px] text-emerald-600/70">Reachable</p>
          </CardContent>
        </Card>

        <Card className="border-red-500/20 bg-red-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-red-600 dark:text-red-400 font-medium flex items-center justify-between">
              Offline
              <XCircle className="h-3.5 w-3.5 text-red-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-red-600 dark:text-red-400 tracking-tight">
              {kpis.offline}
            </div>
            <p className="text-[11px] text-red-600/70">Unreachable</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Total Cameras
              <Camera className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.totalCameras}</div>
            <p className="text-[11px] text-muted-foreground">Channels</p>
          </CardContent>
        </Card>
      </div>

      {/* Search bar */}
      <div className="flex items-center gap-3 bg-card p-4 rounded-xl border border-border shadow-sm">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by name, IP, serial, model…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background"
          />
        </div>
        <span className="text-xs text-muted-foreground ml-auto">
          {filtered.length} / {fleet.length} devices
        </span>
      </div>

      {/* Fleet Table */}
      <Card className="overflow-hidden border-border shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10 text-center">Status</TableHead>
                <TableHead className="w-10"></TableHead>
                <TableHead className="min-w-[200px]">Device Name</TableHead>
                <TableHead className="w-36">IP Address</TableHead>
                <TableHead className="w-36">Serial Number</TableHead>
                <TableHead className="w-36">Model</TableHead>
                <TableHead className="w-24 text-center">Channels</TableHead>
                <TableHead className="w-32 text-center">Online / Total</TableHead>
                <TableHead className="w-36">Last Synced</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="h-6 w-6 animate-spin text-primary" />
                      <p className="text-sm">Querying DSS fleet inventory…</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                    No devices found matching your search.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((device) => {
                  const online = isOnline(device);
                  const cameras = device.cameras || [];
                  const onlineCams = cameras.filter(c => c.status === "online" || c.status === "1").length;
                  const totalCams = device.channelCount || cameras.length || 0;
                  const isExpanded = expandedDevice === (device.deviceCode || device.id);

                  return (
                    <div key={device.deviceCode || device.id} className="contents">
                      <TableRow className="transition-colors hover:bg-muted/40">
                        {/* Status dot */}
                        <TableCell className="text-center">
                          <span
                            className={`inline-flex h-2.5 w-2.5 rounded-full ${
                              online ? "bg-emerald-500" : "bg-red-500"
                            }`}
                            title={online ? "Online" : "Offline"}
                          />
                        </TableCell>

                        {/* Expand button */}
                        <TableCell className="text-center p-0">
                          {cameras.length > 0 && (
                            <button
                              onClick={() =>
                                setExpandedDevice(isExpanded ? null : (device.deviceCode || device.id))
                              }
                              className="p-2 text-muted-foreground hover:text-foreground transition-colors"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          )}
                        </TableCell>

                        {/* Device Name */}
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground text-sm">{device.name}</span>
                            {online ? (
                              <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <WifiOff className="h-3.5 w-3.5 text-muted-foreground/60" />
                            )}
                          </div>
                          {device.deviceCode && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              {device.deviceCode}
                            </span>
                          )}
                        </TableCell>

                        {/* IP */}
                        <TableCell className="font-mono text-sm text-muted-foreground">
                          {device.ip || "—"}
                        </TableCell>

                        {/* Serial */}
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {device.sn || device.serialNumber || "—"}
                        </TableCell>

                        {/* Model */}
                        <TableCell className="text-sm">
                          {device.model || device.deviceModelStr || "—"}
                        </TableCell>

                        {/* Channels */}
                        <TableCell className="text-center font-medium text-sm">
                          <div className="inline-flex items-center gap-1">
                            <Camera className="h-3.5 w-3.5 text-muted-foreground" />
                            {totalCams}
                          </div>
                        </TableCell>

                        {/* Online / Total cameras */}
                        <TableCell className="text-center">
                          {cameras.length > 0 ? (
                            <Badge
                              className={`font-mono text-xs ${
                                onlineCams === totalCams
                                  ? "bg-emerald-600 text-white"
                                  : onlineCams === 0
                                  ? "bg-red-600 text-white"
                                  : "bg-amber-600 text-white"
                              }`}
                            >
                              {onlineCams}/{totalCams}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        {/* Last Synced */}
                        <TableCell className="text-xs text-muted-foreground">
                          {device.lastSyncedAt
                            ? new Date(device.lastSyncedAt).toLocaleString()
                            : "Not synced"}
                        </TableCell>
                      </TableRow>

                      {/* Expanded camera detail */}
                      {isExpanded && cameras.length > 0 && (
                        <TableRow className="bg-muted/20 border-b border-border">
                          <TableCell colSpan={9} className="p-4 pl-20">
                            <div className="space-y-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Camera Channels ({cameras.length})
                              </p>
                              <div className="rounded-lg border border-border bg-card overflow-hidden">
                                <Table>
                                  <TableHeader className="bg-muted/40">
                                    <TableRow className="text-xs">
                                      <TableHead>Status</TableHead>
                                      <TableHead>Channel Name</TableHead>
                                      <TableHead>Channel Code</TableHead>
                                      <TableHead>Seq</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {cameras.map((cam, idx) => {
                                      const camOnline = cam.status === "online" || cam.status === "1";
                                      return (
                                        <TableRow key={cam.channelCode || idx} className="text-xs">
                                          <TableCell>
                                            <span
                                              className={`inline-flex h-2 w-2 rounded-full ${
                                                camOnline ? "bg-emerald-500" : "bg-red-500"
                                              }`}
                                            />
                                          </TableCell>
                                          <TableCell className="font-medium">
                                            {cam.channelName || cam.name || "—"}
                                          </TableCell>
                                          <TableCell className="font-mono text-muted-foreground">
                                            {cam.channelCode || "—"}
                                          </TableCell>
                                          <TableCell className="text-muted-foreground">
                                            {cam.channelSeq ?? cam.seq ?? "—"}
                                          </TableCell>
                                        </TableRow>
                                      );
                                    })}
                                  </TableBody>
                                </Table>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </div>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
