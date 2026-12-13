import * as React from "react";
import {Bot, Copy, Eye, EyeOff, FileCog, KeyRound, Plug, Unplug} from "lucide-react";
import {toast} from "sonner";
import {errorLine} from "@/lib/error-wording";
import {call} from "@/lib/host/bridge";
import {useLocale, useT} from "@/lib/i18n";
import {assistant as messages} from "@/lib/i18n/messages/assistant";
import {allowClient, disconnectClient, newToken, pageId, turnAssistantOff, turnAssistantOn, useAssistant} from "@/lib/mcp/host";
import {useProject} from "@/lib/project/store";
import {Callout, Disclosure, Group, PageHeader, Row, Snippet, TextButton} from "@/components/studio/form-bits";
import {SwitchInput} from "@/components/studio/fields";
import {Pill, Segmented} from "@/components/studio/primitives";
import {AiChangesList} from "@/components/studio/AiChanges";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Project → AI assistant: turn the connection on for this project, set up
// the assistant the author uses (a snippet to copy, or written into its
// configuration file after the author sees the path), the connection
// details, who is connected (and Disconnect), and the changes to review.

type ClientId = "claude-desktop" | "claude-code" | "cursor" | "vscode";

interface ClientSetup {
  id: ClientId;
  path: string | null;
  exists: boolean;
  configured: boolean;
  snippet: string;
  snippetKind: "json" | "command";
  httpSnippet: string | null;
}

/** Product names: the same in every language. */
const clientNames: Record<ClientId, string> = {"claude-desktop": "Claude Desktop", "claude-code": "Claude Code", cursor: "Cursor", vscode: "VS Code"};

function useSetups(enabled: boolean, token: string | null) {
  const [setups, setSetups] = React.useState<ClientSetup[]>([]);
  const [version, setVersion] = React.useState(0);
  React.useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void call<ClientSetup[]>("mcp.setup").then((value) => alive && setSetups(value)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [enabled, token, version]);
  return [setups, () => setVersion((value) => value + 1)] as const;
}

function SetupGroup({setups, reload}: {setups: ClientSetup[]; reload(): void}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const [client, setClient] = React.useState<ClientId>("claude-desktop");
  const [asking, setAsking] = React.useState(false);
  const setup = setups.find((item) => item.id === client);
  const write = async () => {
    setAsking(false);
    try {
      const {path} = await call<{path: string}>("mcp.writeClientConfig", {client});
      toast.success(t("setup.written", {path, client: clientNames[client]}));
      reload();
    } catch (error) {
      toast.error(t("setup.failed", {message: errorLine(error, locale)}));
    }
  };
  return (
    <Group title={t("setup.title")} description={t("setup.hint")}>
      <div className="space-y-3 px-4 py-3">
        <Segmented<ClientId> value={client} onChange={(value) => setClient(value)} options={(Object.keys(clientNames) as ClientId[]).map((id) => ({value: id, label: clientNames[id]}))} />
        {setup && (
          <>
            {setup.snippetKind === "command" && <p className="text-sm text-muted-foreground">{t("setup.command")}</p>}
            <Snippet>{setup.snippet}</Snippet>
            <div className="flex flex-wrap items-center gap-2">
              <TextButton icon={Copy} onClick={() => {
                void navigator.clipboard.writeText(setup.snippet);
                toast(t("setup.copied"));
              }}>{t("setup.copy")}</TextButton>
              {setup.path && <TextButton icon={FileCog} onClick={() => setAsking(true)} data-testid="assistant-write-config">{t("setup.write")}</TextButton>}
              {setup.configured && <Pill tone="success">{t("setup.configured")}</Pill>}
            </div>
            {setup.path && <code className="selectable block truncate font-mono text-xs text-muted-foreground" title={setup.path}>{setup.path}</code>}
            {client === "claude-code" && <p className="text-sm text-muted-foreground">{t("setup.projectFile")}</p>}
            {setup.httpSnippet && (
              <Disclosure label={t("setup.http")}>
                <Snippet>{setup.httpSnippet}</Snippet>
              </Disclosure>
            )}
          </>
        )}
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent className="glass-strong max-w-md border-white/10 bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("setup.writeTitle", {client: clientNames[client]})}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>{t("setup.writeBody")}</p>
                <code className="selectable block rounded-md bg-black px-2 py-1 font-mono text-sm break-all text-foreground">{setup?.path}</code>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("ask.keep")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void write()}>{t("setup.writeConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Group>
  );
}

function ConnectionGroup() {
  const t = useT(messages);
  const status = useAssistant((state) => state.status);
  const [shown, setShown] = React.useState(false);
  if (!status?.token) return null;
  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast(t("setup.copied"));
  };
  return (
    <Group title={t("connect.title")} description={t("connect.tokenHint")} actions={
      <TextButton icon={KeyRound} onClick={() => void newToken().then(() => toast(t("connect.newTokenDone")))}>{t("connect.newToken")}</TextButton>
    }>
      <Row label={t("connect.url")}>
        <div className="flex items-center gap-1">
          <code className="selectable min-w-0 flex-1 truncate font-mono text-sm text-foreground">{status.url}</code>
          <TextButton icon={Copy} aria-label={t("setup.copy")} title={t("setup.copy")} onClick={() => copy(status.url)} />
        </div>
      </Row>
      <Row label={t("connect.token")}>
        <div className="flex items-center gap-1">
          <code className="selectable min-w-0 flex-1 truncate font-mono text-sm text-foreground" data-testid="assistant-token">{shown ? status.token : "•".repeat(24)}</code>
          <TextButton icon={shown ? EyeOff : Eye} aria-label={t(shown ? "connect.hide" : "connect.reveal")} title={t(shown ? "connect.hide" : "connect.reveal")} onClick={() => setShown((value) => !value)} />
          <TextButton icon={Copy} aria-label={t("setup.copy")} title={t("setup.copy")} onClick={() => copy(status.token!)} />
        </div>
      </Row>
    </Group>
  );
}

