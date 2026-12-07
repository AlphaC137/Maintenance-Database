import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ContactRound, Search, Plus, Pencil, Trash2, Users, ChevronDown, ChevronRight,
  Tag, X, Layers
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { canEdit, canDelete, isAdmin } from "@/lib/roles";
import { logAudit } from "@/lib/audit";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

// ---------------------------------------------------------------------------
// Address helpers (unchanged from original)
// ---------------------------------------------------------------------------
const emptyContact = {
  name: "", email: "", telephone: "", company: "", address: "",
  site_id: "", group_id: "", group_name: "",
};

function normalizeAddress(value) {
  return String(value || "").toLowerCase()
    .replace(/\bstreet\b/g, "st").replace(/\broad\b/g, "rd")
    .replace(/\bavenue\b/g, "ave").replace(/\bdrive\b/g, "dr")
    .replace(/\bboulevard\b/g, "blvd")
    .replace(/\b(south africa|za)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function contactAddress(contact) {
  return contact.address || contact.contact_address || contact.physical_address
    || contact.site_address || contact.street_address || contact.site_location
    || contact.business_address || contact.postal_address || contact.location || "";
}

function matchSiteByAddress(address, sites) {
  const normalized = normalizeAddress(address);
  if (!normalized) return null;
  const tokens = new Set(normalized.split(" ").filter(Boolean));
  if (tokens.size < 2) return null;
  const number = normalized.match(/\b\d+[a-z]?\b/)?.[0];
  const matches = sites.map((site) => {
    const candidate = normalizeAddress(site.physical_address || site.address || site.site_address);
    const candidateTokens = new Set(candidate.split(" ").filter(Boolean));
    const otherNumber = candidate.match(/\b\d+[a-z]?\b/)?.[0];
    if (!candidate || ((number || otherNumber) && number !== otherNumber)) return { site, score: 0 };
    const shared = [...tokens].filter((t) => candidateTokens.has(t)).length;
    return { site, score: normalized === candidate ? 1 : shared / Math.max(tokens.size, candidateTokens.size) };
  }).filter((item) => item.score >= 0.8).sort((a, b) => b.score - a.score);
  if (!matches.length || (matches[1] && matches[0].score - matches[1].score < 0.1)) return null;
  return matches[0].site;
}

// ---------------------------------------------------------------------------
// Group colour palette
// ---------------------------------------------------------------------------
const GROUP_COLORS = [
  "#6366f1", "#0ea5e9", "#10b981", "#f59e0b",
  "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6",
];

function groupColorForIndex(idx) {
  return GROUP_COLORS[idx % GROUP_COLORS.length];
}

// ---------------------------------------------------------------------------
// ContactGroupDialog — create / edit a group
// ---------------------------------------------------------------------------
function ContactGroupDialog({ open, onOpenChange, group, onSaved }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (open) {
      setName(group?.name || "");
      setDescription(group?.description || "");
    }
  }, [open, group]);

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (group?.id) {
      await base44.entities.ContactGroup.update(group.id, { name: name.trim(), description: description.trim() });
      await logAudit({ action: "contact_group_edited", entityType: "ContactGroup", entityId: group.id, entityName: name, description: `Updated contact group "${name}"` });
      toast.success(`Group "${name}" updated.`);
    } else {
      const saved = await base44.entities.ContactGroup.create({ name: name.trim(), description: description.trim() });
      await logAudit({ action: "contact_group_created", entityType: "ContactGroup", entityId: saved.id, entityName: name, description: `Created contact group "${name}"` });
      toast.success(`Group "${name}" created.`);
    }
    onSaved();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{group ? "Edit Group" : "New Contact Group"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Group name</span>
            <Input
              required
              placeholder="e.g. CiiMS Contacts"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Description <span className="text-muted-foreground">(optional)</span></span>
            <Input
              placeholder="Brief description of this group"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit">Save Group</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// BulkAssignDialog — move selected contacts to a group
// ---------------------------------------------------------------------------
function BulkAssignDialog({ open, onOpenChange, groups, selectedIds, onDone }) {
  const [targetGroup, setTargetGroup] = useState("");

  const assign = async () => {
    if (!targetGroup) return;
    const grp = groups.find((g) => String(g.id) === String(targetGroup));
    let count = 0;
    for (const id of selectedIds) {
      await base44.entities.Contact.update(id, { group_id: grp.id, group_name: grp.name });
      count++;
    }
    await logAudit({ action: "contacts_grouped", entityType: "Contact", description: `Assigned ${count} contacts to group "${grp.name}"` });
    toast.success(`${count} contact${count === 1 ? "" : "s"} assigned to "${grp.name}".`);
    setTargetGroup("");
    onDone();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Assign to Group</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Assign <strong>{selectedIds.size}</strong> selected contact{selectedIds.size === 1 ? "" : "s"} to a group.
        </p>
        <select
          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
          value={targetGroup}
          onChange={(e) => setTargetGroup(e.target.value)}
        >
          <option value="">Select a group…</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!targetGroup} onClick={assign}>Assign</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// ContactRow
// ---------------------------------------------------------------------------
function ContactRow({ contact, site, onEdit, onDelete, canEditContact, canDeleteContact, selected, onToggleSelect }) {
  const name = contact.name || contact.full_name || contact.contact_name || "—";
  return (
    <tr className={`group transition-colors ${selected ? "bg-primary/5" : "hover:bg-muted/30"}`}>
      <td className="px-4 py-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
          title="Select contact"
        />
      </td>
      <td className="px-4 py-3 font-medium">{name}</td>
      <td className="px-4 py-3">{contact.company || contact.client_company || "—"}</td>
      <td className="px-4 py-3">{contact.email || contact.contact_email || "—"}</td>
      <td className="px-4 py-3">{contact.telephone || contact.phone || contact.contact_telephone || "—"}</td>
      <td className="px-4 py-3 text-xs text-muted-foreground">{contactAddress(contact) || "—"}</td>
      <td className="px-4 py-3">{site?.site_name || contact.site_name || "—"}</td>
      <td className="px-4 py-3">
        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button size="icon" variant="ghost" disabled={!canEditContact} title="Edit contact" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" disabled={!canDeleteContact} title="Delete contact" onClick={onDelete}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function Contacts() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [sites, setSites] = useState([]);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(null);
  const [sitePrefillApplied, setSitePrefillApplied] = useState(false);
  const [loading, setLoading] = useState(true);

  // Group UI state
  const [groupDialog, setGroupDialog] = useState(false);
  const [editingGroup, setEditingGroup] = useState(null);
  const [activeGroup, setActiveGroup] = useState("all"); // "all" | "ungrouped" | group.id
  const [collapsedGroups, setCollapsedGroups] = useState(new Set());
  const [groupedView, setGroupedView] = useState(true);

  // Selection
  const [selected, setSelected] = useState(new Set());
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);

  // ---------------------------------------------------------------------------
  // Data loading
  // ---------------------------------------------------------------------------
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [contactRows, siteRows, groupRows] = await Promise.all([
        base44.entities.Contact.list("name", 5000).catch(() => []),
        base44.entities.Site.list("site_name", 5000),
        base44.entities.ContactGroup.list("name").catch(() => []),
      ]);

      setSites(siteRows);
      setGroups(groupRows);

      // Auto-link contacts to sites by address
      const linkedContacts = await Promise.all(contactRows.map(async (contact) => {
        if (contact.site_id || !contactAddress(contact)) return contact;
        const match = matchSiteByAddress(contactAddress(contact), siteRows);
        if (!match) return contact;
        try {
          const updated = await base44.entities.Contact.update(contact.id, { site_id: match.id, site_name: match.site_name });
          await logAudit({ action: "contact_site_matched", entityType: "Contact", entityId: contact.id, entityName: contact.name || contact.contact_name, description: `Linked contact to ${match.site_name} by matching address` });
          return updated;
        } catch { return contact; }
      }));
      setContacts(linkedContacts);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const siteId = searchParams.get("site");
    if (siteId && !sitePrefillApplied) {
      setForm({ ...emptyContact, site_id: siteId });
      setSitePrefillApplied(true);
    }
  }, [searchParams, sitePrefillApplied]);

  // ---------------------------------------------------------------------------
  // Filtering
  // ---------------------------------------------------------------------------
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      const textMatch = !q || `${c.name || c.full_name || c.contact_name || ""} ${c.email || c.contact_email || ""} ${c.telephone || c.phone || c.contact_telephone || ""} ${c.company || c.client_company || ""} ${contactAddress(c)}`.toLowerCase().includes(q);
      const groupMatch = activeGroup === "all"
        ? true
        : activeGroup === "ungrouped"
        ? !c.group_id
        : String(c.group_id) === String(activeGroup);
      return textMatch && groupMatch;
    });
  }, [contacts, search, activeGroup]);

  // ---------------------------------------------------------------------------
  // Grouped view structure
  // ---------------------------------------------------------------------------
  const groupedContacts = useMemo(() => {
    if (!groupedView) return null;
    const map = new Map();
    for (const g of groups) {
      map.set(g.id, { group: g, contacts: [] });
    }
    map.set("__ungrouped__", { group: { id: "__ungrouped__", name: "Ungrouped" }, contacts: [] });

    for (const c of filtered) {
      if (c.group_id && map.has(c.group_id)) {
        map.get(c.group_id).contacts.push(c);
      } else {
        map.get("__ungrouped__").contacts.push(c);
      }
    }

    return [...map.values()].filter((bucket) => bucket.contacts.length > 0);
  }, [filtered, groups, groupedView]);

  // ---------------------------------------------------------------------------
  // Save / delete contact
  // ---------------------------------------------------------------------------
  const save = async (e) => {
    e.preventDefault();
    const addressMatch = form.site_id
      ? sites.find((site) => String(site.id) === String(form.site_id))
      : matchSiteByAddress(form.address, sites);
    const grp = groups.find((g) => String(g.id) === String(form.group_id));
    const payload = {
      ...form,
      site_id: addressMatch?.id || "",
      site_name: addressMatch?.site_name || "",
      contact_name: form.name,
      contact_email: form.email,
      contact_telephone: form.telephone,
      client_company: form.company,
      group_name: grp?.name || "",
    };
    if (form.id) {
      await base44.entities.Contact.update(form.id, payload);
      await logAudit({ action: "contact_edited", entityType: "Contact", entityId: form.id, entityName: form.name, description: `Updated contact ${form.name}` });
    } else {
      const saved = await base44.entities.Contact.create(payload);
      await logAudit({ action: "contact_created", entityType: "Contact", entityId: saved.id, entityName: form.name, description: `Created contact ${form.name}` });
    }
    if (addressMatch && !form.site_id) toast.success(`Matched address and linked contact to ${addressMatch.site_name}.`);
    setForm(null);
    setSelected(new Set());
    load();
  };

  const remove = async (contact) => {
    if (!canDelete(user) || !confirm(`Delete contact "${contact.name || contact.contact_name || contact.full_name}"?`)) return;
    await base44.entities.Contact.delete(contact.id);
    await logAudit({ action: "contact_deleted", entityType: "Contact", entityId: contact.id, entityName: contact.name || contact.contact_name, description: `Deleted contact ${contact.name || contact.contact_name || contact.full_name}` });
    load();
  };

  // ---------------------------------------------------------------------------
  // Group management
  // ---------------------------------------------------------------------------
  const deleteGroup = async (group) => {
    if (!isAdmin(user)) return;
    if (!confirm(`Delete group "${group.name}"? Contacts will become ungrouped.`)) return;
    const affected = contacts.filter((c) => String(c.group_id) === String(group.id));
    for (const c of affected) {
      await base44.entities.Contact.update(c.id, { group_id: "", group_name: "" });
    }
    await base44.entities.ContactGroup.delete(group.id);
    await logAudit({ action: "contact_group_deleted", entityType: "ContactGroup", entityId: group.id, entityName: group.name, description: `Deleted contact group "${group.name}"` });
    toast.success(`Group "${group.name}" deleted.`);
    if (activeGroup === group.id) setActiveGroup("all");
    load();
  };

  // ---------------------------------------------------------------------------
  // Selection helpers
  // ---------------------------------------------------------------------------
  const toggleSelect = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(filtered.map((c) => c.id)));
  const clearSelection = () => setSelected(new Set());

  const toggleGroupCollapse = (gid) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(gid)) next.delete(gid); else next.add(gid);
      return next;
    });
  };

  // ---------------------------------------------------------------------------
  // Table header
  // ---------------------------------------------------------------------------
  const tableHead = (
    <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
      <tr>
        <th className="w-10 px-4 py-3">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
            checked={filtered.length > 0 && filtered.every((c) => selected.has(c.id))}
            onChange={(e) => { if (e.target.checked) selectAll(); else clearSelection(); }}
          />
        </th>
        {["Name", "Company", "Email", "Telephone", "Address", "Site", ""].map((h) => (
          <th key={h} className="px-4 py-3">{h}</th>
        ))}
      </tr>
    </thead>
  );

  // ---------------------------------------------------------------------------
  // Render contact table rows (flat)
  // ---------------------------------------------------------------------------
  const renderRows = (rows) =>
    rows.map((c) => {
      const site = sites.find((s) => String(s.id) === String(c.site_id));
      return (
        <ContactRow
          key={c.id}
          contact={c}
          site={site}
          selected={selected.has(c.id)}
          onToggleSelect={() => toggleSelect(c.id)}
          canEditContact={canEdit(user)}
          canDeleteContact={canDelete(user)}
          onEdit={() => {
            const name = c.name || c.full_name || c.contact_name || "";
            setForm({ ...emptyContact, ...c, name, email: c.email || c.contact_email || "", telephone: c.telephone || c.phone || c.contact_telephone || "", company: c.company || c.client_company || "", address: contactAddress(c) });
          }}
          onDelete={() => remove(c)}
        />
      );
    });

  // ---------------------------------------------------------------------------
  // Sidebar stats
  // ---------------------------------------------------------------------------
  const ungroupedCount = contacts.filter((c) => !c.group_id).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Contacts</h1>
          <p className="text-sm text-muted-foreground">{contacts.length} total contact{contacts.length === 1 ? "" : "s"}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setGroupedView((v) => !v)}
            title={groupedView ? "Switch to flat view" : "Switch to grouped view"}
          >
            <Layers className="mr-1.5 h-4 w-4" />
            {groupedView ? "Flat view" : "Grouped view"}
          </Button>
          {canEdit(user) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setEditingGroup(null); setGroupDialog(true); }}
            >
              <Tag className="mr-1.5 h-4 w-4" />
              New Group
            </Button>
          )}
          <Button disabled={!canEdit(user)} onClick={() => setForm({ ...emptyContact })}>
            <Plus className="mr-1.5 h-4 w-4" /> Add Contact
          </Button>
        </div>
      </div>

      <div className="flex gap-4">
        {/* Sidebar — groups */}
        {groupedView && (
          <aside className="hidden w-52 shrink-0 md:block">
            <div className="rounded-xl border bg-card p-2 space-y-0.5">
              <p className="px-2 py-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Groups</p>
              {/* All */}
              <button
                className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${activeGroup === "all" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                onClick={() => setActiveGroup("all")}
              >
                <Users className="h-4 w-4 shrink-0" />
                <span className="truncate flex-1 text-left">All Contacts</span>
                <span className={`text-xs ${activeGroup === "all" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>{contacts.length}</span>
              </button>

              {/* Named groups */}
              {groups.map((g, idx) => (
                <div key={g.id} className="group/pill flex items-center">
                  <button
                    className={`flex-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${String(activeGroup) === String(g.id) ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                    onClick={() => setActiveGroup(g.id)}
                  >
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: groupColorForIndex(idx) }}
                    />
                    <span className="truncate flex-1 text-left">{g.name}</span>
                    <span className={`text-xs ${String(activeGroup) === String(g.id) ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                      {contacts.filter((c) => String(c.group_id) === String(g.id)).length}
                    </span>
                  </button>
                  {canEdit(user) && (
                    <div className="hidden group-hover/pill:flex gap-0.5 pr-1">
                      <button
                        onClick={() => { setEditingGroup(g); setGroupDialog(true); }}
                        className="rounded p-1 hover:bg-accent"
                        title="Edit group"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      {isAdmin(user) && (
                        <button
                          onClick={() => deleteGroup(g)}
                          className="rounded p-1 hover:bg-destructive/20 text-destructive"
                          title="Delete group"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Ungrouped */}
              {ungroupedCount > 0 && (
                <button
                  className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${activeGroup === "ungrouped" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                  onClick={() => setActiveGroup("ungrouped")}
                >
                  <ContactRound className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1 text-left">Ungrouped</span>
                  <span className={`text-xs ${activeGroup === "ungrouped" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>{ungroupedCount}</span>
                </button>
              )}
            </div>
          </aside>
        )}

        {/* Main content */}
        <div className="min-w-0 flex-1 space-y-4">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contacts, companies, email…"
              />
            </div>

            {/* Bulk selection toolbar */}
            {selected.size > 0 && (
              <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm">
                <span className="font-medium">{selected.size} selected</span>
                {canEdit(user) && groups.length > 0 && (
                  <Button size="sm" variant="outline" onClick={() => setBulkAssignOpen(true)}>
                    <Tag className="mr-1.5 h-3.5 w-3.5" /> Assign to group
                  </Button>
                )}
                <button onClick={clearSelection} className="rounded p-1 hover:bg-accent ml-1" title="Clear selection">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Add / Edit Contact form */}
          {form && (
            <form onSubmit={save} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3">
              {[["name", "Name"], ["email", "Email"], ["telephone", "Telephone"], ["company", "Company"], ["address", "Address"]].map(([key, label]) => (
                <label key={key} className="space-y-1 text-sm">
                  <span>{label}</span>
                  <Input
                    required={key === "name"}
                    type={key === "email" ? "email" : "text"}
                    value={form[key] || ""}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  />
                </label>
              ))}
              {/* Link to site */}
              <label className="space-y-1 text-sm">
                <span>Link to site</span>
                <select
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={form.site_id || ""}
                  onChange={(e) => setForm({ ...form, site_id: e.target.value })}
                >
                  <option value="">Match by address automatically</option>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.site_name}</option>)}
                </select>
              </label>
              {/* Assign to group */}
              <label className="space-y-1 text-sm">
                <span>Contact group</span>
                <select
                  className="h-10 w-full rounded-md border bg-background px-3"
                  value={form.group_id || ""}
                  onChange={(e) => setForm({ ...form, group_id: e.target.value })}
                >
                  <option value="">No group</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
              <div className="flex items-end gap-2">
                <Button type="submit">Save</Button>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
              </div>
            </form>
          )}

          {/* Contact table */}
          {loading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">Loading contacts…</div>
          ) : groupedView && groupedContacts ? (
            // Grouped view
            <div className="space-y-4">
              {groupedContacts.length === 0 && (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  <ContactRound className="mx-auto mb-2 h-8 w-8" />
                  {contacts.length ? "No contacts match your search." : "No contacts found."}
                </div>
              )}
              {groupedContacts.map(({ group: g, contacts: gContacts }, idx) => {
                const colorIdx = groups.findIndex((x) => x.id === g.id);
                const color = g.id === "__ungrouped__" ? "#94a3b8" : groupColorForIndex(colorIdx >= 0 ? colorIdx : idx);
                const collapsed = collapsedGroups.has(g.id);
                return (
                  <div key={g.id} className="rounded-xl border bg-card overflow-hidden">
                    {/* Group header */}
                    <button
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                      onClick={() => toggleGroupCollapse(g.id)}
                    >
                      <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: color }} />
                      <span className="font-semibold flex-1">{g.name}</span>
                      <span className="text-xs text-muted-foreground mr-2">{gContacts.length} contact{gContacts.length === 1 ? "" : "s"}</span>
                      {collapsed
                        ? <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        : <ChevronDown className="h-4 w-4 text-muted-foreground" />
                      }
                    </button>
                    {!collapsed && (
                      <div className="overflow-x-auto border-t">
                        <table className="w-full text-sm">
                          {tableHead}
                          <tbody className="divide-y">
                            {renderRows(gContacts)}
                          </tbody>
                        </table>
                        {gContacts.length === 0 && (
                          <div className="py-6 text-center text-sm text-muted-foreground">No contacts in this group.</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            // Flat view
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                {tableHead}
                <tbody className="divide-y">
                  {renderRows(filtered)}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  <ContactRound className="mx-auto mb-2 h-8 w-8" />
                  {contacts.length ? "No contacts match your search." : "No contacts found."}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dialogs */}
      <ContactGroupDialog
        open={groupDialog}
        onOpenChange={setGroupDialog}
        group={editingGroup}
        onSaved={load}
      />
      <BulkAssignDialog
        open={bulkAssignOpen}
        onOpenChange={setBulkAssignOpen}
        groups={groups}
        selectedIds={selected}
        onDone={() => { clearSelection(); load(); }}
      />
    </div>
  );
}
