import {Plus, Smartphone, Trash2, Users} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {packMessages} from "@/lib/i18n/messages/packs";
import {packDeclaration, pickText} from "@/lib/packs/declarations";
import {emptyPhone, phoneFile, readPhone, type Contact, type Group, type PhoneDocument} from "@/lib/packs/phone";
import {freshId} from "@/lib/packs/tips";
import {usePackDocument} from "@/lib/packs/use-pack-document";
import {useProject} from "@/lib/project/store";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, TextInput} from "@/components/studio/fields";
import {Chips, TextButton} from "@/components/studio/form-bits";
import {LocalizedInput, PackDocumentGate, SourceButton, useGameLocales} from "./fields";
import {usePackEditors} from "./state";

// Phone messages (prisx/phone): Content/Phone/phone.json's contacts and
// groups, and the names the player's own lines are spoken by. The
// conversations themselves are Story lines, written in the Story
// inspector's chat (story/PhoneChat.tsx).

const declaration = packDeclaration("prisx/phone")!;

export function PhoneContactsDialog() {
  const t = useT(packMessages);
  const open = usePackEditors((state) => state.phone.open);
  const close = () => usePackEditors.getState().close("phone");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="glass-strong flex max-h-[86vh] max-w-2xl flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-2xl" data-testid="phone-contacts">
        <DialogHeader className="sr-only">
          <DialogTitle>{t("phone.title")}</DialogTitle>
          <DialogDescription>{phoneFile}</DialogDescription>
        </DialogHeader>
        {open && <PhoneContacts onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

function PhoneContacts({onClose}: {onClose(): void}) {
  const t = useT(packMessages);
  const locales = useGameLocales();
  const document = usePackDocument(declaration, readPhone);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hairline-b flex h-11 shrink-0 items-center gap-3 px-4 pr-12">
        <Smartphone className="size-4 text-muted-foreground" strokeWidth={1.75} />
        <span className="text-sm font-semibold" title={phoneFile}>{t("phone.title")}</span>
        {document.state === "ready" && <span className="ml-auto"><SourceButton path={document.path} onOpen={onClose} /></span>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <PackDocumentGate document={document} file={t("phone.title")} folder={t("phone.title")} initial={() => emptyPhone(locales)} icon={Smartphone}>
          {document.value && <ContactsForm value={document.value} write={document.write} />}
        </PackDocumentGate>
      </div>
    </div>
  );
}

/** Wide enough for "The player’s names" and "Speaker names" in every interface language. */
const labelColumn = "grid-cols-[9.5rem_minmax(0,1fr)]";

function ContactsForm({value, write}: {value: PhoneDocument; write(next: PhoneDocument): void}) {
  const t = useT(packMessages);
  const locale = useLocale((state) => state.locale);
  const locales = useGameLocales();
  const characters = useProject((state) => state.characters);
  const ids = [...value.contacts.map((item) => item.id), ...(value.groups ?? []).map((item) => item.id)];
  const setContact = (id: string, change: Partial<Contact>) => write({...value, contacts: value.contacts.map((item) => (item.id === id ? {...item, ...change} : item))});
  const setGroup = (id: string, change: Partial<Group>) => write({...value, groups: (value.groups ?? []).map((item) => (item.id === id ? {...item, ...change} : item))});
  // The project's characters as the names a line may be spoken by.
  const speakerOptions = characters.map((character) => ({value: character.displayName, label: character.displayName}));
  return (
    <div className="space-y-5 px-5 py-4">
      <Field className={labelColumn} label={t("phone.me")} hint={t("phone.me.hint")}>
        <Chips items={value.me.speakers} onChange={(speakers) => write({...value, me: {...value.me, speakers}})} options={speakerOptions} />
      </Field>
      <section className="space-y-2">
        <div className="flex items-center">
          <span className="flex-1 text-sm font-semibold">{t("phone.contacts")}</span>
          <TextButton icon={Plus} onClick={() => {
            const character = characters.find((item) => !value.contacts.some((contact) => contact.id === item.alias));
            const id = freshId(character?.alias ?? "contact", ids);
            write({...value, contacts: [...value.contacts, {id, name: Object.fromEntries(locales.map((code) => [code, character?.displayName ?? t("phone.newContact")]))}]});
          }}>{t("phone.addContact")}</TextButton>
        </div>
        {value.contacts.map((contact) => (
          <div key={contact.id} className="card space-y-2 rounded-lg p-3" data-testid="phone-contact">
            <div className="flex items-center gap-2">
              <TextInput mono className="w-40" value={contact.id} aria-label="ID" onCommit={(next) => {
                const clean = next.trim();
                if (!clean || ids.includes(clean)) return;
                write({...value, contacts: value.contacts.map((item) => (item.id === contact.id ? {...item, id: clean} : item)),
                  groups: (value.groups ?? []).map((group) => ({...group, members: group.members.map((member) => (member === contact.id ? clean : member))}))});
              }} />
              <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{pickText(contact.name, locale)}</span>
              <TextButton icon={Trash2} tone="danger" aria-label={t("tips.delete")} title={t("tips.delete")} onClick={() => write({...value,
                contacts: value.contacts.filter((item) => item.id !== contact.id),
                groups: (value.groups ?? []).map((group) => ({...group, members: group.members.filter((member) => member !== contact.id)}))})} />
            </div>
            <Field className={labelColumn} label={t("phone.field.name")}>
              <LocalizedInput label={t("phone.field.name")} value={contact.name} onCommit={(name) => setContact(contact.id, {name})} />
            </Field>
            <Field className={labelColumn} label={t("phone.field.status")}>
              <LocalizedInput label={t("phone.field.status")} value={contact.status} onCommit={(status) => setContact(contact.id, {status})} />
            </Field>
            <Field className={labelColumn} label={t("phone.field.speakers")} hint={t("phone.field.speakers.hint")}>
              <Chips items={contact.speakers ?? []} options={speakerOptions}
                onChange={(speakers) => setContact(contact.id, {speakers: speakers.length > 0 ? speakers : undefined})} />
            </Field>
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <div className="flex items-center">
          <span className="flex-1 text-sm font-semibold">{t("phone.groups")}</span>
          <TextButton icon={Plus} onClick={() => write({...value, groups: [...value.groups ?? [], {id: freshId("group", ids),
            name: Object.fromEntries(locales.map((code) => [code, t("phone.newGroup")])), members: value.contacts.map((item) => item.id)}]})}>{t("phone.addGroup")}</TextButton>
        </div>
        {(value.groups ?? []).map((group) => (
          <div key={group.id} className="card space-y-2 rounded-lg p-3" data-testid="phone-group">
            <div className="flex items-center gap-2">
              <Users className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
              <TextInput mono className="w-40" value={group.id} aria-label="ID" onCommit={(next) => {
                const clean = next.trim();
                if (clean && !ids.includes(clean)) setGroup(group.id, {id: clean});
              }} />
              <span className="flex-1" />
              <TextButton icon={Trash2} tone="danger" aria-label={t("tips.delete")} title={t("tips.delete")}
                onClick={() => write({...value, groups: (value.groups ?? []).filter((item) => item.id !== group.id)})} />
            </div>
            <Field className={labelColumn} label={t("phone.field.name")}>
              <LocalizedInput label={t("phone.field.name")} value={group.name} onCommit={(name) => setGroup(group.id, {name})} />
            </Field>
            <Field className={labelColumn} label={t("phone.field.members")}>
              <div className="flex flex-wrap gap-1">
                {value.contacts.map((contact) => {
                  const on = group.members.includes(contact.id);
                  return (
                    <button key={contact.id} type="button" aria-pressed={on}
                      onClick={() => setGroup(group.id, {members: on ? group.members.filter((member) => member !== contact.id) : [...group.members, contact.id]})}
                      className={on ? "h-7 rounded-md bg-surface-3 px-2.5 text-sm text-foreground ring-1 ring-edge-strong" : "h-7 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-white/[0.06]"}>
                      {pickText(contact.name, locale) || contact.id}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>
        ))}
      </section>
    </div>
  );
}
