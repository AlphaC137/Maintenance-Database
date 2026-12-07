import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  ShieldX,
  RefreshCw,
  Search,
  Radio,
  Camera,
  Layers,
  ChevronDown,
  ChevronRight,
  Filter,
  CheckSquare,
  Square,
  AlertCircle,
  ExternalLink,
  Wifi,
  WifiOff,
  Flame,
  CheckCircle2,
  Clock,
  Settings2
} from "lucide-react";
import { dssApi } from "@/api/dssClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";

export default function ControlRoom() {
  const { user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sites, setSites] = useState([]);
  const [kpis, setKpis] = useState({
    totalSites: 0,
    totalPlans: 0,
    armedSites: 0,
    disarmedSites: 0,
    partialSites: 0,
    noPlansSites: 0
  });
  const [health, setHealth] = useState(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [expandedSite, setExpandedSite] = useState(null);

  // Selection for Batch Actions
  const [selectedCodes, setSelectedCodes] = useState(new Set());

  // Confirm Dialog State
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    action: null, // 'arm' | 'disarm' | 'batch-arm' | 'batch-disarm'
    target: null, // site object or null for batch
    loading: false
  });

  // Action Loading tracking per site or plan
  const [actionLoading, setActionLoading] = useState({});

  const loadData = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);

    try {
      const [healthRes, dataRes] = await Promise.allSettled([
        dssApi.getHealth(),
        dssApi.getSites(force)
      ]);

      if (healthRes.status === "fulfilled") {
        setHealth(healthRes.value);
      } else {
        setHealth({ status: "disconnected", error: healthRes.reason?.message });
      }

      if (dataRes.status === "fulfilled") {
        setSites(dataRes.value.sites || []);
        if (dataRes.value.kpis) {
          setKpis(dataRes.value.kpis);
        }
      } else {
        toast({
          title: "Failed to load DSS sites",
          description: dataRes.reason?.message || "Could not connect to backend DSS service",
          variant: "destructive"
        });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Filtered sites
  const filteredSites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((site) => {
      // Status filter
      if (statusFilter !== "ALL" && site.armStatus !== statusFilter) {
        return false;
      }
      // Search filter
      if (q) {
        const matchName = site.name.toLowerCase().includes(q);
        const matchCode = (site.deviceCode || "").toLowerCase().includes(q);
        const matchIp = (site.ip || "").toLowerCase().includes(q);
        const matchPlan = site.plans?.some((p) => p.name.toLowerCase().includes(q));
        if (!matchName && !matchCode && !matchIp && !matchPlan) return false;
      }
      return true;
    });
  }, [sites, search, statusFilter]);

  // Toggle selection
  const toggleSelect = (code) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const selectAllFiltered = () => {
    if (selectedCodes.size === filteredSites.length && filteredSites.length > 0) {
      setSelectedCodes(new Set());
    } else {
      setSelectedCodes(new Set(filteredSites.map((s) => s.deviceCode).filter(Boolean)));
    }
  };

  // Execute Arm / Disarm
  const handleExecuteAction = async () => {
    const { action, target } = confirmDialog;
    setConfirmDialog((prev) => ({ ...prev, loading: true }));

    const userEmail = user?.email || "soc-operator@stallion.co.za";

    try {
      if (action === "arm" && target) {
        setActionLoading((prev) => ({ ...prev, [target.deviceCode]: "arm" }));
        const res = await dssApi.armSite(target.deviceCode, userEmail);

        let desc = "";
        if (res.updatedPlans && res.updatedPlans.length > 0) {
          desc = `${target.name}: ${res.updatedPlans.length} event config(s) switched to 24/7 All-Period Template.`;
        } else if (res.alreadyArmed && res.alreadyArmed.length > 0) {
          desc = `${target.name} is already armed (${res.alreadyArmed.length} event config(s) active 24/7).`;
        } else if (res.message) {
          desc = res.message;
        } else {
          desc = `${target.name} switched to 24/7 All-Period Template.`;
        }

        toast({
          title: "Site Armed Successfully",
          description: desc,
          className: "bg-emerald-600 text-white"
        });
        await loadData(false);
      } else if (action === "disarm" && target) {
        setActionLoading((prev) => ({ ...prev, [target.deviceCode]: "disarm" }));
        const res = await dssApi.disarmSite(target.deviceCode, userEmail);

        let desc = "";
        if (res.updatedPlans && res.updatedPlans.length > 0) {
          desc = `${target.name}: ${res.updatedPlans.length} event config(s) switched to After Hours & WeekEn Template.`;
        } else if (res.alreadyDisarmed && res.alreadyDisarmed.length > 0) {
          desc = `${target.name} is already disarmed (${res.alreadyDisarmed.length} event config(s) active on After Hours & WeekEn).`;
        } else if (res.message) {
          desc = res.message;
        } else {
          desc = `${target.name} switched to After Hours & WeekEn Template.`;
        }

        toast({
          title: "Site Disarmed Successfully",
          description: desc,
          className: "bg-blue-600 text-white"
        });
        await loadData(false);
      } else if (action === "batch-arm") {
        const codes = Array.from(selectedCodes);
        const res = await dssApi.batchArmSites(codes, userEmail);
        toast({
          title: "Batch Arm Completed",
          description: `Armed ${res.count} site(s) to 24/7 All-Period Template.`,
          className: "bg-emerald-600 text-white"
        });
        setSelectedCodes(new Set());
        await loadData(false);
      } else if (action === "batch-disarm") {
        const codes = Array.from(selectedCodes);
        const res = await dssApi.batchDisarmSites(codes, userEmail);
        toast({
          title: "Batch Disarm Completed",
          description: `Disarmed ${res.count} site(s) to After Hours & WeekEn Template.`,
          className: "bg-blue-600 text-white"
        });
        setSelectedCodes(new Set());
        await loadData(false);
      }
    } catch (err) {
      toast({
        title: "Operation Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setActionLoading({});
      setConfirmDialog({ open: false, action: null, target: null, loading: false });
    }
  };

  // Single plan arm/disarm
  const handlePlanAction = async (planId, action) => {
    setActionLoading((prev) => ({ ...prev, [planId]: action }));
    try {
      if (action === "arm") {
        await dssApi.armPlan(planId);
        toast({
          title: "Event Config Armed",
          description: `Plan #${planId} updated to All-Period Template (ID 1).`,
          className: "bg-emerald-600 text-white"
        });
      } else {
        await dssApi.disarmPlan(planId);
        toast({
          title: "Event Config Disarmed",
          description: `Plan #${planId} updated to After Hours & WeekEn Template (ID 4).`,
          className: "bg-blue-600 text-white"
        });
      }
      await loadData(false);
    } catch (err) {
      toast({
        title: "Plan Update Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setActionLoading((prev) => {
        const next = { ...prev };
        delete next[planId];
        return next;
      });
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case "ARMED":
        return (
          <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5" /> Armed (24/7)
          </Badge>
        );
      case "DISARMED":
        return (
          <Badge className="bg-blue-600 hover:bg-blue-700 text-white font-medium flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> Disarmed (After-Hours)
          </Badge>
        );
      case "PARTIAL":
        return (
          <Badge className="bg-amber-600 hover:bg-amber-700 text-white font-medium flex items-center gap-1">
            <AlertCircle className="h-3.5 w-3.5" /> Partial
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-muted-foreground">
            No Event Configs
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600 text-white shadow-md">
              <Radio className="h-5 w-5 animate-pulse" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Central Control Room
                <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 font-semibold border border-red-500/20">
                  LIVE SOC
                </span>
              </h1>
              <p className="text-sm text-muted-foreground">
                Unified Dahua DSS Command Platform & 24/7 Arming Orchestrator
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Health Pill */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs">
            {health?.status === "connected" ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  DSS Connected ({health.host})
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                <span className="font-medium text-red-500">DSS Disconnected</span>
              </>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh State
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Total DSS Sites
              <Layers className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.totalSites}</div>
            <p className="text-[11px] text-muted-foreground">Fleet Recorders</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              Event Configs
              <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{kpis.totalPlans}</div>
            <p className="text-[11px] text-muted-foreground">Alarm Plans Active</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/20 bg-emerald-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center justify-between">
              Armed (24/7)
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tracking-tight">
              {kpis.armedSites}
            </div>
            <p className="text-[11px] text-emerald-600/70">All-Period Active</p>
          </CardContent>
        </Card>

        <Card className="border-blue-500/20 bg-blue-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-blue-600 dark:text-blue-400 font-medium flex items-center justify-between">
              Disarmed (After-Hours)
              <Clock className="h-3.5 w-3.5 text-blue-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 tracking-tight">
              {kpis.disarmedSites}
            </div>
            <p className="text-[11px] text-blue-600/70">Scheduled Standard</p>
          </CardContent>
        </Card>

        <Card className="border-amber-500/20 bg-amber-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-amber-600 dark:text-amber-400 font-medium flex items-center justify-between">
              Partially Armed
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 tracking-tight">
              {kpis.partialSites}
            </div>
            <p className="text-[11px] text-amber-600/70">Mixed Template State</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="text-xs text-muted-foreground font-medium flex items-center justify-between">
              No Event Plans
              <ShieldX className="h-3.5 w-3.5 text-muted-foreground" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight text-muted-foreground">{kpis.noPlansSites}</div>
            <p className="text-[11px] text-muted-foreground">Unconfigured Sites</p>
          </CardContent>
        </Card>
      </div>

      {/* Control Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-card p-4 rounded-xl border border-border shadow-sm">
        <div className="flex flex-1 flex-col sm:flex-row items-center gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search site, IP, or plan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-background"
            />
          </div>

          {/* Status Filter Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            {["ALL", "ARMED", "DISARMED", "PARTIAL"].map((st) => (
              <Button
                key={st}
                size="sm"
                variant={statusFilter === st ? "default" : "outline"}
                onClick={() => setStatusFilter(st)}
                className="text-xs h-9 capitalize"
              >
                {st.toLowerCase()}
              </Button>
            ))}
          </div>
        </div>

        {/* Batch Actions Toolbar */}
        {selectedCodes.size > 0 && (
          <div className="flex items-center gap-2 pt-2 lg:pt-0 border-t lg:border-t-0 border-border">
            <span className="text-xs font-semibold text-muted-foreground px-2">
              {selectedCodes.size} Selected
            </span>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 h-9"
              onClick={() => setConfirmDialog({ open: true, action: "batch-arm", target: null, loading: false })}
            >
              <ShieldCheck className="h-4 w-4" /> Batch Arm (24/7)
            </Button>
            <Button
              size="sm"
              className="bg-blue-600 hover:bg-blue-700 text-white gap-1.5 h-9"
              onClick={() => setConfirmDialog({ open: true, action: "batch-disarm", target: null, loading: false })}
            >
              <Clock className="h-4 w-4" /> Batch Disarm (After-Hours)
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedCodes(new Set())}
              className="h-9 text-xs"
            >
              Clear
            </Button>
          </div>
        )}
      </div>

      {/* Sites Table */}
      <Card className="overflow-hidden border-border shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-12 text-center">
                  <Checkbox
                    checked={
                      selectedCodes.size > 0 &&
                      selectedCodes.size === filteredSites.length &&
                      filteredSites.length > 0
                    }
                    onCheckedChange={selectAllFiltered}
                    aria-label="Select all"
                  />
                </TableHead>
                <TableHead className="w-10"></TableHead>
                <TableHead className="min-w-[220px]">Site Name & IP</TableHead>
                <TableHead className="w-24 text-center">Cameras</TableHead>
                <TableHead className="w-28 text-center">Event Configs</TableHead>
                <TableHead className="w-40 text-center">Arm Status</TableHead>
                <TableHead className="min-w-[220px] text-right">Arming Controls</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="h-6 w-6 animate-spin text-primary" />
                      <p className="text-sm">Querying DSS fleet and alarm templates...</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredSites.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    No sites found matching criteria.
                  </TableCell>
                </TableRow>
              ) : (
                filteredSites.map((site) => {
                  const isExpanded = expandedSite === site.deviceCode;
                  const isSelected = selectedCodes.has(site.deviceCode);
                  const isArmLoading = actionLoading[site.deviceCode] === "arm";
                  const isDisarmLoading = actionLoading[site.deviceCode] === "disarm";

                  return (
                    <div key={site.deviceCode} className="contents">
                      <TableRow
                        className={`transition-colors hover:bg-muted/40 ${
                          isSelected ? "bg-muted/30" : ""
                        }`}
                      >
                        {/* Select Checkbox */}
                        <TableCell className="text-center">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(site.deviceCode)}
                            aria-label={`Select ${site.name}`}
                          />
                        </TableCell>

                        {/* Expand Accordion Trigger */}
                        <TableCell className="text-center p-0">
                          {site.plans?.length > 0 && (
                            <button
                              onClick={() => setExpandedSite(isExpanded ? null : site.deviceCode)}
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

                        {/* Site Name, IP & Status */}
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground text-sm">
                              {site.name}
                            </span>
                            {site.online ? (
                              <span title="DSS Online">
                                <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                              </span>
                            ) : (
                              <span title="DSS Offline">
                                <WifiOff className="h-3.5 w-3.5 text-muted-foreground/60" />
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>ID: {site.deviceCode}</span>
                            {site.ip && (
                              <>
                                <span>•</span>
                                <span className="font-mono text-[11px]">{site.ip}</span>
                              </>
                            )}
                          </div>
                        </TableCell>

                        {/* Camera Count */}
                        <TableCell className="text-center font-medium text-sm">
                          <div className="inline-flex items-center gap-1">
                            <Camera className="h-3.5 w-3.5 text-muted-foreground" />
                            {site.channelCount || 0}
                          </div>
                        </TableCell>

                        {/* Plan Count */}
                        <TableCell className="text-center font-medium text-sm">
                          <Badge variant="secondary" className="font-mono text-xs">
                            {site.planCount || 0} plans
                          </Badge>
                        </TableCell>

                        {/* Arm Status Badge */}
                        <TableCell className="text-center">
                          {getStatusBadge(site.armStatus)}
                        </TableCell>

                        {/* Action Buttons */}
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {/* ARM BUTTON */}
                            <Button
                              size="sm"
                              disabled={isArmLoading || isDisarmLoading || site.planCount === 0 || site.armStatus === "ARMED"}
                              onClick={() =>
                                setConfirmDialog({
                                  open: true,
                                  action: "arm",
                                  target: site,
                                  loading: false
                                })
                              }
                              className={`gap-1.5 h-8 text-xs font-semibold ${
                                site.armStatus === "ARMED"
                                  ? "opacity-40 cursor-not-allowed"
                                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
                              }`}
                            >
                              {isArmLoading ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <ShieldCheck className="h-3.5 w-3.5" />
                              )}
                              Arm (24/7)
                            </Button>

                            {/* DISARM BUTTON */}
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isArmLoading || isDisarmLoading || site.planCount === 0 || site.armStatus === "DISARMED"}
                              onClick={() =>
                                setConfirmDialog({
                                  open: true,
                                  action: "disarm",
                                  target: site,
                                  loading: false
                                })
                              }
                              className={`gap-1.5 h-8 text-xs font-semibold ${
                                site.armStatus === "DISARMED"
                                  ? "opacity-40 cursor-not-allowed"
                                  : "border-blue-600 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                              }`}
                            >
                              {isDisarmLoading ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Clock className="h-3.5 w-3.5" />
                              )}
                              Disarm (After-Hours)
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>

                      {/* Expanded Sub-table for Individual Plans */}
                      {isExpanded && site.plans?.length > 0 && (
                        <TableRow className="bg-muted/20 border-b border-border">
                          <TableCell colSpan={7} className="p-4 pl-14">
                            <div className="space-y-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Linked Alarm Plans & Event Configurations ({site.plans.length})
                              </p>
                              <div className="rounded-lg border border-border bg-card overflow-hidden">
                                <Table>
                                  <TableHeader className="bg-muted/40">
                                    <TableRow className="text-xs">
                                      <TableHead>Plan ID</TableHead>
                                      <TableHead>Event Type / Name</TableHead>
                                      <TableHead>Current Time Template</TableHead>
                                      <TableHead>Channels</TableHead>
                                      <TableHead className="text-right">Plan Control</TableHead>
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {site.plans.map((p) => {
                                      const pLoading = !!actionLoading[p.id];
                                      const isPlanArmed = p.timeTemplateId === "1";
                                      return (
                                        <TableRow key={p.id} className="text-xs">
                                          <TableCell className="font-mono text-muted-foreground">
                                            #{p.id}
                                          </TableCell>
                                          <TableCell>
                                            <div className="font-medium text-foreground">{p.name}</div>
                                            <div className="text-[11px] text-muted-foreground">
                                              {p.alarmTypeName} (Type #{p.alarmTypeId})
                                            </div>
                                          </TableCell>
                                          <TableCell>
                                            <Badge
                                              variant={isPlanArmed ? "default" : "secondary"}
                                              className={
                                                isPlanArmed
                                                  ? "bg-emerald-600 text-white text-[11px]"
                                                  : "bg-blue-500/10 text-blue-600 border border-blue-500/20 text-[11px]"
                                              }
                                            >
                                              {p.timeTemplateName || (isPlanArmed ? "All-Period Template" : "After Hours & WeekEn")}
                                            </Badge>
                                          </TableCell>
                                          <TableCell>{p.sourceCount} channels</TableCell>
                                          <TableCell className="text-right">
                                            <div className="inline-flex gap-1.5">
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={pLoading || isPlanArmed}
                                                onClick={() => handlePlanAction(p.id, "arm")}
                                                className="h-7 px-2 text-[11px] text-emerald-600 border-emerald-600/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                              >
                                                Arm (24/7)
                                              </Button>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={pLoading || !isPlanArmed}
                                                onClick={() => handlePlanAction(p.id, "disarm")}
                                                className="h-7 px-2 text-[11px] text-blue-600 border-blue-600/30 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                              >
                                                Disarm (AH)
                                              </Button>
                                            </div>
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

      {/* Confirmation Dialog */}
      <Dialog
        open={confirmDialog.open}
        onOpenChange={(open) => !confirmDialog.loading && setConfirmDialog((p) => ({ ...p, open }))}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {confirmDialog.action?.includes("arm") && !confirmDialog.action?.includes("disarm") ? (
                <>
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  Confirm 24/7 Site Arming
                </>
              ) : (
                <>
                  <Clock className="h-5 w-5 text-blue-600" />
                  Confirm After-Hours Disarming
                </>
              )}
            </DialogTitle>
            <DialogDescription className="pt-2 text-sm">
              {confirmDialog.action === "arm" && (
                <>
                  Are you sure you want to <strong>Arm</strong>{" "}
                  <span className="text-foreground font-semibold">
                    {confirmDialog.target?.name}
                  </span>
                  ? This will immediately switch all{" "}
                  <strong>{confirmDialog.target?.planCount}</strong> event configurations to the{" "}
                  <strong>&quot;All-Period Template&quot;</strong> (24/7 continuous monitoring).
                </>
              )}
              {confirmDialog.action === "disarm" && (
                <>
                  Are you sure you want to <strong>Disarm</strong>{" "}
                  <span className="text-foreground font-semibold">
                    {confirmDialog.target?.name}
                  </span>
                  ? This will switch all{" "}
                  <strong>{confirmDialog.target?.planCount}</strong> event configurations back to the standard{" "}
                  <strong>&quot;After Hours &amp; WeekEn&quot;</strong> template.
                </>
              )}
              {confirmDialog.action === "batch-arm" && (
                <>
                  Are you sure you want to <strong>Batch Arm {selectedCodes.size} sites</strong>?
                  All linked event configurations across these sites will be set to 24/7 All-Period
                  Template.
                </>
              )}
              {confirmDialog.action === "batch-disarm" && (
                <>
                  Are you sure you want to <strong>Batch Disarm {selectedCodes.size} sites</strong>?
                  All linked event configurations will return to After Hours &amp; WeekEn.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 mt-4">
            <Button
              variant="outline"
              disabled={confirmDialog.loading}
              onClick={() => setConfirmDialog({ open: false, action: null, target: null, loading: false })}
            >
              Cancel
            </Button>
            <Button
              disabled={confirmDialog.loading}
              onClick={handleExecuteAction}
              className={
                confirmDialog.action?.includes("arm") && !confirmDialog.action?.includes("disarm")
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-blue-600 hover:bg-blue-700 text-white"
              }
            >
              {confirmDialog.loading && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Action
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
