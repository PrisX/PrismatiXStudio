import * as React from "react";
import {Clock3, ListChecks, Send, Smartphone, Trash2, Users, X} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {useProject} from "@/lib/project/store";
import {cn, isImeKey} from "@/lib/utils";
import {packDeclaration, pickText} from "@/lib/packs/declarations";
import {conversationAt, emptyPhone, membersOf, messageLine, readPhone, replyLines, speakersOf, type ChatItem, type Conversation, type PhoneDocument} from "@/lib/packs/phone";
import {usePackDocument} from "@/lib/packs/use-pack-document";
import {Button} from "@/components/ui/button";
import {inputClass} from "@/components/studio/fields";
import {TextButton} from "@/components/studio/form-bits";
import {IncludeNote, PackDocumentGate, useGameLocales} from "@/workspaces/packs/fields";
import {usePackEditors} from "@/workspaces/packs/state";
import type {CommandBlock} from "@/lib/story/model";
import {readParam} from "@/lib/story/edit";
import {asOneStep, commitLines, declareVariable, doc, insertLinesAt, removeBlock, select} from "./controller";

// Phone messages (prisx/phone) in the Story inspector: the lines after a
// [phone.open] read as the chat the player will see (received bubbles on
// the left, sent on the right, times, the reply buttons and the variable
// they set, narration beside the phone), written to as a chat: pick who
// sends, type, Enter. Every bubble is a Story line; editing one edits it.

const declaration = packDeclaration("prisx/phone")!;

export const phoneOpenCommand = "phone.open";

/** The Inspector's part for [phone.open]. */
export function PhoneOpenFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(packMessages);
  const locales = useGameLocales();
  const document = usePackDocument(declaration, readPhone);
  // Follow the Story's text, so the chat changes as its lines do.
  useProject((state) => (doc ? state.documents[doc.path]?.text : undefined));
  const conversation = conversationAt(doc?.model.blocks ?? [], index, document.value);
  return (
    <div className="space-y-2" data-testid="phone-open-fields">
      <PackDocumentGate document={document} file={declaration.file} folder={declaration.include} initial={() => emptyPhone(locales)} icon={Smartphone}>
        <div className="flex items-center gap-1">
          <TextButton icon={Users} onClick={() => usePackEditors.getState().openPhone()}>{t("phone.editContacts")}</TextButton>
        </div>
        <IncludeNote document={document} folder={declaration.include} />
        {document.value && conversation && (readParam(block, "thread")
          ? <PhoneChat phone={document.value} conversation={conversation} />
          : <p className="text-sm text-warning">{t("phone.noThread")}</p>)}
      </PackDocumentGate>
    </div>
  );
}

