import { useMutation, useQuery } from "@tanstack/react-query";
import { Link2Off, Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { ApiError, errorMessage } from "@/lib/problem";

import { bootstrapSession } from "../auth/session";
import { useAuth } from "../auth/store";
import { linkApi, tokenFromHash } from "./api";
import { GuestViewer } from "./GuestViewer";

const ROLE_TEXT: Record<string, string> = {
  viewer: "view",
  commenter: "view and comment on",
};

function openError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "wrong_password") return "That password isn't right.";
    if (e.status === 429) return "Too many attempts. Wait a minute and try again.";
  }
  return errorMessage(e);
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="border-border bg-background w-[min(92vw,24rem)] space-y-4 rounded-lg border p-6 shadow-sm">
        {children}
      </div>
    </div>
  );
}

/**
 * `/s#<token>`: a share link. Signed-in people get the link's access and the normal viewer;
 * everyone else gets a read-only guest session. The token never leaves the fragment except in
 * request bodies.
 */
export function SharePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const token = tokenFromHash(location.hash);
  const status = useAuth((s) => s.status);
  const [password, setPassword] = useState("");
  const [guestToken, setGuestToken] = useState<string | null>(null);

  useEffect(() => {
    void bootstrapSession();
  }, []);

  const info = useQuery({
    queryKey: ["share-link", token],
    enabled: token !== null && status !== "unknown",
    queryFn: () => linkApi.info(token ?? ""),
    retry: false,
    staleTime: Infinity,
  });

  const open = useMutation({
    mutationFn: (pw: string | null) => linkApi.open(token ?? "", pw),
    onSuccess: (opened) => {
      if (opened.mode === "member") {
        void navigate(`/d/${opened.document_id}`, { replace: true });
      } else if (opened.share_token) {
        setGuestToken(opened.share_token);
      }
    },
  });

  // No password: open straight away (once).
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!info.data || info.data.requires_password || autoOpened.current) return;
    autoOpened.current = true;
    open.mutate(null);
  }, [info.data, open]);

  if (!token) {
    return (
      <EmptyState icon={<Link2Off />} title="This link is incomplete">
        Ask the person who shared it to send the whole link again.
      </EmptyState>
    );
  }
  if (guestToken) return <GuestViewer shareToken={guestToken} />;

  if (status === "unknown" || info.isPending) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Checking the link" />
      </div>
    );
  }
  if (info.isError) {
    const gone = info.error instanceof ApiError && info.error.status === 404;
    return gone ? (
      <EmptyState
        icon={<Link2Off />}
        title="This link doesn't work anymore"
        action={
          <Button asChild variant="outline">
            <Link to="/">Go to DocuFlow</Link>
          </Button>
        }
      >
        It may have expired or been revoked. Ask the owner for a new one.
      </EmptyState>
    ) : (
      <ErrorState message={openError(info.error)} onRetry={() => void info.refetch()} />
    );
  }

  const link = info.data;
  if (!link.requires_password) {
    return open.isError ? (
      <ErrorState message={openError(open.error)} onRetry={() => open.mutate(null)} />
    ) : (
      <div className="flex h-full items-center justify-center">
        <Spinner label={`Opening ${link.document_name}`} />
      </div>
    );
  }

  return (
    <Card>
      <div className="flex items-center gap-2">
        <Lock className="text-muted-foreground size-5" aria-hidden />
        <h1 className="text-lg font-semibold">{link.document_name}</h1>
      </div>
      <p className="text-muted-foreground text-sm">
        This link lets you {ROLE_TEXT[link.role] ?? "view"} the document. Enter the password you
        were given.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) open.mutate(password);
        }}
      >
        <Input
          aria-label="Link password"
          type="password"
          autoComplete="off"
          autoFocus
          value={password}
          aria-invalid={open.isError}
          onChange={(e) => setPassword(e.target.value)}
        />
        {open.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {openError(open.error)}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={!password || open.isPending}>
          Open document
        </Button>
      </form>
      {status === "anonymous" ? (
        <p className="text-muted-foreground text-xs">
          Have an account?{" "}
          <Link
            className="text-primary underline"
            to="/login"
            state={{ from: `/s${location.hash}` }}
          >
            Sign in
          </Link>{" "}
          to keep access.
        </p>
      ) : null}
    </Card>
  );
}
