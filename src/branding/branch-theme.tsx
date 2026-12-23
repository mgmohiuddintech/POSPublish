import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { posApi } from "@/integrations/beanz";
import { shownTheme } from "@/pos/settings";
import { useSession } from "@/session/session-provider";

import { useBranding } from "./branding-provider";

/**
 * Light or dark for the whole page: the open branch's own Appearance setting, otherwise the system's theme.
 * It reads the branch's saved settings; nothing is kept in the browser.
 */
export function BranchTheme() {
  const { branding } = useBranding();
  const { session, company, branch } = useSession();
  const open = session && company && branch ? { session, company, branch } : null;
  const settings = useQuery({
    queryKey: ["settings", open?.session.user.id, open?.company.id, open?.branch.id],
    queryFn: () => (open ? posApi.getSettings(open.session, open.company, open.branch) : null),
    enabled: open !== null,
    staleTime: 30_000,
  });
  const theme = shownTheme(branding.theme, open ? settings.data?.appearance : undefined);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  return null;
}
