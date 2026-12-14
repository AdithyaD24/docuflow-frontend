import { useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/feedback";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

import { describe, markRead, useInbox, type Notification } from "./api";

function Item({ n, onOpen }: { n: Notification; onOpen: (n: Notification) => void }) {
  const d = describe(n);
  return (
    <DropdownMenuItem
      className="flex items-start gap-2 py-2 whitespace-normal"
      onSelect={() => onOpen(n)}
    >
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-2 shrink-0 rounded-full",
          n.read_at ? "bg-transparent" : "bg-primary",
        )}
      />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", !n.read_at && "font-medium")}>
          {d.title}
          {n.read_at ? null : <span className="sr-only"> (unread)</span>}
        </span>
        {d.detail ? (
          <span className="text-muted-foreground line-clamp-2 block text-xs">{d.detail}</span>
        ) : null}
        <span className="text-muted-foreground block text-xs">{timeAgo(n.created_at)}</span>
      </span>
    </DropdownMenuItem>
  );
}

export function NotificationBell() {
  const inbox = useInbox();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const unread = inbox.data?.unread_count ?? 0;

  const open = (n: Notification) => {
    if (!n.read_at) void markRead(qc, [n.id]);
    const href = describe(n).href;
    if (href) void navigate(href);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={unread ? `Notifications, ${String(unread)} unread` : "Notifications"}
        >
          <Bell />
          {unread ? (
            <span
              aria-hidden
              data-testid="unread-count"
              className="bg-destructive absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span className="text-foreground text-sm font-medium">Notifications</span>
          {unread ? (
            <button
              type="button"
              className="text-primary flex items-center gap-1 text-xs hover:underline"
              onClick={() => void markRead(qc, "all")}
            >
              <CheckCheck className="size-3.5" aria-hidden /> Mark all read
            </button>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="max-h-96 overflow-y-auto">
          {inbox.isPending ? (
            <div className="flex justify-center p-4">
              <Spinner label="Loading notifications" />
            </div>
          ) : inbox.isError ? (
            <p className="text-muted-foreground p-4 text-sm">Couldn't load notifications.</p>
          ) : inbox.data.items.length === 0 ? (
            <p className="text-muted-foreground p-4 text-center text-sm">You're all caught up.</p>
          ) : (
            inbox.data.items.map((n) => <Item key={n.id} n={n} onOpen={open} />)
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
