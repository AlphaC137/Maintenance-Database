import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle
} from 'lucide-react';
import { lytehouseApi } from '@/api/lytehouseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';

const REFRESH_MS = 60_000;
const PAGE_SIZE = 100;

function StatusBadge({ status }) {
  const offline = status === 'Offline';
  return (
    <Badge
      className={
        offline
          ? 'gap-1 border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
          : 'gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
      }
    >
      {offline ? <WifiOff className="h-3 w-3" /> : <Wifi className="h-3 w-3" />}
      {status}
    </Badge>
  );
}

export default function LytehouseHealth() {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState('offline');
  const [query, setQuery] = useState('');
  const [siteFilter, setSiteFilter] = useState('ALL');
  const [visible, setVisible] = useState(PAGE_SIZE);

  const load = useCallback(async (force = false) => {
    try {
      force ? setRefreshing(true) : setLoading(true);
      const result = await lytehouseApi.getCameraHealth(force);
      setData(result);
      if (result.stale) {
        toast({
          title: 'Showing cached data',
          description: result.warning || 'Lytehouse did not answer; last good snapshot retained.',
          variant: 'destructive'
        });
      }
    } catch (err) {
      toast({
        title: 'Could not load Lytehouse camera health',
        description: err.message,
        variant: 'destructive'
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
    const timer = setInterval(() => load(true), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => setVisible(PAGE_SIZE), [status, query, siteFilter]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const base = status === 'offline' ? data.offline : status === 'online' ? data.online : [...data.offline, ...data.online];
    const q = query.trim().toLowerCase();
    return base.filter((cam) => {
      if (siteFilter !== 'ALL' && cam.site_id !== siteFilter) return false;
      if (!q) return true;
      return (
        cam.name?.toLowerCase().includes(q) ||
        cam.site_name?.toLowerCase().includes(q) ||
        cam.ip?.toLowerCase().includes(q) ||
        cam.processing?.toLowerCase().includes(q)
      );
    });
  }, [data, status, query, siteFilter]);

  const offlinePct = data?.offline_percentage || 0;
  const onlinePct = Number((100 - offlinePct).toFixed(2));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-600 text-white shadow-md">
            <Camera className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
              Lytehouse Camera Health
              <Badge variant="outline" className="gap-1 text-[10px] uppercase tracking-wide">
                <ShieldCheck className="h-3 w-3" /> MCP read-only
              </Badge>
            </h1>
            <p className="text-sm text-muted-foreground">
              Live camera state from the Lytehouse MCP server · refreshes every 60 seconds
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {data?.generated_at && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              {new Date(data.generated_at).toLocaleTimeString()}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={refreshing || loading} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="p-3 pb-1">
            <CardTitle className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              Total cameras <Camera className="h-3.5 w-3.5" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">{data ? data.total_cameras.toLocaleString() : '—'}</div>
            <p className="text-[11px] text-muted-foreground">Across {data?.site_count ?? '—'} sites</p>
          </CardContent>
        </Card>

        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="flex items-center justify-between text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Online <CheckCircle2 className="h-3.5 w-3.5" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {data ? data.online_count.toLocaleString() : '—'}
            </div>
            <p className="text-[11px] text-emerald-600/70">{onlinePct}% of fleet</p>
          </CardContent>
        </Card>

        <Card className="border-red-500/30 bg-red-500/5">
          <CardHeader className="p-3 pb-1">
            <CardTitle className="flex items-center justify-between text-xs font-medium text-red-600 dark:text-red-400">
              Offline <XCircle className="h-3.5 w-3.5" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight text-red-600 dark:text-red-400">
              {data ? data.offline_count.toLocaleString() : '—'}
            </div>
            <p className="text-[11px] text-red-600/70">{offlinePct}% of fleet</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 pb-1">
            <CardTitle className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              Sites affected <MapPin className="h-3.5 w-3.5" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            <div className="text-2xl font-bold tracking-tight">
              {data ? data.sites.filter((s) => s.offline > 0).length.toLocaleString() : '—'}
            </div>
            <p className="text-[11px] text-muted-foreground">With at least one offline camera</p>
          </CardContent>
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-2 flex items-center justify-between text-xs font-medium">
          <span className="text-emerald-600 dark:text-emerald-400">{onlinePct}% online</span>
          <span className="text-red-600 dark:text-red-400">{offlinePct}% offline</span>
        </div>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
          <div className="bg-emerald-500 transition-all" style={{ width: `${onlinePct}%` }} />
          <div className="bg-red-600 transition-all" style={{ width: `${offlinePct}%` }} />
        </div>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 border-b border-border p-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap gap-2">
            {[
              ['offline', 'Offline', WifiOff],
              ['online', 'Online', Wifi],
              ['all', 'All cameras', Camera]
            ].map(([value, label, Icon]) => (
              <Button
                key={value}
                size="sm"
                variant={status === value ? 'default' : 'outline'}
                onClick={() => setStatus(value)}
                className="gap-2"
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </Button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search camera, site, stream…"
                className="w-full pl-8 sm:w-64"
              />
            </div>
            <select
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All sites</option>
              {data?.sites.map((site) => (
                <option key={site.site_id || site.site_name} value={site.site_id}>
                  {site.site_name} ({site.offline} offline)
                </option>
              ))}
            </select>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
              <RefreshCw className="h-4 w-4 animate-spin" /> Reading Lytehouse through MCP…
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <AlertTriangle className="h-5 w-5" />
              No cameras match these filters.
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Site</TableHead>
                    <TableHead>Camera</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Processing</TableHead>
                    <TableHead>Stream</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, visible).map((cam) => (
                    <TableRow key={cam.id}>
                      <TableCell className="font-medium">{cam.site_name || 'Unknown site'}</TableCell>
                      <TableCell>{cam.name}</TableCell>
                      <TableCell><StatusBadge status={cam.status} /></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{cam.processing || '—'}</TableCell>
                      <TableCell className="max-w-[300px] truncate font-mono text-[11px] text-muted-foreground" title={cam.ip}>
                        {cam.ip || '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {filtered.length > visible && (
                <div className="border-t border-border p-3 text-center">
                  <Button variant="ghost" size="sm" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                    Show more ({filtered.length - visible} remaining)
                  </Button>
                </div>
              )}
              <div className="border-t border-border p-3 text-xs text-muted-foreground">
                Showing {Math.min(visible, filtered.length)} of {filtered.length.toLocaleString()} cameras ·
                {' '}Source: {data?.source || 'Lytehouse MCP server'} · Credentials hidden
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
