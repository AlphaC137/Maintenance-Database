import os

def test_navigation():
    base = r"C:\Users\Stallion\Downloads\Maintenance-Database"
    app = open(os.path.join(base, "src", "App.jsx"), encoding="utf-8").read()
    sidebar = open(os.path.join(base, "src", "components", "Sidebar.jsx"), encoding="utf-8").read()
    sites = open(os.path.join(base, "src", "pages", "Sites.jsx"), encoding="utf-8").read()
    reports = open(os.path.join(base, "src", "pages", "Reports.jsx"), encoding="utf-8").read()

    assert "/alert-reports" in app, "App.jsx missing route /alert-reports"
    assert "/alert-reports" in sidebar, "Sidebar.jsx missing link /alert-reports"
    assert "/alert-reports" in sites, "Sites.jsx missing link /alert-reports"
    assert "/alert-reports" in reports, "Reports.jsx missing link /alert-reports"

    print("=== NAVIGATION AND LINKAGE VALIDATION PASSED ===")

if __name__ == "__main__":
    test_navigation()