function PhoneChat({phone, conversation}: {phone: PhoneDocument; conversation: Conversation}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const locales = useGameLocales();
  const language = locales.includes(locale) ? locale : locales[0]!;
  const members = membersOf(phone, conversation.thread);
  const group = phone.groups?.find((item) => item.id === conversation.thread);
  const contact = phone.contacts.find((item) => item.id === conversation.thread);
  const title = pickText((group ?? contact)?.name, language) || conversation.thread;
  // Who may send: the thread's contacts (by their first speaker name), the player, or narration beside the phone.
  const senders = [
    ...members.map((member) => ({value: speakersOf(member)[0] ?? member.id, label: pickText(member.name, language) || member.id})),
    ...(phone.me.speakers[0] ? [{value: phone.me.speakers[0], label: phone.me.speakers[0]}] : []),
    {value: "", label: t("phone.narration")},
  ];
  const [sender, setSender] = React.useState(senders[0]?.value ?? "");
  const [draft, setDraft] = React.useState("");
  const list = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    list.current?.scrollTo({top: list.current.scrollHeight});
  }, [conversation.items.length]);
  // The phone is put away after what is written here, so the lines after it stay in the message window.
  const withClose = (lines: string[]) => (conversation.closed ? lines : [...lines, "[phone.close]"]);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    if (insertLinesAt(conversation.insertAt, withClose([messageLine(sender || null, text)]), {select: false})) setDraft("");
  };
  const addTime = () => {
    const last = [...conversation.items].reverse().find((item): item is Extract<ChatItem, {time: string}> => "time" in item && !!item.time);
    insertLinesAt(conversation.insertAt, withClose([`[phone.time time=${nextMinute(last?.time ?? "")}]`]), {select: false});
  };
  const addReplies = () => {
    const variable = freshVariable(phone);
    asOneStep(() => {
      insertLinesAt(conversation.insertAt, withClose(replyLines(variable, [`${t("phone.newReply")} 1`, `${t("phone.newReply")} 2`])), {select: false});
      declareVariable(variable, "0", conversation.insertAt);
    });
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">{t("phone.chat")}</span>
        <span className="truncate text-sm text-muted-foreground">{title}</span>
      </div>
      {/* The phone: a dark rounded screen as the pack draws it, messages as bubbles. */}
      <div className="overflow-hidden rounded-[18px] border border-edge-strong bg-[#0d0f14]" data-testid="phone-chat">
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
          <span className="flex size-7 items-center justify-center rounded-full bg-[#2b6fd6] text-sm font-semibold text-white">{title.slice(0, 1)}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
          {group && <span className="text-xs text-faint-foreground">{group.members.length}</span>}
        </div>
        <div ref={list} className="max-h-[420px] min-h-40 space-y-1.5 overflow-y-auto px-2.5 py-3">
          {conversation.items.length === 0 && <p className="py-6 text-center text-sm text-faint-foreground">{t("phone.empty")}</p>}
          {conversation.items.map((item, at) => <ChatRow key={`${item.index}:${at}`} item={item} phone={phone} language={language} showSender={!!group} />)}
        </div>
        <div className="space-y-1.5 border-t border-white/10 p-2">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("phone.sendAs")}>
            {senders.map((option) => (
              <button key={option.value || "narration"} type="button" role="radio" aria-checked={option.value === sender} onClick={() => setSender(option.value)}
                className={cn("h-6 rounded-full px-2 text-sm", option.value === sender ? "bg-white text-black" : "bg-white/[0.07] text-muted-foreground hover:text-foreground")}>
                {option.label}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t("phone.placeholder")} aria-label={t("phone.placeholder")}
              onKeyDown={(event) => {
                if (isImeKey(event)) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  send();
                }
              }} className={cn(inputClass, "rounded-full")} />
            <Button size="icon" className="size-7 shrink-0 rounded-full" aria-label={t("phone.send")} title={t("phone.send")} disabled={!draft.trim()} onClick={send}><Send /></Button>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <TextButton icon={Clock3} title={t("phone.addTime.hint")} onClick={addTime}>{t("phone.addTime")}</TextButton>
        <TextButton icon={ListChecks} title={t("phone.addReplies.hint")} onClick={addReplies}>{t("phone.addReplies")}</TextButton>
      </div>
      {!conversation.closed && (
        <div className="flex items-center gap-2 text-sm text-warning">
          <span className="flex-1">{t("phone.noClose")}</span>
          <TextButton icon={X} onClick={() => insertLinesAt(conversation.insertAt, ["[phone.close]"], {select: false})}>{t("phone.addClose")}</TextButton>
        </div>
      )}
    </div>
  );
}

