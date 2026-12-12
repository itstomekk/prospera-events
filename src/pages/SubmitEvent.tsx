import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Loader2, ArrowLeft, Check, Sparkles, AlertCircle, Trash2 } from "lucide-react";
import { useNavigate, Link } from "react-router-dom";
import { applyRouteHead, resetHomeHead } from "@/lib/seo-head";
import { eventPath } from "@/lib/event-slug";
import logo from "@/assets/prospera-events-logo.png";

type ParsedEvent = {
  title: string;
  date: string | null;
  end_date: string | null;
  location: string | null;
  description: string | null;
  organizer: string | null;
  source_url: string | null;
  missing?: string[];
};

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  // datetime-local expects "YYYY-MM-DDTHH:MM"; trim TZ.
  const m = iso.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
  return m ? m[1] : "";
};

const SubmitEvent = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [submittedCount, setSubmittedCount] = useState(0);
  const [input, setInput] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [drafts, setDrafts] = useState<ParsedEvent[]>([]);
  const [publishingIdx, setPublishingIdx] = useState<number | null>(null);
  // Set once an event is published — shows the success panel and triggers the redirect.
  const [published, setPublished] = useState<{ title: string; path: string } | null>(null);

  useEffect(() => {
    applyRouteHead({
      path: "/submit",
      title: "Submit an Event | Prospera.events",
      description:
        "Add an event to the Prospera.events calendar — paste a link, details, or both. We parse it for you.",
    });
    return () => resetHomeHead();
  }, []);

  // Redirect to the freshly created event page after 2 seconds.
  useEffect(() => {
    if (!published) return;
    const t = setTimeout(() => navigate(published.path), 2000);
    return () => clearTimeout(t);
  }, [published, navigate]);


  const handleParse = async () => {
    if (!input.trim()) return;
    setIsParsing(true);
    setDrafts([]);
    try {
      const { data, error } = await api
        .parseInput(input)
        .then((data) => ({ data, error: null as Error | null }))
        .catch((error: Error) => ({ data: null as any, error }));
      if (error || !data?.success) {
        toast({
          title: "Couldn't parse",
          description: data?.error || error?.message || "Try adding more details",
          variant: "destructive",
        });
        return;
      }
      const events = (data.events || []) as ParsedEvent[];
      if (events.length === 0) {
        toast({
          title: "No events found",
          description: "Add a title and date, or a clearer link.",
          variant: "destructive",
        });
        return;
      }
      setDrafts(events);
      toast({
        title: `Found ${events.length} event${events.length > 1 ? "s" : ""}`,
        description: "Review below and publish.",
      });
    } finally {
      setIsParsing(false);
    }
  };

  const updateDraft = (idx: number, patch: Partial<ParsedEvent>) => {
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const removeDraft = (idx: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== idx));
  };

  const publishDraft = async (idx: number) => {
    const d = drafts[idx];
    if (!d.title || !d.date) {
      toast({
        title: "Missing required info",
        description: "Title and start date are required.",
        variant: "destructive",
      });
      return;
    }
    setPublishingIdx(idx);
    try {
      const { data, error } = await api
        .submitEvent({
          title: d.title,
          date: new Date(d.date).toISOString(),
          end_date: d.end_date ? new Date(d.end_date).toISOString() : null,
          location: d.location || null,
          description: d.description || null,
          organizer: d.organizer || null,
          source_url: d.source_url || null,
        })
        .then((data) => ({ data, error: null as Error | null }))
        .catch((error: Error) => ({ data: null as any, error }));
      if (error || !data?.success) {
        throw new Error(data?.error || error?.message || "Submission failed");
      }
      setSubmittedCount((c) => c + 1);
      removeDraft(idx);
      const created = data.event ?? {};
      setPublished({
        title: created.title || d.title,
        path: eventPath(created.id ?? "", created.title || d.title, created.date || d.date!),
      });
      toast({ title: "Published!" });
    } catch (e) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally {
      setPublishingIdx(null);
    }
  };

  const reset = () => {
    setInput("");
    setDrafts([]);
    setPublished(null);
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Same top navbar as the calendar */}
      <header className="border-b bg-card/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-2xl mx-auto px-4 py-2.5 flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity" aria-label="Prospera.events home">
            <img src={logo} alt="Prospera.events" className="h-8 w-auto" />
          </Link>
          <Button variant="ghost" size="sm" onClick={() => navigate("/")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Back
          </Button>
          <h1 className="text-lg font-semibold">Submit Event</h1>
          {submittedCount > 0 && (
            <span className="ml-auto inline-flex items-center gap-1 text-sm text-primary">
              <Check className="h-4 w-4" /> {submittedCount} published
            </span>
          )}
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {published && (
          <Card className="border-primary">
            <CardContent className="py-6 text-center space-y-2">
              <p className="text-lg font-semibold text-primary inline-flex items-center gap-2 justify-center">
                <Check className="h-5 w-5" /> Published
              </p>
              <p className="text-sm text-muted-foreground">
                Taking you to the event page in 2 seconds…
              </p>
              <Link to={published.path} className="text-primary underline font-medium break-words">
                {published.title}
              </Link>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              Paste a link, details, or both
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Label htmlFor="submit-input" className="sr-only">
              Event link or details
            </Label>
            <Textarea
              id="submit-input"
              aria-label="Event link or details"
              placeholder={
                "Paste anything — an event URL, a flyer description, an email, or a list of events.\n\nA good submission includes:\n• Title\n• Date\n• Start time (and end time)\n• Location / venue\n• Description & more details\n• Organizer and a link\n\nExample:\nYoga at Duna on Tue May 19, 8:00–9:00am — bring a mat. Organized by Dharma Studio. https://example.com/yoga"
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={9}
            />
            <p className="text-xs text-muted-foreground">
              Don't worry about formatting — Prospera.events will parse the link and details you provide. The more you
              give us (title, date, time, location, description), the better the listing. If anything's missing we'll
              ask you to fill it in before publishing.
            </p>
            <div className="flex gap-2">
              <Button onClick={handleParse} disabled={isParsing || !input.trim()}>
                {isParsing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                {drafts.length > 0 ? "Re-parse" : "Parse"}
              </Button>
              {(input || drafts.length > 0) && (
                <Button variant="ghost" onClick={reset}>
                  Clear
                </Button>
              )}
            </div>
          </CardContent>
        </Card>


        {drafts.length > 0 && (
          <div className="space-y-4">
            <h2 className="text-sm font-medium text-muted-foreground">
              Review {drafts.length} event{drafts.length > 1 ? "s" : ""} before publishing
            </h2>
            {drafts.map((d, idx) => {
              const missingDate = !d.date;
              const missingLocation = !d.location;
              return (
                <Card key={idx}>
                  <CardHeader className="flex flex-row items-start justify-between space-y-0 gap-2">
                    <CardTitle className="text-base">Event {idx + 1}</CardTitle>
                    <Button variant="ghost" size="sm" onClick={() => removeDraft(idx)} aria-label="Remove">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {(missingDate || missingLocation) && (
                      <div className="flex items-start gap-2 rounded-md border border-orange-300 bg-orange-50 dark:bg-orange-950/20 p-3 text-sm">
                        <AlertCircle className="h-4 w-4 mt-0.5 text-orange-600 dark:text-orange-400 shrink-0" />
                        <div>
                          <p className="font-medium">Missing info — please fill in:</p>
                          <ul className="list-disc list-inside text-muted-foreground">
                            {missingDate && <li>Start date & time</li>}
                            {missingLocation && <li>Location</li>}
                          </ul>
                        </div>
                      </div>
                    )}
                    <Field label="Title *" value={d.title} onChange={(v) => updateDraft(idx, { title: v })} />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field
                        label="Start *"
                        type="datetime-local"
                        value={toLocalInput(d.date)}
                        onChange={(v) => updateDraft(idx, { date: v ? `${v}:00-06:00` : null })}
                      />
                      <Field
                        label="End"
                        type="datetime-local"
                        value={toLocalInput(d.end_date)}
                        onChange={(v) => updateDraft(idx, { end_date: v ? `${v}:00-06:00` : null })}
                      />
                    </div>
                    <Field label="Location" value={d.location || ""} onChange={(v) => updateDraft(idx, { location: v })} />
                    <Field label="Organizer" value={d.organizer || ""} onChange={(v) => updateDraft(idx, { organizer: v })} />
                    <Field label="Source URL" value={d.source_url || ""} onChange={(v) => updateDraft(idx, { source_url: v })} />
                    <div className="space-y-2">
                      <Label htmlFor={`desc-${idx}`}>Description</Label>
                      <Textarea
                        id={`desc-${idx}`}
                        value={d.description || ""}
                        onChange={(e) => updateDraft(idx, { description: e.target.value })}
                        rows={4}
                        maxLength={500}
                      />
                    </div>
                    <Button
                      onClick={() => publishDraft(idx)}
                      disabled={publishingIdx === idx || !d.title || !d.date}
                      className="w-full"
                    >
                      {publishingIdx === idx ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                      Submit
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

    </div>
  );
};

const Field = ({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) => {
  const id = `f-${label.replace(/\W/g, "-")}-${Math.random().toString(36).slice(2, 7)}`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
};

export default SubmitEvent;
