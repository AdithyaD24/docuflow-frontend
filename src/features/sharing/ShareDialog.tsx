import { Check, Copy, Link2, Lock, Trash2, UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState, Spinner } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import { errorMessage } from "@/lib/problem";
import { cn } from "@/lib/utils";

import {
  expiryFromDate,
  GRANT_ROLES,
  LINK_ROLES,
  linkState,
  shareUrl,
  useAccess,
  useSharingMutations,
  type GrantRole,
  type LinkRole,
  type Permission,
  type ShareLink,
} from "./api";

const ROLE_TEXT: Record<string, string> = {
  viewer: "Can view",
  commenter: "Can comment",
  editor: "Can edit",
  owner: "Owner",
};

const selectClass =
  "border-border bg-background h-9 rounded-md border px-2 text-sm focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none";

function RoleSelect<R extends string>({
  label,
  roles,
  value,
  onChange,
  disabled,
}: {
  label: string;
  roles: readonly R[];
  value: R;
  onChange: (role: R) => void;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      className={selectClass}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as R)}
    >
      {roles.map((r) => (
        <option key={r} value={r}>
          {ROLE_TEXT[r]}
        </option>
      ))}
    </select>
  );
}

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copied`),
    () => toast.error(`Couldn't copy the ${what.toLowerCase()}`),
  );
}

function InviteForm({ documentId }: { documentId: string }) {
  const { invite } = useSharingMutations(documentId);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<GrantRole>("viewer");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const address = email.trim();
        if (!address) return;
        invite.mutate(
          { email: address, role },
          {
            onSuccess: (p) => {
              setEmail("");
              toast.success(
                p.person ? `${p.person.name} can now open it` : `Invitation sent to ${address}`,
              );
            },
            onError: (err) => toast.error(errorMessage(err)),
          },
        );
      }}
    >
      <Input
        aria-label="Email address to invite"
        type="email"
        required
        placeholder="Add people by email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <RoleSelect
        label="Role for the invitation"
        roles={GRANT_ROLES}
        value={role}
        onChange={setRole}
      />
      <Button type="submit" disabled={invite.isPending}>
        Invite
      </Button>
    </form>
  );
}

