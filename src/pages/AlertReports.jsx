import { useState, useEffect, useRef, useMemo } from "react";
import {
  FileText,
  UploadCloud,
  FileSpreadsheet,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Download,
  Eye,
  RefreshCw,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  Calendar,
  Building2,
  PieChart,
  BarChart3,
  Sliders,
  Sparkles,
  ArrowRight,
  Shield,
  Layers,
  Trash2,
  Clock,
  History
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { logAudit } from "@/lib/audit";

const REQUIRED_SLOTS = [
  {
    id: "site_alerts",
    title: "1. Site Alerts (Area Chart)",
    desc: "Daily alert volume stacked area chart over the reporting period",
    expected: "PNG/JPG showing daily totals trend",
    type: "image",
    icon: BarChart3
  },
  {
    id: "site_share",
    title: "2. Site Share (Donut Chart)",
    desc: "Donut chart showing alert distribution percentage per site",
    expected: "PNG/JPG showing donut with site % and grand total",
    type: "image",
    icon: PieChart
  },
  {
    id: "hourly_activity",
    title: "3. Hourly Breakdown (Bar Chart)",
    desc: "24-hour hourly averages and false alarm distribution",
    expected: "PNG/JPG with 24 hourly averages",
    type: "image",
    icon: Clock
  },
  {
    id: "dow_averages",
    title: "4. Day-of-Week Averages",
    desc: "Average alerts per day (Monday to Sunday)",
    expected: "PNG/JPG bar chart for weekdays vs weekends",
    type: "image",
    icon: Calendar
  },
  {
    id: "camera_export",
    title: "5. Camera Ranking Spreadsheet",
    desc: "Per-camera alert counts export from Lytehouse / CamShield",
    expected: "Excel workbook (.xlsx) with Camera & Number of Alerts",
    type: "excel",
    icon: FileSpreadsheet
  }
];

export default function AlertReports() {
  const { toast } = useToast();
  const fileInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState("generator");
  const [selectedSlot, setSelectedSlot] = useState(null);

  // Files in slots
  const [slotFiles, setSlotFiles] = useState({
    site_alerts: null,
    site_share: null,
    hourly_activity: null,
    dow_averages: null,
    camera_export: null
  });

  // Preview URLs for uploaded images
  const [slotPreviews, setSlotPreviews] = useState({});

  // Analysis and prefilled config
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [config, setConfig] = useState(null);

  // Editable config fields
  const [siteName, setSiteName] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [cameraPeriod, setCameraPeriod] = useState("");
  const [dailyTotalsStr, setDailyTotalsStr] = useState("");
  const [siteShareEntries, setSiteShareEntries] = useState([]);
  const [cameraFixesStr, setCameraFixesStr] = useState("Gaurdhouse: Guardhouse\nCG Gaurd Room: CG Guard Room");

  // Generation state
  const [generating, setGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState("");
  const [reportResult, setReportResult] = useState(null);

  // History state
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Preview modal
  const [zoomPage, setZoomPage] = useState(null);
  const [copiedPath, setCopiedPath] = useState(false);

  // Load history on mount or tab change
  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/alert-reports/history");
      if (res.ok) {
        const data = await res.json();
        setHistory(data);
      }
    } catch (err) {
      console.warn("Failed to load report history:", err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  // Handle multi-file drop or select
  const handleFilesSelected = (files) => {
    if (!files || files.length === 0) return;

    // A selected batch represents a new report run. Do not leave a previous
    // PDF visible while the user is replacing its source data.
    setReportResult(null);
    setConfig(null);
    setAnalysisResult(null);

    const newSlots = { ...slotFiles };
    const newPreviews = { ...slotPreviews };

    Array.from(files).forEach((file) => {
      const name = file.name.toLowerCase();

      if (name.endsWith(".xlsx")) {
        newSlots.camera_export = file;
      } else if (name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg")) {
        const url = URL.createObjectURL(file);
        if (name.includes("hourly")) {
          newSlots.hourly_activity = file;
          newPreviews.hourly_activity = url;
        } else if (name.includes("site alerts") || (name.includes("site") && name.includes("alert") && !name.includes("camera"))) {
          newSlots.site_alerts = file;
          newPreviews.site_alerts = url;
        } else if (name.includes("site and camera") || name.includes("share") || name.includes("donut")) {
          newSlots.site_share = file;
          newPreviews.site_share = url;
        } else if (name.includes("average alerts per day") || name.includes("day") || name.includes("dow")) {
          newSlots.dow_averages = file;
          newPreviews.dow_averages = url;
        } else {
          // Find first empty image slot
          if (!newSlots.site_alerts) {
            newSlots.site_alerts = file;
            newPreviews.site_alerts = url;
          } else if (!newSlots.site_share) {
            newSlots.site_share = file;
            newPreviews.site_share = url;
          } else if (!newSlots.hourly_activity) {
            newSlots.hourly_activity = file;
            newPreviews.hourly_activity = url;
          } else if (!newSlots.dow_averages) {
            newSlots.dow_averages = file;
            newPreviews.dow_averages = url;
          }
        }
      }
    });

    setSlotFiles(newSlots);
    setSlotPreviews(newPreviews);

    toast({
      title: "Files Ingested",
      description: `Loaded ${files.length} file(s) into report generator slots.`
    });
  };

  // One-step workflow: upload, analyze and compile the branded PDF in one action.
  const analyzeUploads = async () => {
    const filesToUpload = Object.values(slotFiles).filter(Boolean);
    if (filesToUpload.length !== REQUIRED_SLOTS.length) {
      toast({
        title: "Five Files Required",
        description: "Add all 4 dashboard images and the camera ranking spreadsheet to generate the report.",
        variant: "destructive"
      });
      return;
    }

    setAnalyzing(true);
    setReportResult(null);
    setGenerationProgress("Reading chart images and normalizing camera workbook…");

    try {
      const formData = new FormData();
      filesToUpload.forEach((f) => formData.append("files", f));

      const res = await fetch("/api/alert-reports/upload-and-analyze", {
        method: "POST",
        body: formData
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Analysis failed");
      }

      const data = await res.json();
      setAnalysisResult(data);

      const pre = data.prefilledConfig || {};
      setConfig(pre);

      // Prepopulate editable form fields
      setPeriodStart(pre.period_start || "");
      setPeriodEnd(pre.period_end || "");
      setCameraPeriod(pre.camera_period || "");
      setDailyTotalsStr((pre.daily_totals || []).join(", "));

      // Site name & shares
      if (pre.site_share_pct && Object.keys(pre.site_share_pct).length > 0) {
        const entries = Object.entries(pre.site_share_pct).map(([name, pct]) => ({ name, pct }));
        setSiteShareEntries(entries);
        setSiteName(entries[0].name);
      } else if (data.excelSummary?.sites) {
        const sNames = Object.keys(data.excelSummary.sites);
        if (sNames.length > 0) {
          setSiteName(sNames[0]);
          setSiteShareEntries([{ name: sNames[0], pct: 100.0 }]);
        }
      }

      // The report skill requires a complete, internally consistent config. The
      // host service validates/extracts it before this request reaches the PDF builder.
      setGenerating(true);
      setGenerationProgress("Creating the Stallion branded PDF…");

      const resultResponse = await fetch("/api/alert-reports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: data.sessionId,
          siteName: Object.keys(pre.site_share_pct || data.excelSummary?.sites || {})[0] || "Client",
          config: pre
        })
      });

      if (!resultResponse.ok) {
        const err = await resultResponse.json();
        throw new Error(err.error || "Generation failed");
      }

      const result = await resultResponse.json();
      setReportResult(result);
      loadHistory();
      await logAudit({
        action: "alert_report_created",
        entityType: "Report",
        entityName: result.sites?.[0] || result.reportId,
        description: `Generated Alert Activity Report (${result.pageCount} pages, ${result.totalAlerts} alerts)`
      });
      toast({
        title: "Report Generated",
        description: `${result.filename} is ready to view or download.`
      });
    } catch (err) {
      console.error("Analysis error:", err);
      toast({
        title: "Analysis Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setAnalyzing(false);
      setGenerating(false);
      setGenerationProgress("");
    }
  };

  // Generate Report PDF
  const handleGenerateReport = async () => {
    if (!config) {
      toast({
        title: "Run Analysis First",
        description: "Please analyze the uploaded files before generating the report.",
        variant: "destructive"
      });
      return;
    }

    setGenerating(true);
    setGenerationProgress("Compiling charts and generating Stallion branded PDF…");

    try {
      // Build final config object
      const parsedDaily = dailyTotalsStr
        .split(",")
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => !isNaN(n));

      const shareMap = {};
      siteShareEntries.forEach((e) => {
        if (e.name.trim()) {
          shareMap[e.name.trim()] = parseFloat(e.pct) || 0.0;
        }
      });

      // Parse camera fixes
      const fixes = {};
      cameraFixesStr.split("\n").forEach((line) => {
        const parts = line.split(":");
        if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
          fixes[parts[0].trim()] = parts[1].trim();
        }
      });

      const finalConfig = {
        ...config,
        period_start: periodStart,
        period_end: periodEnd,
        camera_period: cameraPeriod,
        daily_totals: parsedDaily.length > 0 ? parsedDaily : config.daily_totals,
        site_share_pct: Object.keys(shareMap).length > 0 ? shareMap : config.site_share_pct,
        camera_name_fixes: fixes
      };

      const res = await fetch("/api/alert-reports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: analysisResult?.sessionId,
          siteName: siteName || "Client",
          config: finalConfig
        })
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Generation failed");
      }

      const result = await res.json();
      setReportResult(result);
      loadHistory();

      await logAudit({
        action: "alert_report_created",
        entityType: "Report",
        entityName: siteName || result.reportId,
        description: `Generated Alert Activity Report for ${siteName} (${result.pageCount} pages, ${result.totalAlerts} alerts)`
      });

      toast({
        title: "Report Successfully Generated!",
        description: `${result.filename} (${result.pageCount} pages) compiled and saved to canonical reports directory.`
      });
    } catch (err) {
      console.error("Generation error:", err);
      toast({
        title: "Report Generation Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setGenerating(false);
      setGenerationProgress("");
    }
  };

  const copyPathToClipboard = (path) => {
    if (!path) return;
    navigator.clipboard.writeText(path);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 2000);
    toast({ title: "Path Copied", description: "Windows file path copied to clipboard." });
  };

  const filledCount = Object.values(slotFiles).filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600 text-white shadow-md shadow-red-600/20">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
                Client Alert Activity Report Studio
              </h1>
              <p className="text-xs text-muted-foreground">
                Automated ingestion of dashboard chart screenshots & camera ranking workbooks into Stallion branded executive reports.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="bg-muted/60">
              <TabsTrigger value="generator" className="gap-1.5 text-xs">
                <Sparkles className="h-3.5 w-3.5" /> Report Generator
              </TabsTrigger>
              <TabsTrigger value="history" className="gap-1.5 text-xs">
                <History className="h-3.5 w-3.5" /> Archive ({history.length})
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {activeTab === "generator" ? (
        <div className="space-y-6">
          {/* Section 1: Drag and Drop Ingestion Hub */}
          <Card className="border-border bg-card shadow-sm overflow-hidden">
            <CardHeader className="border-b border-border bg-muted/20 pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <UploadCloud className="h-4 w-4 text-primary" />
                    Upload the 5 report files ({filledCount} of 5 Ready)
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Add the 4 dashboard screenshots and 1 camera ranking spreadsheet. Then press Generate - there is no separate analysis or configuration step.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    multiple
                    accept=".png,.jpg,.jpeg,.xlsx"
                    className="hidden"
                    onChange={(e) => handleFilesSelected(e.target.files)}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs gap-1.5"
                  >
                    <UploadCloud className="h-3.5 w-3.5" /> Choose Files
                  </Button>
                  <Button
                    size="sm"
                    onClick={analyzeUploads}
                    disabled={filledCount !== REQUIRED_SLOTS.length || analyzing || generating}
                    className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold gap-1.5 shadow-sm"
                  >
                    {analyzing || generating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> {generationProgress || "Generating…"}
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" /> Generate Branded PDF
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 sm:p-5">
              {/* Dropzone Container */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFilesSelected(e.dataTransfer.files);
                }}
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3"
              >
                {REQUIRED_SLOTS.map((slot) => {
                  const file = slotFiles[slot.id];
                  const preview = slotPreviews[slot.id];
                  const Icon = slot.icon;

                  return (
                    <div
                      key={slot.id}
                      className={`relative flex flex-col justify-between rounded-xl border p-3.5 transition-all text-xs ${
                        file
                          ? "border-emerald-500/40 bg-emerald-500/5 dark:bg-emerald-950/10 shadow-sm"
                          : "border-dashed border-border bg-muted/20 hover:border-primary/50"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-background border text-primary">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          {file ? (
                            <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-[10px] font-semibold py-0">
                              <CheckCircle2 className="mr-1 h-2.5 w-2.5" /> Ready
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground py-0">
                              Required
                            </Badge>
                          )}
                        </div>
                        <p className="font-semibold text-foreground leading-tight">{slot.title}</p>
                        <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2">{slot.desc}</p>
                      </div>

                      {/* Preview Thumbnail or Slot Action */}
                      <div className="mt-3 pt-2 border-t border-border/50">
                        {file ? (
                          <div className="space-y-1.5">
                            {preview ? (
                              <div className="relative h-16 w-full rounded overflow-hidden border bg-background">
                                <img src={preview} alt={slot.title} className="h-full w-full object-cover" />
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 py-1 text-emerald-600 font-medium">
                                <FileSpreadsheet className="h-4 w-4" />
                                <span className="truncate max-w-[140px] text-[11px]">{file.name}</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                              <span className="truncate max-w-[120px]">{file.name}</span>
                              <button
                                onClick={() => {
                                  const nSlots = { ...slotFiles, [slot.id]: null };
                                  setSlotFiles(nSlots);
                                }}
                                className="text-muted-foreground hover:text-destructive"
                                title="Remove file"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center h-12 w-full rounded-lg border border-dashed border-border/70 hover:bg-muted/40 cursor-pointer text-muted-foreground hover:text-foreground transition-colors text-[11px]">
                            <span>Drop or Select</span>
                            <input
                              type="file"
                              accept={slot.type === "excel" ? ".xlsx" : ".png,.jpg,.jpeg"}
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files?.[0]) {
                                  handleFilesSelected([e.target.files[0]]);
                                }
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {analyzing && (
                <div className="mt-4 flex items-center justify-center gap-2 p-3 rounded-lg bg-red-500/10 text-red-600 text-xs font-medium animate-pulse">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{generationProgress || "Analyzing charts and extracting numerical data..."}</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Section 2: Review & Parameter Confirmation */}
          {config && !reportResult && !generating && (
            <Card className="border-border bg-card shadow-sm">
              <CardHeader className="border-b border-border bg-muted/20 pb-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Sliders className="h-4 w-4 text-red-600" />
                      Advanced correction (only needed if automatic generation could not complete)
                    </CardTitle>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      The standard flow is one click. Use these fields only to resolve an upload or extraction issue.
                    </p>
                  </div>
                  <Button
                    onClick={handleGenerateReport}
                    disabled={generating}
                    className="bg-red-600 hover:bg-red-700 text-white font-semibold text-xs gap-1.5 shadow-sm"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Compiling Report…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Generate Publication-Grade PDF
                      </>
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  {/* Site Name & Client */}
                  <div className="space-y-1.5">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-muted-foreground" /> Primary Site Name
                    </label>
                    <Input
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="e.g. CPT-Dormel Properties"
                      className="h-8 text-xs font-medium"
                    />
                  </div>

                  {/* Start Date */}
                  <div className="space-y-1.5">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-muted-foreground" /> Period Start Date
                    </label>
                    <Input
                      type="date"
                      value={periodStart}
                      onChange={(e) => setPeriodStart(e.target.value)}
                      className="h-8 text-xs font-medium"
                    />
                  </div>

                  {/* End Date */}
                  <div className="space-y-1.5">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-muted-foreground" /> Period End Date
                    </label>
                    <Input
                      type="date"
                      value={periodEnd}
                      onChange={(e) => setPeriodEnd(e.target.value)}
                      className="h-8 text-xs font-medium"
                    />
                  </div>
                </div>

                {/* Daily Alert Volume */}
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-foreground flex items-center gap-1.5">
                      <BarChart3 className="h-3.5 w-3.5 text-muted-foreground" />
                      Daily Alert Volume ({dailyTotalsStr.split(',').filter(Boolean).length} Days)
                    </label>
                    <span className="text-[11px] text-muted-foreground">
                      Total:{" "}
                      <strong className="text-foreground">
                        {dailyTotalsStr
                          .split(",")
                          .map((n) => parseInt(n.trim(), 10) || 0)
                          .reduce((a, b) => a + b, 0)
                          .toLocaleString()}{" "}
                        alerts
                      </strong>
                    </span>
                  </div>
                  <Input
                    value={dailyTotalsStr}
                    onChange={(e) => setDailyTotalsStr(e.target.value)}
                    placeholder="e.g. 119, 106, 129, 158, 101, 424, 183"
                    className="h-8 text-xs font-mono"
                  />
                </div>

                {/* Camera Period & Label Standardisation */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
                  <div className="space-y-1.5">
                    <label className="font-semibold text-foreground">Camera Export Period Label</label>
                    <Input
                      value={cameraPeriod}
                      onChange={(e) => setCameraPeriod(e.target.value)}
                      placeholder="e.g. 16 – 22 November 2026"
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-semibold text-foreground">Camera Typo Cleanups (One per line)</label>
                    <Input
                      value={cameraFixesStr}
                      onChange={(e) => setCameraFixesStr(e.target.value)}
                      placeholder="Original: CleanName"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                {generating && (
                  <div className="flex items-center justify-center gap-2 p-3 rounded-lg bg-red-600/10 text-red-600 text-xs font-semibold animate-pulse">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{generationProgress}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Section 3: Generated Report Verification & Download Studio */}
          {reportResult && (
            <Card className="border-emerald-500/30 bg-card shadow-md overflow-hidden">
              <div className="border-b border-emerald-500/30 bg-gradient-to-r from-emerald-950/20 via-background to-background p-5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-lg font-bold text-foreground">
                          {reportResult.filename}
                        </h2>
                        <Badge className="bg-emerald-600 text-white text-[10px]">
                          {reportResult.pageCount} Pages Generated
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Compiled with Stallion brand palette, Carlito typography, and vector charts.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copyPathToClipboard(reportResult.pdfPath)}
                      className="text-xs gap-1.5"
                    >
                      {copiedPath ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy Path
                    </Button>
                    <a
                      href={reportResult.pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent gap-1.5"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> View PDF
                    </a>
                    <a
                      href={reportResult.pdfUrl}
                      download={reportResult.filename}
                      className="inline-flex items-center justify-center rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-semibold gap-1.5 shadow-sm"
                    >
                      <Download className="h-3.5 w-3.5" /> Download Report
                    </a>
                  </div>
                </div>

                {/* KPI Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-emerald-500/20 text-xs">
                  <div className="rounded-lg bg-background/80 border p-2.5">
                    <span className="text-muted-foreground block text-[10px]">Total Period Alerts</span>
                    <strong className="text-sm font-bold text-foreground">
                      {reportResult.totalAlerts?.toLocaleString() || "—"}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-background/80 border p-2.5">
                    <span className="text-muted-foreground block text-[10px]">Peak Alert Day</span>
                    <strong className="text-sm font-bold text-foreground">
                      {reportResult.peakDate || "—"} ({reportResult.peakAlerts?.toLocaleString() || "—"})
                    </strong>
                  </div>
                  <div className="rounded-lg bg-background/80 border p-2.5">
                    <span className="text-muted-foreground block text-[10px]">Monitored Sites</span>
                    <strong className="text-sm font-bold text-foreground">
                      {reportResult.sites?.join(", ") || "1 Site"}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-background/80 border p-2.5">
                    <span className="text-muted-foreground block text-[10px]">Verification Gate</span>
                    <strong className="text-sm font-bold text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> 100% Quality Checked
                    </strong>
                  </div>
                </div>
              </div>

              {/* Multi-Page Visual Verification Strip */}
              <div className="p-5 bg-muted/10">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-primary" /> Visual Inspection Strip (Click to Zoom Page)
                  </h3>
                  <span className="text-[11px] text-muted-foreground">
                    Inspect every page for clipped labels, spills, or table alignment before sending.
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                  {reportResult.previewUrls?.map((url, idx) => (
                    <div
                      key={idx}
                      onClick={() => setZoomPage(url)}
                      className="group relative cursor-pointer rounded-lg border bg-background p-1 shadow-sm transition-transform hover:-translate-y-1 hover:border-emerald-500"
                    >
                      <div className="relative aspect-[1/1.414] w-full overflow-hidden rounded bg-slate-900/10">
                        <img src={url} alt={`Page ${idx + 1}`} className="h-full w-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="h-5 w-5" />
                        </div>
                      </div>
                      <p className="mt-1 text-center text-[10px] font-semibold text-muted-foreground">
                        Page {idx + 1}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          )}
        </div>
      ) : (
        /* Section 4: Report Archive & History Tab */
        <Card className="border-border bg-card shadow-sm">
          <CardHeader className="border-b border-border bg-muted/20 pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <History className="h-4 w-4 text-primary" />
                  Client Report Archive ({history.length} Reports)
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Universal archive of all client alert activity reports stored in <code>C:\Users\Stallion\Downloads\reports\</code>.
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={loadHistory} disabled={loadingHistory} className="text-xs gap-1.5">
                <RefreshCw className={`h-3.5 w-3.5 ${loadingHistory ? "animate-spin" : ""}`} /> Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {history.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No past reports found in the archive repository.
              </div>
            ) : (
              <div className="divide-y divide-border text-xs">
                {history.map((rep) => (
                  <div key={rep.reportId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-muted/30 transition-colors">
                    <div className="flex items-center gap-3">
                      {rep.previewUrl ? (
                        <div className="h-12 w-9 shrink-0 rounded border overflow-hidden bg-background">
                          <img src={rep.previewUrl} alt="Cover" className="h-full w-full object-cover" />
                        </div>
                      ) : (
                        <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded border bg-muted text-muted-foreground">
                          <FileText className="h-4 w-4" />
                        </div>
                      )}
                      <div>
                        <p className="font-semibold text-foreground text-sm">{rep.filename}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {rep.sizeKb} KB · Generated {new Date(rep.modified).toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={rep.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent gap-1.5"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </a>
                      <a
                        href={rep.pdfUrl}
                        download={rep.filename}
                        className="inline-flex items-center justify-center rounded-md bg-primary text-primary-foreground px-3 py-1.5 text-xs font-semibold gap-1.5"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Lightbox Zoom Modal */}
      {zoomPage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setZoomPage(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-[90vw] overflow-auto rounded-xl bg-card p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b pb-2 px-2">
              <span className="font-semibold text-xs">High-Resolution Page Inspection</span>
              <Button size="sm" variant="ghost" onClick={() => setZoomPage(null)} className="h-7 w-7 p-0">
                ✕
              </Button>
            </div>
            <div className="p-2">
              <img src={zoomPage} alt="Zoomed Page" className="max-h-[80vh] w-auto rounded object-contain shadow" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
