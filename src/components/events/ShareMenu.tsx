import { useState } from "react";
import { Share2, Link2, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface ShareMenuProps {
  url: string;
  title: string;
  text?: string;
  /** Trigger label shown next to the icon. Defaults to "Share". */
  label?: string;
  className?: string;
}

const ShareMenu = ({ url, title, text, label = "Share", className }: ShareMenuProps) => {
  const [copied, setCopied] = useState(false);
  const shareText = text || title;
  const enc = encodeURIComponent;
  const wa = `https://wa.me/?text=${enc(`${shareText} — ${url}`)}`;
  const tg = `https://t.me/share/url?url=${enc(url)}&text=${enc(shareText)}`;
  const x = `https://twitter.com/intent/tweet?url=${enc(url)}&text=${enc(shareText)}`;
  // Instagram has no web share intent; we copy and open instagram.com.
  const ig = `https://www.instagram.com/`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  return (
    <Popover>
      <PopoverTrigger
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1.5 text-sm font-medium px-3 h-8 rounded-md border hover:bg-accent transition-colors ${className || ""}`}
      >
        <Share2 className="h-3.5 w-3.5" />
        {label}
      </PopoverTrigger>
      <PopoverContent
        onClick={(e) => e.stopPropagation()}
        className="w-56 p-2"
        align="start"
      >
        <div className="grid grid-cols-4 gap-1">
          <a href={wa} target="_blank" rel="noopener noreferrer" title="WhatsApp"
             className="flex flex-col items-center justify-center gap-1 rounded-md p-2 hover:bg-accent text-xs">
            <span className="text-lg" aria-hidden>💬</span>
            WhatsApp
          </a>
          <a href={tg} target="_blank" rel="noopener noreferrer" title="Telegram"
             className="flex flex-col items-center justify-center gap-1 rounded-md p-2 hover:bg-accent text-xs">
            <span className="text-lg" aria-hidden>✈️</span>
            Telegram
          </a>
          <a href={x} target="_blank" rel="noopener noreferrer" title="X"
             className="flex flex-col items-center justify-center gap-1 rounded-md p-2 hover:bg-accent text-xs">
            <span className="text-lg font-bold" aria-hidden>𝕏</span>
            X
          </a>
          <button
            type="button"
            onClick={async (e) => { e.stopPropagation(); await copy(); window.open(ig, "_blank", "noopener"); }}
            title="Instagram (link copied)"
            className="flex flex-col items-center justify-center gap-1 rounded-md p-2 hover:bg-accent text-xs"
          >
            <span className="text-lg" aria-hidden>📸</span>
            Instagram
          </button>
        </div>
        <button
          type="button"
          onClick={copy}
          className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs hover:bg-accent"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
          {copied ? "Link copied" : "Copy link"}
        </button>
      </PopoverContent>
    </Popover>
  );
};

export default ShareMenu;
