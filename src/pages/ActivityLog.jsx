import { useState, useEffect, useMemo, useCallback } from "react";
import {
  Activity,
  RefreshCw,
  Search,
  Download,
  Filter,
  Clock,
  Radio,
  Users,
  ShieldCheck,
  UserCheck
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
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";

const METHOD_COLORS = {
  POST:   "bg-emerald-600 text-white",
  PUT:    "bg-blue-600 text-white",
  PATCH:  "bg-amber-600 text-white",
  DELETE: "bg-red-600 text-white",
  GET:    "bg-slate-500 text-white"
};

function statusColor(code) {
  if (!code) return "bg-muted text-muted-foreground";
  if (code >= 200 && code < 300) return "bg-emerald-600 text-white";
  if (code >= 400 && code < 500) return "bg-amber-600 text-white";
  if (code >= 500) return "bg-red-600 text-white";
  return "bg-muted text-muted-foreground";
}

function exportCSV(rows) {
  const headers = ["Timestamp", "Method", "Action/Path", "Description", "Status", "User", "IP Address", "Duration (ms)"];
  const lines = rows.map((r) => [
    r.created_date || r.timestamp || "",
    r.method || "",
    r.action || r.path || "",
    r.description || "",
    r.status_code || "",
    r.user_email || r.user || "",
    r.ip_address || r.ip || "",
    r.duration_ms ?? ""
  ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));

  const csv = [headers.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `activity-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ActivityLog() {
  const { toast } = useToast();

  const [logs, setLogs] = useState([]);
  const [onlineOperators, setOnlineOperators] = useState([]);
  const [loadingOperators, setLoadingOperators] = useState(true);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [userFilter, setUserFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [lastRefreshed, setLastRefreshed] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [logsData, opsData] = await Promise.allSettled([
        dssApi.getActivityLog(500, "", fromDate, toDate),
        dssApi.getOnlineUsers()
      ]);

      if (logsData.status === "fulfilled") {
        setLogs(logsData.value.logs || logsData.value || []);
      }
      if (opsData.status === "fulfilled") {
        setOnlineOperators(opsData.value.users || []);
      }
      setLastRefreshed(new Date());
    } catch (err) {
      toast({
        title: "Failed to load activity log",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setLoading(false);
      setLoadingOperators(false);
    }
  }, [toast, fromDate, toDate]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000);
    return () => clearInterval(interval);
  }, [loadData]);

  const uniqueUsers = useMemo(() => {
    const users = [...new Set(logs.map((l) => l.user_email || l.user).filter(Boolean))];
    return users.sort();
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (methodFilter !== "ALL" && log.method !== methodFilter) return false;
      if (userFilter !== "ALL" && (log.user_email || log.user) !== userFilter) return false;
      if (q) {
        const path = (log.path || "").toLowerCase();
        const action = (log.action || "").toLowerCase();
        const desc = (log.description || "").toLowerCase();
        const user = (log.user_email || log.user || "").toLowerCase();
        const ip = (log.ip_address || log.ip || "").toLowerCase();
        if (!path.includes(q) && !action.includes(q) && !desc.includes(q) && !user.includes(q) && !ip.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, methodFilter, userFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-white shadow-md">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Platform Activity &amp; Shift Presence
                <span className="text-xs px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-600 font-semibold border border-violet-500/20">
                  LIVE AUDIT
                </span>
              </h1>
              <p className="text-sm text-muted-foreground">
                Real-time tracking of every action by anyone logged onto the platform &amp; active DSS operators
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {lastRefreshed && (
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {lastRefreshed.toLocaleTimeString()}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportCSV(filtered)}
            disabled={filtered.length === 0}
            className="gap-2"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Live Presence Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="md:col-span-3 bg-card border-border shadow-sm">
          <CardHeader className="p-4 pb-2">
            <CardTitle className="text-xs uppercase tracking-wider font-semibold text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-500 animate-pulse" />
                Live DSS SOC Shift Operators ({onlineOperators.length} Online)
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">Workstations &amp; Desks Active</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            {loadingOperators ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Querying DSS user sessions...
              </div>
            ) : onlineOperators.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">No active DSS workstation sessions detected.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 py-1">
                {onlineOperators.map((op) => (
                  <Badge
                    key={op.id}
                    variant="outline"
                    className="bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-medium text-xs px-2.5 py-1 flex items-center gap-1.5 shadow-sm"
                  >
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                    {op.userName}
                    <span className="text-[10px] text-muted-foreground font-mono">#{op.id}</span>
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-card border-border shadow-sm">
          <CardHeader className="p-4 pb-1">
            <CardTitle className="text-xs uppercase tracking-wider font-semibold text-muted-foreground flex items-center justify-between">
              Platform Users
              <Users className="h-4 w-4 text-violet-500" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-1">
            <div className="text-2xl font-bold tracking-tight text-foreground">{uniqueUsers.length}</div>
            <p className="text-[11px] text-muted-foreground">Active platform accounts</p>
          </CardContent>
        </Card>
      </div>

      {/* Filter Bar */}
      <div className="bg-card p-4 rounded-xl border border-border shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search action, path, user, IP…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-background"
            />
          </div>

          {/* Method filter */}
          <Select value={methodFilter} onValueChange={setMethodFilter}>
            <SelectTrigger className="w-32 bg-background">
              <Filter className="h-4 w-4 mr-1 text-muted-foreground" />
              <SelectValue placeholder="Method" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Methods</SelectItem>
              {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* User filter */}
          <Select value={userFilter} onValueChange={setUserFilter}>
            <SelectTrigger className="w-48 bg-background">
              <SelectValue placeholder="All Users" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Users</SelectItem>
              {uniqueUsers.map((u) => (
                <SelectItem key={u} value={u}>{u}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* From date */}
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-40 bg-background text-sm"
            title="From date"
          />
          {/* To date */}
          <Input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-40 bg-background text-sm"
            title="To date"
          />

          <span className="text-xs text-muted-foreground ml-auto">
            {filtered.length} / {logs.length} entries
          </span>
        </div>
      </div>

      {/* Activity Table */}
      <Card className="overflow-hidden border-border shadow-sm">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="min-w-[160px]">Timestamp</TableHead>
                <TableHead className="w-20 text-center">Method</TableHead>
                <TableHead className="min-w-[240px]">Action &amp; Description</TableHead>
                <TableHead className="w-20 text-center">Status</TableHead>
                <TableHead className="min-w-[160px]">Actor / User</TableHead>
                <TableHead className="w-32">IP Address</TableHead>
                <TableHead className="w-24 text-right">Duration</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="h-6 w-6 animate-spin text-primary" />
                      <p className="text-sm">Loading activity log…</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                    No activity entries found matching your filters.
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((log, idx) => {
                  const method = log.method || "";
                  const statusCode = log.status_code;
                  const ts = log.created_date || log.timestamp;
                  return (
                    <TableRow key={log.id || idx} className="hover:bg-muted/40 text-sm">
                      <TableCell className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                        {ts ? new Date(ts).toLocaleString() : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge
                          className={`text-[11px] font-semibold px-2 ${
                            METHOD_COLORS[method] || "bg-muted text-muted-foreground"
                          }`}
                        >
                          {method || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-foreground">
                        {log.action ? (
                          <div className="font-semibold text-foreground flex items-center gap-1.5">
                            <span className="font-mono text-[11px] text-violet-600 dark:text-violet-400 bg-violet-500/10 px-1.5 py-0.5 rounded">
                              {log.action}
                            </span>
                          </div>
                        ) : null}
                        <div className="font-mono text-[11px] text-muted-foreground break-all max-w-[340px] truncate">
                          {log.description || log.path || "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge className={`text-[11px] font-mono ${statusColor(statusCode)}`}>
                          {statusCode || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs truncate max-w-[180px]">
                        {log.user_email || log.user ? (
                          <span className="font-medium text-foreground">{log.user_email || log.user}</span>
                        ) : (
                          <span className="text-muted-foreground italic">system</span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {log.ip_address || log.ip || "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {log.duration_ms != null ? `${log.duration_ms}ms` : "—"}
                      </TableCell>
                    </TableRow>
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