function ClientsGroup() {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const status = useAssistant((state) => state.status);
  const clients = status?.clients ?? [];
  const blocked = new Set(status?.blocked ?? []);
  const time = (at: number) => new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit"}).format(at);
  return (
    <Group title={t("clients.title")}>
      {clients.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t("clients.none")}</p>
      ) : clients.map((client) => (
        <div key={client.key} className="flex items-center gap-3 px-4 py-2.5" data-testid="assistant-client">
          <Plug className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium text-foreground">{client.name}</span>
              <Pill>{client.transport}</Pill>
              {blocked.has(client.key) && <Pill tone="warning">{t("clients.blocked")}</Pill>}
            </div>
            <p className="text-sm text-muted-foreground">{t("clients.calls", {count: client.calls})} · {t("clients.seen", {time: time(client.lastSeen)})}</p>
          </div>
          {blocked.has(client.key) ? (
            <TextButton icon={Plug} onClick={() => void allowClient(client.key)}>{t("clients.allow")}</TextButton>
          ) : (
            <TextButton icon={Unplug} tone="danger" onClick={() => void disconnectClient(client.key).then(() => toast(t("clients.disconnected", {name: client.name})))}>{t("clients.disconnect")}</TextButton>
          )}
        </div>
      ))}
    </Group>
  );
}

export function AssistantSection() {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const status = useAssistant((state) => state.status);
  const unavailable = useAssistant((state) => state.unavailable);
  // On for this window: another window (or one closed without saying so) does not count.
  const enabled = status?.enabled === true && status.host?.root === root && status.host?.pageId === pageId;
  const [setups, reload] = useSetups(enabled, status?.token ?? null);
  const [busy, setBusy] = React.useState(false);
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) await turnAssistantOn();
      else await turnAssistantOff();
    } catch {
      toast.error(t("state.unavailable"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-testid="assistant-section">
      <PageHeader title={t("section")} description={t("section.subtitle")} icon={Bot} />
      <Group>
        <Row label={t("toggle")} hint={t("toggle.hint")}>
          <div className="flex items-center gap-2" aria-busy={busy}>
            <SwitchInput value={enabled} onCommit={(value) => void toggle(value)} label={t(enabled ? "state.on" : "state.off")} />
          </div>
        </Row>
      </Group>
      {unavailable && <div className="px-6 pb-5"><Callout tone="warning">{t("state.unavailable")}</Callout></div>}
      {enabled && (
        <>
          <SetupGroup setups={setups} reload={reload} />
          <ClientsGroup />
          <Group title={t("changes.title")}>
            <div className="px-2 py-1"><AiChangesList /></div>
          </Group>
          <ConnectionGroup />
        </>
      )}
    </div>
  );
}
