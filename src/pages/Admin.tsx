import { useEffect, useState } from "react";
import { applyRouteHead, resetHomeHead } from "@/lib/seo-head";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { RefreshCw, ArrowLeft, Trash2, Pencil, Eye, EyeOff, CheckCheck, Plus, Copy, Loader2, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import AdminLogin, { SignOutButton } from "@/components/AdminLogin";

type Event = {
  id: string;
  title: string;
  date: string;
  end_date: string | null;
  location: string | null;
  description: string | null;
  organizer: string | null;
  source_url: string | null;
  published: boolean;
  created_at: string;
};

type SortKey = "date-asc" | "date-desc" | "added-desc" | "added-asc";

// --- Duplicate detection -------------------------------------------------
// Two events are duplicates when they fall on the same calendar day and their
// titles share ≥60% of their significant words.
const titleTokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2)
  );

const isDuplicate = (a: Event, b: Event) => {
  const ta = titleTokens(a.title);
  const tb = titleTokens(b.title);
  if (!ta.size || !tb.size) return false;
  const overlap = [...ta].filter((t) => tb.has(t)).length;
  return overlap / Math.min(ta.size, tb.size) >= 0.6;
};

// Richer record wins when merging (more description / has location / published).
const richness = (e: Event) =>
  (e.description?.length || 0) + (e.location ? 50 : 0) + (e.published ? 25 : 0);

type DupGroup = { id: string; events: Event[] };

// Per-duplicate user decision: what to do with each non-kept event in a group.
type DropAction = "merge" | "delete" | "skip";
type GroupDecision = { keepId: string; actions: Record<string, DropAction> };

const findDuplicateGroups = (events: Event[]): DupGroup[] => {
  const byDay = new Map<string, Event[]>();
  for (const e of events) {
    const day = e.date.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) || []), e]);
  }
  const groups: DupGroup[] = [];
  for (const list of byDay.values()) {
    const used = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      if (used.has(list[i].id)) continue;
      const cluster = [list[i]];
      for (let j = i + 1; j < list.length; j++) {
        if (used.has(list[j].id)) continue;
        if (isDuplicate(list[i], list[j])) {
          cluster.push(list[j]);
          used.add(list[j].id);
        }
      }
      if (cluster.length > 1) {
        // Richest record is only the *suggested* keeper — the user can change it.
        const sorted = [...cluster].sort((a, b) => richness(b) - richness(a));
        groups.push({ id: sorted[0].id, events: sorted });
      }
    }
  }
  return groups;
};

