import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, Upload, FileSpreadsheet, CheckCircle2, AlertCircle } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";
import { logAudit } from "@/lib/audit";

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ""; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field.");
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function CsvImportExportModal({ open, onOpenChange, sites = [], onImportComplete }) {
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);

  const exportSitesCsv = () => {
    if (!sites.length) return toast.error("No sites available to export.");

    const headers = [
      "ID", "Site Name", "Site Code", "Platform ID", "Status", "Schedule", 
      "Client", "Province", "Region", "Address", "Primary Contact", 
      "Telephone", "Email", "Last Service Date", "Next Service Due"
    ];

    const rows = sites.map((s) => [
      s.id || "",
      s.site_name || "",
      s.site_code || "",
      s.platform_id || "",
      s.site_status || "",
      s.monitoring_schedule || "",
      s.client_company || "",
      s.province || "",
      s.region || "",
      s.physical_address || "",
      s.primary_contact || "",
      s.contact_telephone || "",
      s.contact_email || "",
      s.last_service_date || "",
      s.next_service_due || ""
    ].map(csvCell));

    const csvContent = [headers.map(csvCell).join(","), ...rows.map((e) => e.join(","))].join("\r\n");
    const blobUrl = URL.createObjectURL(new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.setAttribute("href", blobUrl);
    link.setAttribute("download", `maintenance_sites_export_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);

    toast.success(`Exported ${sites.length} site(s) to CSV`);
    logAudit({ action: "sites_exported", entityType: "Site", description: `Exported ${sites.length} sites to CSV` });
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setResult(null);

    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length <= 1) throw new Error("CSV file is empty or missing data rows.");

      const headers = rows[0].map((h) => h.trim().replace(/^\uFEFF/, "").toLowerCase());
      
      let count = 0;
      for (let i = 1; i < rows.length; i++) {
        const values = rows[i].map((v) => v.trim());
        if (!values[0]) continue;

        const siteData = {
          site_name: values[headers.indexOf("site name")] || values[1] || values[0],
          site_code: values[headers.indexOf("site code")] || "",
          client_company: values[headers.indexOf("client")] || "",
          province: values[headers.indexOf("province")] || "",
          physical_address: values[headers.indexOf("address")] || "",
          site_status: "Active",
          monitoring_schedule: "24/7"
        };

        await base44.entities.Site.create(siteData);
        count++;
      }

      await logAudit({ action: "sites_imported", entityType: "Site", description: `Imported ${count} site(s) from CSV` });

      setResult({ success: true, count });
      toast.success(`Successfully imported ${count} sites!`);
      onImportComplete?.();
    } catch (err) {
      setResult({ success: false, error: err.message });
      toast.error(`Import failed: ${err.message}`);
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            CSV Data Import & Export
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-3">
          <div className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
            <h4 className="font-semibold text-sm">Export Current View</h4>
            <p className="text-xs text-muted-foreground">Download all filtered sites currently displayed into a standard CSV spreadsheet.</p>
            <Button onClick={exportSitesCsv} className="w-full gap-2">
              <Download className="h-4 w-4" /> Export {sites.length} Sites to CSV
            </Button>
          </div>

          <div className="rounded-xl border border-border bg-card p-4 shadow-sm space-y-3">
            <h4 className="font-semibold text-sm">Batch Import Sites</h4>
            <p className="text-xs text-muted-foreground">Upload a CSV file containing site headers: <code>Site Name, Site Code, Client, Province, Address</code>.</p>

            <label className="flex flex-col items-center justify-center border-2 border-dashed border-border rounded-xl p-6 cursor-pointer hover:bg-accent/40 transition-colors">
              <Upload className="h-6 w-6 text-muted-foreground mb-2" />
              <span className="text-xs font-medium">{importing ? "Importing records…" : "Click or drop CSV file here"}</span>
              <input type="file" accept=".csv" onChange={handleFileUpload} disabled={importing} className="hidden" />
            </label>

            {result?.success && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Successfully imported {result.count} new site(s).</span>
              </div>
            )}

            {result?.success === false && (
              <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Error: {result.error}</span>
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
