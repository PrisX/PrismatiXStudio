import {ExtensionDataDialog} from "./DataEditor";
import {PhoneContactsDialog} from "./PhoneContacts";
import {PsdImportDialog} from "./PsdImport";
import {TipsEditorDialog} from "./TipsEditor";

/** The official packs' editors, opened from any workspace (state.ts). */
export function PackEditors() {
  return (
    <>
      <TipsEditorDialog />
      <PhoneContactsDialog />
      <PsdImportDialog />
      <ExtensionDataDialog />
    </>
  );
}