/** An HH:MM a minute after `time` (21:40 → 21:41), or the time it is when there is none. */
function nextMinute(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/u.exec(time);
  if (!match) return "12:00";
  const minutes = (Number(match[1]) * 60 + Number(match[2]) + 1) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** A variable name for a reply not declared yet: 回覆, 回覆2, ... (the game's first language decides the word). */
function freshVariable(phone: PhoneDocument): string {
  const declared = new Set(doc?.facts.variables?.map((variable) => variable.name) ?? []);
  const base = phone.me.speakers.some((name) => /[぀-ヿ]/u.test(name)) ? "返事" : phone.me.speakers.some((name) => /[一-鿿]/u.test(name)) ? "回覆" : "reply";
  if (!declared.has(base)) return base;
  for (let index = 2; ; index += 1) if (!declared.has(`${base}${index}`)) return `${base}${index}`;
}

function ChatRow({item, phone, language, showSender}: {item: ChatItem; phone: PhoneDocument; language: string; showSender: boolean}) {
  const t = useT(packMessages);
  const actions = (
    <span className="invisible flex shrink-0 items-center group-hover/row:visible">
      <button type="button" aria-label={t("phone.removeMessage")} title={t("phone.removeMessage")} onClick={() => removeBlock(item.index)}
        className="inline-flex size-6 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.08] hover:text-danger">
        <Trash2 className="size-3" />
      </button>
    </span>
  );
  if (item.kind === "time") {
    return <div className="py-1 text-center font-mono text-xs text-faint-foreground"><button type="button" onClick={() => select(item.index)}>{item.time}</button></div>;
  }
  if (item.kind === "other") {
    return <div className="truncate px-2 text-center font-mono text-xs text-faint-foreground" title={item.line}><button type="button" onClick={() => select(item.index)}>{item.line}</button></div>;
  }
  if (item.kind === "aside") {
    return (
      <div className="group/row flex items-center gap-1 px-2">
        <span className="min-w-0 flex-1 text-center text-sm text-muted-foreground italic">
          {item.speaker ? t("phone.otherLine", {name: item.speaker}) : ""}{item.speaker ? " " : ""}<EditableText item={item} />
        </span>
        {actions}
      </div>
    );
  }
  if (item.kind === "replies") {
    return (
      <div className="space-y-1 rounded-xl border border-dashed border-white/15 p-2">
        {item.variable && <p className="text-center text-xs text-faint-foreground">{t("phone.replyVar", {name: item.variable})}</p>}
        {item.options.map((option, number) => (
          <div key={option.index} className="flex items-center gap-1">
            <span className="w-5 shrink-0 text-right font-mono text-xs text-faint-foreground">{number + 1}</span>
            <ReplyText index={option.index} text={option.text} />
          </div>
        ))}
      </div>
    );
  }
  const contact = item.kind === "in" ? phone.contacts.find((entry) => entry.id === item.contact) : undefined;
  return (
    <div className={cn("group/row flex items-end gap-1", item.kind === "out" && "flex-row-reverse")}>
      <div className={cn("flex max-w-[82%] flex-col", item.kind === "out" ? "items-end" : "items-start")}>
        {item.kind === "in" && showSender && <span className="px-1 text-xs text-faint-foreground">{pickText(contact?.name, language) || item.speaker}</span>}
        <div className={cn("rounded-2xl px-3 py-1.5 text-sm leading-snug", item.kind === "out" ? "rounded-br-md bg-[#2b6fd6] text-white" : "rounded-bl-md bg-white/[0.1] text-foreground")}>
          <EditableText item={item} />
        </div>
      </div>
      <span className="pb-0.5 font-mono text-xs text-faint-foreground">{item.kind === "out" ? `${item.time ? `${item.time} ` : ""}${t("phone.read")}` : item.time}</span>
      {actions}
    </div>
  );
}

/** A message's words, edited in place: the Story line is written again with the same speaker. */
function EditableText({item}: {item: Extract<ChatItem, {kind: "in" | "out" | "aside"}>}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(item.text);
  React.useEffect(() => setDraft(item.text), [item.text]);
  const commit = () => {
    setEditing(false);
    const text = draft.trim();
    if (!text || text === item.text) return;
    const block = doc?.model.blocks[item.index];
    if (!block) return;
    if (block.kind === "speaker") {
      // A speaker with several lines: change this one line under the `@name` row.
      const lines = block.lines.map((line) => (line.trim() === item.text ? line.replace(item.text, text) : line));
      commitLines(item.index, lines);
      return;
    }
    commitLines(item.index, [messageLine("speaker" in item ? item.speaker : null, text)]);
  };
  if (!editing) {
    return <button type="button" className="text-left whitespace-pre-wrap" onClick={() => setEditing(true)}>{item.text}</button>;
  }
  return (
    <input autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={(event) => {
        if (isImeKey(event)) return;
        if (event.key === "Enter") commit();
        if (event.key === "Escape") {
          setDraft(item.text);
          setEditing(false);
        }
      }} className="w-full min-w-24 bg-transparent text-sm outline-none" />
  );
}

/** A reply's words, edited in place as the option's text. */
function ReplyText({index, text}: {index: number; text: string}) {
  const [draft, setDraft] = React.useState(text);
  React.useEffect(() => setDraft(text), [text]);
  return (
    <input value={draft} onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const block = doc?.model.blocks[index];
        const next = draft.trim();
        if (!block || !next || next === text) return;
        commitLines(index, block.lines.map((line) => line.replace(text, next)));
      }}
      onKeyDown={(event) => {
        if (!isImeKey(event) && event.key === "Enter") (event.target as HTMLInputElement).blur();
      }}
      className="h-7 min-w-0 flex-1 rounded-full border border-white/15 bg-white/[0.06] px-3 text-center text-sm outline-none focus:border-blue"
      aria-label={text} />
  );
}