const AdminPanel = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [editForm, setEditForm] = useState<Partial<Event>>({});
  const [newSource, setNewSource] = useState({ name: "", url: "", source_type: "recurring" });
  const [sortKey, setSortKey] = useState<SortKey>("date-asc");
  const [dupGroups, setDupGroups] = useState<DupGroup[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, GroupDecision>>({});
  const [merging, setMerging] = useState(false);
  // Manual dedup: events ticked in the table are merged as one ad-hoc group.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotes, setAiNotes] = useState<Record<string, string>>({});




  useEffect(() => {
    applyRouteHead({
      path: "/admin",
      title: "Admin · Prospera.events",
      description: "Internal admin dashboard for managing event sources and published events on Prospera.events.",
      noindex: true,
    });
    return () => resetHomeHead();
  }, []);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["sources"] });
    queryClient.invalidateQueries({ queryKey: ["scrape-logs"] });
    queryClient.invalidateQueries({ queryKey: ["admin-events"] });
    queryClient.invalidateQueries({ queryKey: ["events"] });
  };

  const invoke = (body: any) => api.scrape(body);

  const { data: sources } = useQuery({
    queryKey: ["sources"],
    queryFn: () => api.adminData<any[]>("sources"),
  });

  const { data: logs } = useQuery({
    queryKey: ["scrape-logs"],
    queryFn: () => api.adminData<any[]>("logs"),
  });

  const { data: events } = useQuery({
    queryKey: ["admin-events"],
    queryFn: () => api.adminData<Event[]>("events"),
  });

  const scrapeMutation = useMutation({
    mutationFn: async (sourceId?: string) => invoke(sourceId ? { source_id: sourceId } : {}),
    onSuccess: (data) => {
      toast({ title: "Scrape complete", description: data.results?.map((r: any) => `${r.source}: ${r.status}`).join(", ") });
      invalidateAll();
    },
    onError: (err) => toast({ title: "Scrape failed", description: err.message, variant: "destructive" }),
  });

  const actionMutation = useMutation({
    mutationFn: invoke,
    onSuccess: () => {
      toast({ title: "Done" });
      invalidateAll();
    },
    onError: (err) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const openEdit = (e: Event) => {
    setEditingEvent(e);
    setEditForm({
      title: e.title,
      date: e.date ? format(parseISO(e.date), "yyyy-MM-dd'T'HH:mm") : "",
      end_date: e.end_date ? format(parseISO(e.end_date), "yyyy-MM-dd'T'HH:mm") : "",
      location: e.location || "",
      description: e.description || "",
      organizer: e.organizer || "",
      source_url: e.source_url || "",
    });
  };

  const saveEdit = () => {
    if (!editingEvent) return;
    const updates: any = { ...editForm };
    if (updates.date) updates.date = new Date(updates.date).toISOString();
    if (updates.end_date) updates.end_date = new Date(updates.end_date).toISOString();
    else updates.end_date = null;
    actionMutation.mutate({ action: "update_event", event_id: editingEvent.id, updates });
    setEditingEvent(null);
  };

  // Scan the full event list for same-day near-identical titles and pre-fill
  // a default decision per group (richest record kept, others merged in).
  const scanDuplicates = () => {
    const groups = findDuplicateGroups(events || []);
    setDupGroups(groups);
    const init: Record<string, GroupDecision> = {};
    for (const g of groups) {
      const keepId = g.events[0].id;
      init[g.id] = {
        keepId,
        actions: Object.fromEntries(
          g.events.filter((e) => e.id !== keepId).map((e) => [e.id, "merge" as DropAction])
        ),
      };
    }
    setDecisions(init);
    if (groups.length === 0) toast({ title: "No duplicates found" });
  };

  // Change which record is kept in a group; every other record defaults to merge.
  const setKeep = (g: DupGroup, keepId: string) =>
    setDecisions((prev) => ({
      ...prev,
      [g.id]: {
        keepId,
        actions: Object.fromEntries(
          g.events
            .filter((e) => e.id !== keepId)
            .map((e) => [e.id, prev[g.id]?.actions[e.id] ?? "merge"])
        ),
      },
    }));

  const setAction = (groupId: string, eventId: string, action: DropAction) =>
    setDecisions((prev) => ({
      ...prev,
      [groupId]: { ...prev[groupId], actions: { ...prev[groupId].actions, [eventId]: action } },
    }));

  // Apply the user's choices: fill the kept record's empty fields from every
  // "merge" duplicate, then delete the merged/deleted ones. "skip" is untouched.
  const applyDecisions = async () => {
    if (!dupGroups?.length) return;
    setMerging(true);
    try {
      let removed = 0;
      let touched = 0;
      for (const g of dupGroups) {
        const d = decisions[g.id];
        if (!d) continue;
        const keep = g.events.find((e) => e.id === d.keepId);
        if (!keep) continue;
        const toMerge = g.events.filter((e) => d.actions[e.id] === "merge");
        const toDelete = g.events.filter((e) => d.actions[e.id] === "delete");
        if (!toMerge.length && !toDelete.length) continue;
        touched++;

        const updates: any = {};
        for (const m of toMerge) {
          if (!keep.description && m.description) updates.description = m.description;
          if (!keep.location && m.location) updates.location = m.location;
          if (!keep.organizer && m.organizer) updates.organizer = m.organizer;
          if (!keep.source_url && m.source_url) updates.source_url = m.source_url;
        }
        if (Object.keys(updates).length) {
          await invoke({ action: "update_event", event_id: keep.id, updates });
        }
        for (const e of [...toMerge, ...toDelete]) {
          await invoke({ action: "delete_event", event_id: e.id });
          removed++;
        }
      }
      toast({ title: `Applied to ${touched} group(s)`, description: `${removed} event(s) removed` });
      setDupGroups(null);
      setDecisions({});
      setSelectedIds([]);
      setAiNotes({});
      invalidateAll();

    } catch (err: any) {
      toast({ title: "Merge failed", description: err.message, variant: "destructive" });
    } finally {
      setMerging(false);
    }
  };

  // Build an ad-hoc duplicate group out of the events ticked in the table, so
  // records the automatic scan did not pair up can still be merged by hand.
  const mergeSelectedManually = () => {
    const picked = (events || []).filter((e) => selectedIds.includes(e.id));
    if (picked.length < 2) {
      toast({ title: "Pick at least 2 events to merge", variant: "destructive" });
      return;
    }
    const sorted = [...picked].sort((a, b) => richness(b) - richness(a));
    const group: DupGroup = { id: `manual-${sorted[0].id}`, events: sorted };
    setDupGroups([group]);
    setDecisions({
      [group.id]: {
        keepId: sorted[0].id,
        actions: Object.fromEntries(sorted.slice(1).map((e) => [e.id, "merge" as DropAction])),
      },
    });
  };

  // Ask the AI to review the open groups and pre-fill keeper + per-event actions.
  const askAi = async () => {
    if (!dupGroups?.length) return;
    setAiLoading(true);
    try {
      const data = await api.aiDedup({ groups: dupGroups.map((g) => ({ id: g.id, events: g.events })) });
      if (data?.error) throw new Error(data.error);
      const next = { ...decisions };
      const notes: Record<string, string> = {};
      for (const d of data?.decisions || []) {
        const g = dupGroups.find((x) => x.id === d.group_id);
        if (!g || !g.events.some((e) => e.id === d.keep_id)) continue;
        next[g.id] = {
          keepId: d.keep_id,
          actions: Object.fromEntries(
            g.events
              .filter((e) => e.id !== d.keep_id)
              .map((e) => [
                e.id,
                ((d.actions || []).find((a: any) => a.id === e.id)?.action ?? "merge") as DropAction,
              ]),
          ),
        };
        if (d.reason) notes[g.id] = d.reason;
      }
      setDecisions(next);
      setAiNotes(notes);
      toast({ title: "AI suggestions applied", description: "Review before applying." });
    } catch (err: any) {
      toast({ title: "AI review failed", description: err.message, variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };


  const addSource = () => {
    if (!newSource.name || !newSource.url) return;
    actionMutation.mutate({ action: "add_source", ...newSource });
    setNewSource({ name: "", url: "", source_type: "recurring" });
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-5 flex items-center gap-4">
          <Link to="/"><Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button></Link>
          <div>
            <h1 className="text-2xl font-bold text-primary">Admin Panel</h1>
            <p className="text-sm text-muted-foreground">Manage scraping and events</p>
          </div>
          <div className="ml-auto"><SignOutButton /></div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* Sources */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-lg">Sources</CardTitle>
            <Button onClick={() => scrapeMutation.mutate(undefined)} disabled={scrapeMutation.isPending} size="sm">
              <RefreshCw className={`h-4 w-4 mr-1 ${scrapeMutation.isPending ? "animate-spin" : ""}`} />
              Scrape All
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Add source form */}
            <div className="flex gap-2 items-end flex-wrap">
              <Input placeholder="Name" value={newSource.name} onChange={(e) => setNewSource({ ...newSource, name: e.target.value })} className="w-40" />
              <Input placeholder="URL" value={newSource.url} onChange={(e) => setNewSource({ ...newSource, url: e.target.value })} className="flex-1 min-w-[200px]" />
              <Select value={newSource.source_type} onValueChange={(v) => setNewSource({ ...newSource, source_type: v })}>
                <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="recurring">Recurring</SelectItem>
                  <SelectItem value="one_time">One-time</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" onClick={addSource} disabled={actionMutation.isPending}><Plus className="h-4 w-4 mr-1" />Add</Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>URL</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Last Scraped</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources?.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">{s.url}</TableCell>
                    <TableCell><Badge variant={s.source_type === "recurring" ? "default" : "secondary"}>{s.source_type}</Badge></TableCell>
                    <TableCell className="text-muted-foreground text-sm">{s.last_scraped_at ? format(parseISO(s.last_scraped_at), "MMM d, h:mm a") : "Never"}</TableCell>
                    <TableCell className="flex gap-1">
                      <Button variant="outline" size="sm" onClick={() => scrapeMutation.mutate(s.id)} disabled={scrapeMutation.isPending}>Scrape</Button>
                      <Button variant="ghost" size="icon" onClick={() => actionMutation.mutate({ action: "delete_source", source_id: s.id })} className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Scrape Logs */}
        <Card>
          <CardHeader><CardTitle className="text-lg">Recent Scrape Logs</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Found</TableHead>
                  <TableHead>Added</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs?.map((log: any) => (
                  <TableRow key={log.id}>
                    <TableCell>{log.sources?.name || "—"}</TableCell>
                    <TableCell><Badge variant={log.status === "completed" ? "default" : log.status === "failed" ? "destructive" : "secondary"}>{log.status}</Badge></TableCell>
                    <TableCell>{log.events_found}</TableCell>
                    <TableCell>{log.events_added}</TableCell>
                    <TableCell>{log.events_updated}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{format(parseISO(log.started_at), "MMM d, h:mm a")}</TableCell>
                  </TableRow>
                ))}
                {(!logs || logs.length === 0) && (
                  <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">No scrape logs yet</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* Events */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-lg">All Events ({events?.length || 0})</CardTitle>
            <div className="flex items-center gap-2">
              <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                <SelectTrigger className="w-[180px] h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="date-asc">Event date ↑</SelectItem>
                  <SelectItem value="date-desc">Event date ↓</SelectItem>
                  <SelectItem value="added-desc">Added (newest)</SelectItem>
                  <SelectItem value="added-asc">Added (oldest)</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={scanDuplicates} className="min-w-[220px]">
                <Copy className="h-4 w-4 mr-2" />Find duplicates
              </Button>
              <Button
                variant="outline"
                onClick={mergeSelectedManually}
                disabled={selectedIds.length < 2}
                className="min-w-[200px]"
              >
                <Sparkles className="h-4 w-4 mr-2" />Merge selected ({selectedIds.length})
              </Button>
              <Button size="sm" onClick={() => actionMutation.mutate({ action: "publish_all" })} disabled={actionMutation.isPending}>
                <CheckCheck className="h-4 w-4 mr-1" />Publish All
              </Button>


            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"></TableHead>
                  <TableHead>Title</TableHead>

                  <TableHead className="cursor-pointer" onClick={() => setSortKey(sortKey === "date-asc" ? "date-desc" : "date-asc")}>
                    Date {sortKey === "date-asc" ? "↑" : sortKey === "date-desc" ? "↓" : ""}
                  </TableHead>
                  <TableHead className="cursor-pointer" onClick={() => setSortKey(sortKey === "added-desc" ? "added-asc" : "added-desc")}>
                    Added {sortKey === "added-desc" ? "↓" : sortKey === "added-asc" ? "↑" : ""}
                  </TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...(events || [])].sort((a, b) => {
                  switch (sortKey) {
                    case "date-desc": return new Date(b.date).getTime() - new Date(a.date).getTime();
                    case "added-desc": return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
                    case "added-asc": return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
                    default: return new Date(a.date).getTime() - new Date(b.date).getTime();
                  }
                }).map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Select ${e.title} for manual merge`}
                        checked={selectedIds.includes(e.id)}
                        onChange={(ev) =>
                          setSelectedIds((prev) =>
                            ev.target.checked ? [...prev, e.id] : prev.filter((id) => id !== e.id),
                          )
                        }
                      />
                    </TableCell>
                    <TableCell className="font-medium max-w-[200px] truncate">{e.title}</TableCell>

                    <TableCell className="text-sm">{format(parseISO(e.date), "MMM d, yyyy")}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{format(parseISO(e.created_at), "MMM d, yyyy")}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{e.location || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={e.published ? "default" : "outline"}>
                        {e.published ? "Published" : "Draft"}
                      </Badge>
                    </TableCell>
                    <TableCell className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={e.published ? "Unpublish" : "Publish"}
                        onClick={() => actionMutation.mutate({ action: e.published ? "unpublish_event" : "publish_event", event_id: e.id })}
                      >
                        {e.published ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(e)}><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => actionMutation.mutate({ action: "delete_event", event_id: e.id })} className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </main>

      {/* Duplicate review dialog — the user picks the keeper and the fate of each duplicate */}
      <Dialog open={!!dupGroups && dupGroups.length > 0} onOpenChange={(open) => !open && setDupGroups(null)}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Duplicate review ({dupGroups?.length || 0} group(s))</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Choose which record to keep, then decide what happens to each duplicate:
            <strong> Merge</strong> fills empty fields of the kept event and deletes the duplicate,
            <strong> Delete</strong> removes it outright, <strong>Keep both</strong> leaves it alone.
            Use <strong>Ask AI</strong> to let the model pick the keeper and the actions for you.
          </p>
          <div className="space-y-3 max-h-[55vh] overflow-y-auto text-sm">
            {dupGroups?.map((g) => {
              const d = decisions[g.id];
              return (
                <div key={g.id} className="rounded-md border p-3 space-y-2">
                  <p className="text-xs text-muted-foreground">{format(parseISO(g.events[0].date), "MMM d, yyyy")}</p>
                  {aiNotes[g.id] ? (
                    <p className="text-xs italic text-muted-foreground">AI: {aiNotes[g.id]}</p>
                  ) : null}

                  {g.events.map((e) => {
                    const isKeep = d?.keepId === e.id;
                    return (
                      <div key={e.id} className="flex items-center gap-3 flex-wrap">
                        <label className="flex items-center gap-2 flex-1 min-w-[200px] cursor-pointer">
                          <input
                            type="radio"
                            name={`keep-${g.id}`}
                            checked={isKeep}
                            onChange={() => setKeep(g, e.id)}
                          />
                          <span className={isKeep ? "font-medium" : ""}>
                            {e.title}
                            <span className="text-xs text-muted-foreground ml-2">
                              {format(parseISO(e.date), "h:mm a")}
                              {e.location ? ` · ${e.location}` : ""}
                              {e.published ? " · Published" : " · Draft"}
                            </span>
                          </span>
                        </label>
                        {isKeep ? (
                          <Badge>Keep</Badge>
                        ) : (
                          <Select
                            value={d?.actions[e.id] || "merge"}
                            onValueChange={(v) => setAction(g.id, e.id, v as DropAction)}
                          >
                            <SelectTrigger className="w-[150px] h-8"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="merge">Merge & remove</SelectItem>
                              <SelectItem value="delete">Delete</SelectItem>
                              <SelectItem value="skip">Keep both</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDupGroups(null)}>Cancel</Button>
            <Button variant="secondary" onClick={askAi} disabled={aiLoading}>
              {aiLoading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1" />}
              Ask AI
            </Button>
            <Button onClick={applyDecisions} disabled={merging}>
              {merging ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
              Apply choices
            </Button>
          </DialogFooter>

        </DialogContent>
      </Dialog>


      {/* Edit Dialog */}

      <Dialog open={!!editingEvent} onOpenChange={(open) => !open && setEditingEvent(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Edit Event</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input placeholder="Title" value={editForm.title || ""} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-sm text-muted-foreground">Start</label>
                <Input type="datetime-local" value={editForm.date || ""} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })} />
              </div>
              <div>
                <label className="text-sm text-muted-foreground">End</label>
                <Input type="datetime-local" value={editForm.end_date || ""} onChange={(e) => setEditForm({ ...editForm, end_date: e.target.value })} />
              </div>
            </div>
            <Input placeholder="Location" value={editForm.location || ""} onChange={(e) => setEditForm({ ...editForm, location: e.target.value })} />
            <Input placeholder="Organizer" value={editForm.organizer || ""} onChange={(e) => setEditForm({ ...editForm, organizer: e.target.value })} />
            <Textarea placeholder="Description" value={editForm.description || ""} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
            <Input placeholder="Source URL" value={editForm.source_url || ""} onChange={(e) => setEditForm({ ...editForm, source_url: e.target.value })} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingEvent(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={actionMutation.isPending}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

// SEO head is set before sign-in too, so /admin is never indexed.
const Admin = () => {
  useEffect(() => {
    applyRouteHead({ path: "/admin", title: "Admin · Prospera.events", description: "Internal admin dashboard.", noindex: true });
    return () => resetHomeHead();
  }, []);
  return (
    <AdminLogin>
      <AdminPanel />
    </AdminLogin>
  );
};

export default Admin;
