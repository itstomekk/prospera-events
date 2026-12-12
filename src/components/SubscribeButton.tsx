import { useState } from "react";
import { Calendar, Copy, Check, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";

// Feeds are Pages Functions on this site (same origin as the page).
const ORIGIN = typeof window !== "undefined" ? window.location.origin : "https://prospera.events";
// Pretty filename suffix → most calendar apps (incl. Google) use this as the
// initial display name when X-WR-CALNAME isn't picked up.
const ICS_PATH = "/calendar-ics/Prospera.Events.ics";
const ICS_HTTPS = `${ORIGIN}${ICS_PATH}`;
const ICS_WEBCAL = ICS_HTTPS.replace(/^https?:/, "webcal:");
// One-click "Add to Google Calendar" for external ICS feeds. The cid value
// must be the webcal:// (or https) URL, URL-encoded.
const GOOGLE_ADD = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(ICS_WEBCAL)}`;
// RSS 2.0 feed of the same upcoming events.
const RSS_URL = `${ORIGIN}/rss.xml`;

interface SubscribeButtonProps {
  /** Optional CSV export, offered inside this popover. */
  onDownloadCSV?: () => void;
}

const SubscribeButton = ({ onDownloadCSV }: SubscribeButtonProps) => {
  const [copied, setCopied] = useState(false);


  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ICS_HTTPS);
      setCopied(true);
      toast.success("Calendar URL copied — paste it in your calendar app");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Long-press the link to copy manually.");
    }
  };


  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Subscribe in calendar">
          <Calendar className="h-4 w-4 mr-2" aria-hidden="true" /> Subscribe
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80" align="end">
        <div className="space-y-3">
          <div>
            <h4 className="font-semibold text-sm">Subscribe to events</h4>
            <p className="text-xs text-muted-foreground mt-1">
              Your calendar app will auto-refresh — new events appear without you doing anything.
            </p>
          </div>
          <button
            type="button"
            onClick={copy}
            className="w-full text-xs px-3 py-2 rounded-md border bg-muted/40 hover:bg-accent transition-colors flex items-center justify-between gap-2"
          >
            <span className="truncate text-left font-mono">{ICS_HTTPS}</span>
            {copied ? <Check className="h-4 w-4 shrink-0 text-primary" /> : <Copy className="h-4 w-4 shrink-0" />}
          </button>
          <div className="space-y-2">
            <a
              href={GOOGLE_ADD}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full text-sm px-3 py-2 rounded-md border hover:bg-accent transition-colors"
            >
              <div className="font-medium">Add to Google Calendar</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                One click — Google opens with a confirm dialog.
              </div>
            </a>
            <a
              href={ICS_WEBCAL}
              className="block w-full text-sm px-3 py-2 rounded-md border hover:bg-accent transition-colors"
            >
              <div className="font-medium">Apple Calendar / Outlook</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                One-click subscribe via webcal://
              </div>
            </a>
            {/* RSS 2.0 feed for feed readers and AI agents */}
            <a
              href={RSS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full text-sm px-3 py-2 rounded-md border hover:bg-accent transition-colors"
            >
              <div className="font-medium">RSS feed</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                For feed readers and automations
              </div>
            </a>

            {onDownloadCSV && (
              <button
                type="button"
                onClick={onDownloadCSV}
                className="block w-full text-left text-sm px-3 py-2 rounded-md border hover:bg-accent transition-colors"
              >
                <div className="font-medium flex items-center gap-2">
                  <Download className="h-4 w-4" aria-hidden="true" /> Download CSV
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  One-off export of the events currently shown
                </div>
              </button>
            )}
          </div>

        </div>
      </PopoverContent>
    </Popover>
  );
};

export default SubscribeButton;
