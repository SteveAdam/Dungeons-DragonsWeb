// P4-11: the tab that was open last, per campaign, remembered in this browser: the campaign page's, the phone shell's
// and the live table's tools. Only names of tabs are kept, nothing from the campaign itself.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type TabPlace = 'hub' | 'phone' | 'tools';

interface LastTabState {
  tabs: Record<string, Partial<Record<TabPlace, string>>>;
  /** The campaign whose tab changed last: the campaigns page offers to continue it. */
  last: string | null;
  remember: (campaignId: string, place: TabPlace, tab: string) => void;
}

export const LAST_TAB_KEY = 'dm-manager:last-tab';

export const useLastTabStore = create<LastTabState>()(
  persist(
    set => ({
      tabs: {},
      last: null,
      remember: (campaignId, place, tab) =>
        set(s =>
          s.tabs[campaignId]?.[place] === tab && s.last === campaignId
            ? s
            : { tabs: { ...s.tabs, [campaignId]: { ...s.tabs[campaignId], [place]: tab } }, last: campaignId },
        ),
    }),
    { name: LAST_TAB_KEY, partialize: ({ tabs, last }) => ({ tabs, last }) },
  ),
);

/** What a link to a campaign passes along to say "open it where I left it" (a plain address never does). */
export const RESUME = { resume: true } as const;
export const isResume = (state: unknown): boolean => (state as { resume?: unknown } | null)?.resume === true;

/** The campaign the campaigns page offers to continue: the one opened last in this browser, or else the first. */
export const campaignToContinue = <T extends { id: string }>(campaigns: T[], last: string | null): T | undefined =>
  campaigns.find(c => c.id === last) ?? campaigns[0];
