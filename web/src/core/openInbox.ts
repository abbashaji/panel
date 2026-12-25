/** Window event that asks the mounted InboxLauncher to open the owner dialog on its Inbox tab. */
export const OPEN_INBOX_EVENT = "panel:open-inbox";

export function openInbox(): void {
  window.dispatchEvent(new Event(OPEN_INBOX_EVENT));
}
