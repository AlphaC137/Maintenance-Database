#!/usr/bin/env python3
"""Convert a flat camera export into the workbook layout used by build_report.py.

The dashboard sometimes exports one sheet with Site, Camera, Number of Alerts,
rather than one sheet per site. This converter trims labels, combines duplicate
camera names caused solely by surrounding whitespace, preserves all alert totals,
and writes one worksheet per site.
"""
import argparse
import json
from collections import OrderedDict

import openpyxl


def find_column(headers, name):
    for index, header in enumerate(headers):
        if str(header or "").strip().casefold() == name.casefold():
            return index
    raise ValueError(f"Required column not found: {name}. Found: {headers}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, help="Flat dashboard .xlsx export")
    parser.add_argument("--out", required=True, help="Normalised one-sheet-per-site .xlsx")
    args = parser.parse_args()

    source = openpyxl.load_workbook(args.input, data_only=True)
    sheet = source.active
    rows = list(sheet.iter_rows(values_only=True))
    if not rows:
        raise ValueError("The camera export is empty.")
    headers = [str(value or "").strip() for value in rows[0]]
    site_col = find_column(headers, "Site")
    camera_col = find_column(headers, "Camera")
    alerts_col = find_column(headers, "Number of Alerts")

    sites = OrderedDict()
    duplicates = []
    for row in rows[1:]:
        site = str(row[site_col] or "").strip()
        camera = str(row[camera_col] or "").strip()
        alerts = row[alerts_col]
        if not site or not camera or not isinstance(alerts, (int, float)):
            continue
        if len(site) > 31:
            raise ValueError(f"Site name exceeds Excel's 31-character sheet limit: {site}")
        site_rows = sites.setdefault(site, OrderedDict())
        if camera in site_rows:
            duplicates.append({"site": site, "camera": camera, "combined_alerts": int(site_rows[camera] + alerts)})
        site_rows[camera] = site_rows.get(camera, 0) + alerts

    if not sites:
        raise ValueError("No valid Site, Camera, Number of Alerts rows found.")
    result = openpyxl.Workbook()
    result.remove(result.active)
    summary = {"sites": {}, "duplicates_consolidated": duplicates}
    for site, cameras in sites.items():
        output = result.create_sheet(site)
        output.append(["Camera", "Number of Alerts"])
        for camera, alerts in cameras.items():
            output.append([camera, int(alerts)])
        summary["sites"][site] = {"camera_count": len(cameras), "alerts": int(sum(cameras.values()))}
    result.save(args.out)
    summary["total_alerts"] = int(sum(site["alerts"] for site in summary["sites"].values()))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
