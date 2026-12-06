import { useState, useEffect, useRef } from "react";
import {
  FileSpreadsheet,
  UploadCloud,
  Download,
  CheckCircle2,
  AlertCircle,
  Eye,
  RefreshCw,
  Loader2,
  Copy,
  Check,
  Building2,
  Sun,
  Moon,
  Sparkles,
  ArrowRight,
  Shield,
  Layers,
  Trash2,
  Plus,
  History,
  FileText,
  Sliders,
  ExternalLink
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { logAudit } from "@/lib/audit";

const ADJUSTMENT_PRESETS = [
  "No Suggestion",
  "Better lighting in the area for better detection",
  "Trim tree branches or foliage causing potential blind spots",
  "Ensure camera angle captures clear vehicle license plates and facial identification",
  "Reposition camera to cover blind spot along perimeter wall",
  "Lower camera angle to eye level for access control identification",
  "Angle camera downward to avoid direct solar/headlight glare"
];

const INSTRUCTION_SNIPPETS = [
  {
    label: "Human 24/7",
    text: "1. 1x Rule on the camera\n          * Rule 1: Human Detection (24/7)\n2. Instructions:\n          * Contact Armed response for any suspicious activity near the wall.\n          * Contact the on-site Guard for any suspicious activity.\n          * Post regular situation awareness on the Whatsapp Group."
  },
  {
    label: "Gate & Access",
    text: "1. 1x Rule on the camera\n          * Rule 1: Human Detection (24/7)\n          * Rule 2: Vehicle Tailgating / Loitering Detection\n2. Instructions:\n          * Contact Armed response for unauthorized entry or loitering near gate.\n          * Contact the on-site Guard for any suspicious activity.\n          * Post regular situation awareness on the Whatsapp Group."
  },
  {
    label: "Curfew & Perimeter",
    text: "1. 1x Rule on the camera\n          * Rule 1: Human Detection (24/7)\n2. Instructions:\n          * Contact Armed response for any human movement after 19:00.\n          * Contact the on-site Guard immediately.\n          * Post regular situation awareness on the Whatsapp Group."
  }
];

export default function SopStudio() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("generator");

  // Upload States
  const [dayFiles, setDayFiles] = useState([]);
  const [nightFiles, setNightFiles] = useState([]);
  const [siteNameOverride, setSiteNameOverride] = useState("");
  const [parsing, setParsing] = useState(false);

  // Parsed / Working States
  const [sessionId, setSessionId] = useState(null);
  const [siteName, setSiteName] = useState("");
  const [sheetName, setSheetName] = useState("");
  const [cameras, setCameras] = useState([]);
  const [stats, setStats] = useState({ total: 0, processing: 0, offline: 0, hasNight: false });

  // Generation States
  const [generating, setGenerating] = useState(false);
  const [generatedResult, setGeneratedResult] = useState(null);
  const [copiedPath, setCopiedPath] = useState(false);

  // History States
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Preview Modal
  const [previewImage, setPreviewImage] = useState(null);

  // Load history on mount
  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/sop/history");
      if (res.ok) {
        const data = await res.json();
        setHistory(data);
      }
    } catch (e) {
      console.warn("Failed to load history:", e);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleDayFilesChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      setDayFiles(files);
      if (!siteNameOverride) {
        const firstName = files[0].name.replace(/\.[^/.]+$/, "");
        const guessed = firstName.replace(/[-_]/g, " ").replace(/\d{4}.*$/, "").trim();
        if (guessed && guessed.length > 2) {
          setSiteNameOverride(guessed.replace(/\b\w/g, (c) => c.toUpperCase()));
        }
      }
    }
  };

  const handleNightFilesChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      setNightFiles(files);
    }
  };

  const handleUploadAndParse = async () => {
    if (dayFiles.length === 0) {
      toast({
        title: "Day Files Required",
        description: "Please upload a Lytehouse Day Overview PDF or daytime camera screenshots.",
        variant: "destructive"
      });
      return;
    }

    setParsing(true);
    setGeneratedResult(null);

    const formData = new FormData();
    for (const f of dayFiles) {
      formData.append("dayFiles", f);
    }
    for (const f of nightFiles) {
      formData.append("nightFiles", f);
    }
    if (siteNameOverride) {
      formData.append("siteNameOverride", siteNameOverride);
    }

    try {
      const res = await fetch("/api/sop/upload-and-parse", {
        method: "POST",
        body: formData
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(err || "Failed to parse files");
      }

      const data = await res.json();
      setSessionId(data.sessionId);
      setSiteName(data.siteName);
      setSheetName(data.sheetName);
      setCameras(data.cameras || []);
      setStats({
        total: data.totalCameras,
        processing: data.processingCount,
        offline: data.offlineCount,
        hasNight: data.hasNightViews
      });

      toast({
        title: "Extraction Complete",
        description: `Successfully extracted ${data.totalCameras} cameras from ${data.siteName}.`
      });
    } catch (err) {
      console.error("Parse error:", err);
      toast({
        title: "Parsing Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setParsing(false);
    }
  };

  const handleCameraChange = (index, field, value) => {
    setCameras((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const handleAddCamera = () => {
    const nextNum = cameras.length + 1;
    const newCam = {
      n: nextNum,
      cameraName: `Camera ${nextNum.toString().padStart(2, "0")}`,
      status: "Processing",
      dayImage: null,
      dayImageUrl: null,
      nightImage: null,
      nightImageUrl: null,
      suggestedAdjustments: "No Suggestion",
      instructions: INSTRUCTION_SNIPPETS[0].text,
      priority: "Low",
      alertsToday: 0,
      alertsWeek: 0
    };
    setCameras([...cameras, newCam]);
  };

  const handleDeleteCamera = (index) => {
    setCameras((prev) => prev.filter((_, i) => i !== index).map((c, i) => ({ ...c, n: i + 1 })));
  };

  const handleApplyPresetAll = (snippetText) => {
    setCameras((prev) => prev.map((c) => ({ ...c, instructions: snippetText })));
    toast({ title: "Batch Updated", description: "Applied instruction preset to all cameras." });
  };

  const handleSetPriorityAll = (priority) => {
    setCameras((prev) => prev.map((c) => ({ ...c, priority })));
    toast({ title: "Batch Updated", description: `Set all camera priorities to ${priority}.` });
  };

  const handleGenerateSop = async () => {
    if (cameras.length === 0) {
      toast({ title: "No Cameras", description: "Please upload and parse cameras first.", variant: "destructive" });
      return;
    }

    setGenerating(true);
    try {
      const payload = {
        sessionId,
        siteName: siteName || "Client Site",
        sheetName: sheetName || siteName.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 31),
        title: `${siteName} — Camera Review Sheet`,
        cameras
      };

      const res = await fetch("/api/sop/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(err || "Failed to compile SOP workbook");
      }

      const result = await res.json();
      setGeneratedResult(result);
      loadHistory();

      await logAudit({
        action: "sop_workbook_generated",
        entityType: "SOP",
        entityName: siteName,
        description: `Generated Camera Review SOP Excel workbook for ${siteName} (${result.cameraCount} cameras)`
      });

      toast({
        title: "SOP Generated Successfully!",
        description: `Workbook created: ${result.filename}`
      });
    } catch (err) {
      console.error("Generate error:", err);
      toast({
        title: "Generation Failed",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setGenerating(false);
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 2500);
    toast({ title: "Copied!", description: "File path copied to clipboard." });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600 text-white shadow-sm">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Camera Review SOP Studio
                <Badge variant="outline" className="border-red-600/30 text-red-600 bg-red-50 dark:bg-red-950/30 text-xs">
                  Stallion Standard
                </Badge>
              </h1>
              <p className="text-sm text-muted-foreground">
                Generate client-ready Excel Camera Review SOPs matching Antonio's approved format from Lytehouse exports or camera image batches.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setDayFiles([]);
              setNightFiles([]);
              setCameras([]);
              setSessionId(null);
              setGeneratedResult(null);
            }}
          >
            <RefreshCw className="h-4 w-4 mr-1.5" />
            New SOP
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="generator" className="flex items-center gap-2">
            <Sliders className="h-4 w-4" />
            SOP Studio & Generator
          </TabsTrigger>
          <TabsTrigger value="history" className="flex items-center gap-2">
            <History className="h-4 w-4" />
            Generated SOPs Archive
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: STUDIO & GENERATOR */}
        <TabsContent value="generator" className="space-y-6">
          {/* STEP 1: UPLOAD DUAL SOURCES */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Day Source Dropzone */}
            <Card className="border-border/80 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Sun className="h-4 w-4 text-amber-500" />
                    1. Day View Source <span className="text-red-500">*</span>
                  </span>
                  <Badge variant="secondary" className="text-xs">
                    PDF or Image Batch
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-red-500/50 transition-colors bg-muted/20">
                  <UploadCloud className="h-9 w-9 mx-auto text-muted-foreground mb-2" />
                  <p className="text-sm font-medium text-foreground">
                    Drop Lytehouse Day PDF or Batch Images
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 mb-3">
                    Accepts <code>.pdf</code> (e.g. 146_kloof_roy_silver.pdf) or multiple <code>.jpg</code> / <code>.png</code>
                  </p>
                  <label className="inline-flex cursor-pointer">
                    <span className="px-4 py-2 bg-primary text-primary-foreground text-xs font-semibold rounded-lg hover:bg-primary/90 transition shadow-sm">
                      Browse Day Files
                    </span>
                    <input
                      type="file"
                      className="hidden"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={handleDayFilesChange}
                    />
                  </label>
                </div>

                {dayFiles.length > 0 && (
                  <div className="bg-muted/40 rounded-lg p-3 text-xs space-y-1">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      {dayFiles.length} file(s) selected:
                    </div>
                    <div className="text-muted-foreground truncate max-w-full">
                      {dayFiles.length === 1 ? dayFiles[0].name : `${dayFiles[0].name} and ${dayFiles.length - 1} more`}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Night Source Dropzone */}
            <Card className="border-border/80 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-indigo-400" />
                    2. Night View Source <span className="text-xs font-normal text-muted-foreground">(Optional)</span>
                  </span>
                  <Badge variant="outline" className="text-xs">
                    Auto-Matched
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-indigo-500/50 transition-colors bg-muted/20">
                  <Moon className="h-9 w-9 mx-auto text-muted-foreground mb-2" />
                  <p className="text-sm font-medium text-foreground">
                    Drop Night PDF or Batch Night Images
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 mb-3">
                    If omitted, clean standard placeholders ("Night view not provided") are rendered.
                  </p>
                  <label className="inline-flex cursor-pointer">
                    <span className="px-4 py-2 bg-secondary text-secondary-foreground text-xs font-semibold rounded-lg hover:bg-secondary/80 transition shadow-sm">
                      Browse Night Files
                    </span>
                    <input
                      type="file"
                      className="hidden"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={handleNightFilesChange}
                    />
                  </label>
                </div>

                {nightFiles.length > 0 && (
                  <div className="bg-muted/40 rounded-lg p-3 text-xs space-y-1">
                    <div className="font-semibold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-indigo-500" />
                      {nightFiles.length} night file(s) attached:
                    </div>
                    <div className="text-muted-foreground truncate max-w-full">
                      {nightFiles.length === 1 ? nightFiles[0].name : `${nightFiles[0].name} and ${nightFiles.length - 1} more`}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Site Name & Analyze Action Bar */}
          <Card className="border-border/80 shadow-sm bg-gradient-to-r from-card to-muted/30">
            <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="w-full md:w-1/2 flex items-center gap-3">
                <Building2 className="h-5 w-5 text-muted-foreground shrink-0" />
                <div className="w-full">
                  <label className="text-xs font-semibold text-muted-foreground block mb-1">
                    Site Name (Auto-detected from PDF or Custom):
                  </label>
                  <Input
                    placeholder="e.g. 146 Kloof Roy Silver or The Willow Estate"
                    value={siteNameOverride}
                    onChange={(e) => setSiteNameOverride(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                <Button
                  onClick={handleUploadAndParse}
                  disabled={dayFiles.length === 0 || parsing}
                  className="bg-red-600 hover:bg-red-700 text-white shadow-sm font-semibold h-10 px-6"
                >
                  {parsing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Parsing PDF & Images…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 mr-2" />
                      Analyze & Load Cameras
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* STEP 2: CAMERAS LOADED & INTERACTIVE REVIEW */}
          {cameras.length > 0 && (
            <div className="space-y-4">
              {/* Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3.5 rounded-xl shadow-sm">
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className="bg-primary/5 text-foreground text-xs px-2.5 py-1 font-semibold">
                    Total: {cameras.length} Cameras
                  </Badge>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs px-2.5 py-1">
                    Processing: {cameras.filter((c) => c.status === "Processing").length}
                  </Badge>
                  {cameras.some((c) => c.status === "Offline") && (
                    <Badge variant="destructive" className="text-xs px-2.5 py-1">
                      Offline: {cameras.filter((c) => c.status === "Offline").length}
                    </Badge>
                  )}
                  <Badge variant="outline" className="text-xs px-2.5 py-1">
                    Night Images: {cameras.filter((c) => c.nightImage).length}
                  </Badge>
                </div>

                {/* Batch Actions */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-medium">Batch Apply:</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleApplyPresetAll(INSTRUCTION_SNIPPETS[0].text)}
                  >
                    Human 24/7 Rule
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleSetPriorityAll("High")}
                  >
                    All High Priority
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleSetPriorityAll("Low")}
                  >
                    All Low Priority
                  </Button>
                </div>
              </div>

              {/* Camera List Cards */}
              <div className="space-y-4">
                {cameras.map((cam, idx) => (
                  <Card key={idx} className="border-border/80 shadow-sm overflow-hidden">
                    {/* Camera Header Banner */}
                    <div className="bg-red-600 text-white px-4 py-2.5 flex items-center justify-between text-sm font-semibold">
                      <div className="flex items-center gap-3 flex-1 mr-4">
                        <span className="bg-white/20 px-2 py-0.5 rounded text-xs">
                          CAM #{cam.n.toString().padStart(2, "0")}
                        </span>
                        <Input
                          value={cam.cameraName}
                          onChange={(e) => handleCameraChange(idx, "cameraName", e.target.value)}
                          className="h-7 text-xs font-bold bg-white/10 text-white border-white/20 max-w-sm"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={cam.priority}
                          onChange={(e) => handleCameraChange(idx, "priority", e.target.value)}
                          className="h-7 px-2 text-xs font-semibold rounded bg-white text-black border-none"
                        >
                          <option value="Low">Priority: Low</option>
                          <option value="Medium">Priority: Medium</option>
                          <option value="High">Priority: High</option>
                        </select>

                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteCamera(idx)}
                          className="h-7 w-7 text-white/80 hover:text-white hover:bg-white/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <CardContent className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                      {/* Day View Preview */}
                      <div className="lg:col-span-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                          <Sun className="h-3 w-3 text-amber-500" /> Day View Image
                        </span>
                        <div
                          onClick={() => cam.dayImageUrl && setPreviewImage(cam.dayImageUrl)}
                          className={`aspect-video rounded-lg border flex items-center justify-center overflow-hidden cursor-pointer group bg-muted/30 relative ${
                            cam.dayImageUrl ? "hover:border-red-500" : "border-dashed"
                          }`}
                        >
                          {cam.dayImageUrl ? (
                            <>
                              <img
                                src={cam.dayImageUrl}
                                alt={cam.cameraName}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-semibold gap-1">
                                <Eye className="h-4 w-4" /> Zoom View
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">No Day Image</span>
                          )}
                        </div>
                      </div>

                      {/* Night View Preview */}
                      <div className="lg:col-span-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                          <Moon className="h-3 w-3 text-indigo-400" /> Night View Image
                        </span>
                        <div
                          onClick={() => cam.nightImageUrl && setPreviewImage(cam.nightImageUrl)}
                          className={`aspect-video rounded-lg border flex items-center justify-center overflow-hidden bg-muted/30 relative ${
                            cam.nightImageUrl ? "cursor-pointer group hover:border-indigo-500" : "border-dashed"
                          }`}
                        >
                          {cam.nightImageUrl ? (
                            <>
                              <img
                                src={cam.nightImageUrl}
                                alt={`${cam.cameraName} Night`}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-semibold gap-1">
                                <Eye className="h-4 w-4" /> Zoom View
                              </div>
                            </>
                          ) : (
                            <div className="text-center p-2">
                              <span className="text-xs text-muted-foreground block">Night view not provided</span>
                              <span className="text-[10px] text-muted-foreground/75 block mt-0.5">(Renders placeholder in SOP)</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Suggested Adjustments */}
                      <div className="lg:col-span-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                          <span>Suggested Adjustments</span>
                        </span>
                        <select
                          className="w-full h-8 text-xs border rounded-md px-2 bg-background text-foreground mb-1"
                          onChange={(e) => {
                            if (e.target.value) handleCameraChange(idx, "suggestedAdjustments", e.target.value);
                          }}
                          defaultValue=""
                        >
                          <option value="" disabled>Choose Preset...</option>
                          {ADJUSTMENT_PRESETS.map((p, pIdx) => (
                            <option key={pIdx} value={p}>{p}</option>
                          ))}
                        </select>
                        <textarea
                          rows={4}
                          value={cam.suggestedAdjustments}
                          onChange={(e) => handleCameraChange(idx, "suggestedAdjustments", e.target.value)}
                          className="w-full text-xs p-2 rounded-md border border-input bg-background font-medium resize-none focus:outline-none focus:ring-1 focus:ring-red-500"
                        />
                      </div>

                      {/* Instructions */}
                      <div className="lg:col-span-3 space-y-1.5">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                          <span>Monitoring Instructions</span>
                        </span>
                        <div className="flex gap-1 mb-1">
                          {INSTRUCTION_SNIPPETS.map((snip, sIdx) => (
                            <button
                              key={sIdx}
                              type="button"
                              onClick={() => handleCameraChange(idx, "instructions", snip.text)}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-foreground"
                            >
                              +{snip.label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={4}
                          value={cam.instructions}
                          onChange={(e) => handleCameraChange(idx, "instructions", e.target.value)}
                          className="w-full text-xs p-2 rounded-md border border-input bg-background font-mono resize-none focus:outline-none focus:ring-1 focus:ring-red-500"
                        />
                      </div>
                    </CardContent>
                  </Card>
                ))}

                {/* Add Camera Button */}
                <div className="text-center pt-2">
                  <Button variant="outline" size="sm" onClick={handleAddCamera} className="text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1.5" />
                    Add Another Camera Row
                  </Button>
                </div>
              </div>

              {/* Sticky Generation Bar */}
              <div className="sticky bottom-4 z-20 bg-background/95 backdrop-blur border border-border rounded-xl p-4 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-sm text-foreground flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-red-600" />
                    Ready to generate SOP: {siteName || "Client Site"}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Compiles exact client template with {cameras.length} camera records into <code>C:\Users\Stallion\Downloads\reports\</code>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <Button
                    onClick={handleGenerateSop}
                    disabled={generating}
                    className="bg-red-600 hover:bg-red-700 text-white font-semibold shadow-md px-6 h-10"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Compiling Excel (.xlsx)…
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4 mr-2" />
                        Generate Camera Review SOP (.xlsx)
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* GENERATION SUCCESS MODAL / CARD */}
          {generatedResult && (
            <Card className="border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/20 shadow-md">
              <CardContent className="p-6">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0 text-emerald-600">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div>
                      <h3 className="font-bold text-base text-foreground">
                        Camera Review SOP Workbook Created!
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        File: <span className="font-mono font-medium text-foreground">{generatedResult.filename}</span> ({generatedResult.sizeKb} KB)
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Location: <span className="font-mono text-[11px]">{generatedResult.filePath}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copyToClipboard(generatedResult.filePath)}
                      className="text-xs"
                    >
                      {copiedPath ? <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 mr-1.5" />}
                      Copy Path
                    </Button>
                    <a
                      href={generatedResult.downloadUrl}
                      download={generatedResult.filename}
                      className="inline-flex items-center justify-center px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg shadow transition"
                    >
                      <Download className="h-4 w-4 mr-1.5" />
                      Download Workbook (.xlsx)
                    </a>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: HISTORY & ARCHIVE */}
        <TabsContent value="history" className="space-y-4">
          <Card className="border-border/80 shadow-sm">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">Generated SOP Workbooks</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  All workbooks archived in <code>C:\Users\Stallion\Downloads\reports\</code>
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={loadHistory} disabled={loadingHistory}>
                <RefreshCw className={`h-4 w-4 ${loadingHistory ? "animate-spin" : ""}`} />
              </Button>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground text-sm">
                  No SOP workbooks generated yet. Use the Studio to generate your first SOP.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {history.map((item, idx) => (
                    <div key={idx} className="py-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <FileSpreadsheet className="h-5 w-5 text-red-600 shrink-0" />
                        <div>
                          <div className="text-sm font-semibold text-foreground truncate max-w-md">
                            {item.filename}
                          </div>
                          <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                            <span>{item.sizeKb} KB</span>
                            <span>•</span>
                            <span>{new Date(item.modified).toLocaleString()}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => copyToClipboard(item.filePath)}
                          className="h-8 text-xs"
                        >
                          <Copy className="h-3.5 w-3.5 mr-1" />
                          Copy Path
                        </Button>
                        <a
                          href={item.downloadUrl}
                          download={item.filename}
                          className="inline-flex items-center justify-center px-3 py-1.5 bg-primary text-primary-foreground text-xs font-medium rounded-md hover:bg-primary/90 transition shadow-sm"
                        >
                          <Download className="h-3.5 w-3.5 mr-1.5" />
                          Download
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Image Preview Lightbox Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div className="max-w-4xl max-h-[90vh] bg-background rounded-xl overflow-hidden shadow-2xl relative" onClick={(e) => e.stopPropagation()}>
            <img src={previewImage} alt="Zoom Preview" className="w-full h-auto max-h-[85vh] object-contain" />
            <div className="p-3 bg-muted/80 flex justify-between items-center text-xs">
              <span className="font-mono text-muted-foreground truncate">{previewImage}</span>
              <Button size="sm" variant="ghost" onClick={() => setPreviewImage(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