function PersonRow({ documentId, p }: { documentId: string; p: Permission }) {
  const { changeRole, remove } = useSharingMutations(documentId);
  const who = p.person?.name ?? p.email ?? "Unknown";
  const sub = p.person ? p.person.email : "Invitation pending";
  return (
    <li className="flex items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{who}</div>
        <div className="text-muted-foreground truncate text-xs">
          {sub}
          {p.via_link ? " · via share link" : ""}
        </div>
      </div>
      <RoleSelect
        label={`Role for ${who}`}
        roles={GRANT_ROLES}
        value={p.role}
        disabled={changeRole.isPending}
        onChange={(role) =>
          changeRole.mutate(
            { id: p.id, role },
            { onError: (err) => toast.error(errorMessage(err)) },
          )
        }
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${who}`}
        disabled={remove.isPending}
        onClick={() =>
          remove.mutate(p.id, {
            onSuccess: () => toast.success(`Removed ${who}`),
            onError: (err) => toast.error(errorMessage(err)),
          })
        }
      >
        <UserMinus />
      </Button>
    </li>
  );
}

function NewLinkForm({
  documentId,
  onCreated,
}: {
  documentId: string;
  onCreated: (url: string) => void;
}) {
  const { createLink } = useSharingMutations(documentId);
  const [role, setRole] = useState<LinkRole>("viewer");
  const [password, setPassword] = useState("");
  const [expiry, setExpiry] = useState("");
  const short = password.length > 0 && password.length < 6;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (short) return;
        createLink.mutate(
          { role, password: password || null, expires_at: expiryFromDate(expiry) },
          {
            onSuccess: (link) => {
              setPassword("");
              setExpiry("");
              onCreated(shareUrl(link.token));
            },
            onError: (err) => toast.error(errorMessage(err)),
          },
        );
      }}
    >
      <div className="flex flex-wrap gap-2">
        <RoleSelect label="Role for the link" roles={LINK_ROLES} value={role} onChange={setRole} />
        <Input
          aria-label="Link password (optional)"
          type="password"
          autoComplete="new-password"
          placeholder="Password (optional)"
          className="w-44 flex-1"
          value={password}
          aria-invalid={short}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Input
          aria-label="Link expires on (optional)"
          type="date"
          min={today}
          className="w-40"
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
        />
      </div>
      {short ? (
        <p className="text-destructive text-xs" role="alert">
          Link passwords need at least 6 characters.
        </p>
      ) : null}
      <Button type="submit" variant="outline" size="sm" disabled={createLink.isPending || short}>
        <Link2 /> Create link
      </Button>
    </form>
  );
}

function LinkRow({ documentId, link }: { documentId: string; link: ShareLink }) {
  const { revokeLink } = useSharingMutations(documentId);
  const state = linkState(link);
  return (
    <li
      className={cn("flex items-center gap-2 py-1.5 text-sm", state !== "active" && "opacity-60")}
    >
      <Link2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          {ROLE_TEXT[link.role]}
          {link.has_password ? <Lock className="size-3" aria-label="Password protected" /> : null}
        </div>
        <div className="text-muted-foreground text-xs">
          {state === "revoked"
            ? "Revoked"
            : state === "expired"
              ? "Expired"
              : link.expires_at
                ? `Expires ${formatDate(link.expires_at)}`
                : "No expiry"}
          {` · created ${formatDate(link.created_at)}`}
        </div>
      </div>
      {state === "active" ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Revoke link"
          disabled={revokeLink.isPending}
          onClick={() =>
            revokeLink.mutate(link.id, {
              onSuccess: () =>
                toast.success("Link revoked; people who joined through it lost access"),
              onError: (err) => toast.error(errorMessage(err)),
            })
          }
        >
          <Trash2 />
        </Button>
      ) : null}
    </li>
  );
}

function NewLinkBanner({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bg-primary/10 space-y-2 rounded-md p-3 text-sm" role="status">
      <p>Copy this link now: it's shown only once.</p>
      <div className="flex gap-2">
        <Input
          aria-label="New share link"
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
        <Button
          size="sm"
          onClick={() => {
            copy(url, "Link");
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

/** Manage who can open a document: people, pending invitations and share links (owner). */
export function ShareDialog({
  documentId,
  documentName,
  open,
  onOpenChange,
}: {
  documentId: string;
  documentName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const access = useAccess(documentId, open);
  const [newUrl, setNewUrl] = useState<string | null>(null);
  const close = (next: boolean) => {
    if (!next) setNewUrl(null);
    onOpenChange(next);
  };
  const links = [...(access.data?.links ?? [])].sort(
    (a, b) => Number(linkState(a) !== "active") - Number(linkState(b) !== "active"),
  );
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={`Share “${documentName}”`}
      className="max-h-[90vh] w-[min(94vw,36rem)] overflow-y-auto"
    >
      <div className="mt-4 space-y-5">
        <InviteForm documentId={documentId} />
        {access.isPending ? (
          <Spinner label="Loading access" />
        ) : access.isError ? (
          <ErrorState message={errorMessage(access.error)} onRetry={() => void access.refetch()} />
        ) : (
          <>
            <section aria-label="People with access">
              <h3 className="text-muted-foreground mb-1 text-xs font-semibold uppercase">People</h3>
              <ul className="divide-border divide-y">
                {access.data.owner ? (
                  <li className="flex items-center gap-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{access.data.owner.name}</div>
                      <div className="text-muted-foreground truncate text-xs">
                        {access.data.owner.email}
                      </div>
                    </div>
                    <span className="text-muted-foreground px-2 text-sm">Owner</span>
                  </li>
                ) : null}
                {access.data.people.map((p) => (
                  <PersonRow key={p.id} documentId={documentId} p={p} />
                ))}
              </ul>
              {access.data.people.length === 0 ? (
                <p className="text-muted-foreground text-sm">Only you can open this document.</p>
              ) : null}
            </section>
            <section aria-label="Share links" className="space-y-2">
              <h3 className="text-muted-foreground text-xs font-semibold uppercase">Share links</h3>
              {newUrl ? <NewLinkBanner url={newUrl} /> : null}
              <NewLinkForm documentId={documentId} onCreated={setNewUrl} />
              {links.length ? (
                <ul className="divide-border divide-y">
                  {links.map((l) => (
                    <LinkRow key={l.id} documentId={documentId} link={l} />
                  ))}
                </ul>
              ) : null}
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
